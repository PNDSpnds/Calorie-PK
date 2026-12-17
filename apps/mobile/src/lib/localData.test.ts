/**
 * 本地优先数据层单元测试（v1.0.0）：
 * 运行环境为 node（无 localStorage）→ localData 走纯内存分支，逐账号隔离；
 * 验证：目标推导、sync 合并、乐观写 + 待同步队列叠加、永久失败回滚、PK 缓存与房间移除。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { TARGET_NOTE, targetWeightKg } from '@reliang-pk/shared';
import * as local from './localData';
import type { StoreScope } from './localStore';
import type {
  Food,
  PkResponse,
  RoomBuddyDto,
  SyncResponse,
  User,
  WeightEntry,
  WeightGoal,
} from './types';

const scope: StoreScope = { server: 'http://home.test:13579', userId: 'user-a' };
const OTHER: StoreScope = { server: 'http://home.test:13579', userId: 'user-b' };
const DATE = '2026-12-16';
const YESTERDAY = '2026-12-15';

function makeUser(over: Partial<User> = {}): User {
  return {
    id: 'user-a',
    username: 'alice',
    nickname: '小美',
    avatar_key: 'peach',
    height_cm: 170,
    onboarding_completed: true,
    created_at: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

function makeFood(id: string, name: string, kcal: number, date = DATE, minute = 0): Food {
  const ts = `2026-12-16T0${Math.min(9, minute)}:00:00.000Z`;
  return {
    id,
    date,
    food_name: name,
    calories_kcal: kcal,
    source_label: 'AI 估算',
    result_type: 'ai_estimate',
    basis: `Mock 估算：${name}`,
    raw_text: name,
    image_id: null,
    edited_by_user: false,
    created_at: ts,
    updated_at: ts,
  };
}

function makeWeight(date: string, kg: number, id = `w-${date}`): WeightEntry {
  return {
    id,
    date,
    weight_kg: kg,
    created_at: `${date}T08:00:00.000Z`,
    updated_at: `${date}T08:00:00.000Z`,
  };
}

function makeGoal(over: Partial<WeightGoal> = {}): WeightGoal {
  const height = over.height_cm ?? 170;
  const target = targetWeightKg(height);
  const initial = over.initial_weight_kg ?? 80;
  const current = over.current_weight_kg ?? initial;
  return {
    height_cm: height,
    initial_weight_kg: initial,
    current_weight_kg: current,
    target_weight_kg: target,
    diff_kg: Math.round((current - target) * 10) / 10,
    status: current > target ? 'over' : 'reached',
    progress: 0,
    progress_percent: 0,
    status_text: '超重',
    target_note: TARGET_NOTE,
    current_date: DATE,
    ...over,
  };
}

function makeSync(over: Partial<SyncResponse> = {}): SyncResponse {
  const foods = over.foods ?? [makeFood('f1', '苹果', 350)];
  const total = foods.reduce((s, f) => s + f.calories_kcal, 0);
  return {
    today: DATE,
    date: DATE,
    read_only: false,
    user: makeUser(),
    onboarding_required: false,
    weight_goal: makeGoal(),
    weights: [makeWeight(DATE, 80)],
    weights_has_more: false,
    foods,
    total_calories: total,
    food_count: foods.length,
    has_records: foods.length > 0,
    ...over,
  };
}

function makeBuddy(id: string, nickname: string): RoomBuddyDto {
  return {
    id,
    paired_date: DATE,
    paired_at: `${DATE}T05:00:00.000Z`,
    updated_at: `${DATE}T05:00:00.000Z`,
    other: {
      nickname,
      avatar_key: 'sprout',
      total_calories: 170,
      food_count: 2,
      has_records: true,
      foods: [
        { id: `p-${id}`, food_name: '苹果', calories_kcal: 95, image_id: null },
        { id: `q-${id}`, food_name: '鸡蛋', calories_kcal: 75, image_id: null },
      ],
    },
  };
}

beforeEach(() => {
  local.resetLocalDataMemory();
});

describe('deriveGoal：与后端同口径的目标推导', () => {
  it('有身高 + 最新体重 → 目标/当前/差值/状态按共享算法重算', () => {
    const data = {
      user: makeUser(),
      goal: makeGoal({ initial_weight_kg: 80, current_weight_kg: 80 }),
      weights: [makeWeight(YESTERDAY, 80), makeWeight(DATE, 79.5)],
      today: DATE,
    };
    const g = local.deriveGoal(data);
    expect(g).not.toBeNull();
    expect(g!.target_weight_kg).toBe(targetWeightKg(170));
    expect(g!.initial_weight_kg).toBe(80);
    expect(g!.current_weight_kg).toBe(79.5);
    expect(g!.diff_kg).toBe(Math.round((79.5 - targetWeightKg(170)) * 10) / 10);
    expect(g!.status).toBe('over');
    expect(g!.current_date).toBe(DATE);
    expect(g!.target_note).toBe(TARGET_NOTE);
  });

  it('无体重记录时当前体重回退目标快照；无身高时返回 null', () => {
    const g = local.deriveGoal({
      user: makeUser(),
      goal: makeGoal({ initial_weight_kg: 80, current_weight_kg: 80, current_date: YESTERDAY }),
      weights: [],
      today: DATE,
    });
    expect(g!.current_weight_kg).toBe(80);
    expect(g!.current_date).toBe(YESTERDAY);
    expect(local.deriveGoal({ user: makeUser({ height_cm: null }), goal: null, weights: [], today: DATE })).toBeNull();
  });

  it('初始体重优先取服务端目标快照（旧记录被清理后也不漂移）', () => {
    const g = local.deriveGoal({
      user: makeUser(),
      goal: makeGoal({ initial_weight_kg: 82, current_weight_kg: 78 }),
      weights: [makeWeight(DATE, 78)],
      today: DATE,
    });
    expect(g!.initial_weight_kg).toBe(82);
    expect(g!.current_weight_kg).toBe(78);
  });
});

describe('applySync：合并服务端数据到本地', () => {
  it('写入用户/目标/体重/当日食物/今日，并可同步读取', () => {
    local.applySync(scope, makeSync());
    const d = local.readLocal(scope);
    expect(d.today).toBe(DATE);
    expect(d.user!.nickname).toBe('小美');
    expect(d.goal!.target_weight_kg).toBe(targetWeightKg(170));
    expect(d.weights).toHaveLength(1);
    expect(d.days[DATE]!.foods).toHaveLength(1);
    expect(d.days[DATE]!.foods[0]!.food_name).toBe('苹果');
    expect(local.localFoodsOf(d, DATE)).toMatchObject({ known: true, readOnly: false });
    expect(local.localFoodsOf(d, YESTERDAY).known).toBe(false);
  });

  it('历史只读日期：readOnly=true 并缓存', () => {
    local.applySync(scope, makeSync({ date: YESTERDAY, read_only: true, foods: [makeFood('f0', '板面', 580, YESTERDAY)] }));
    const d = local.readLocal(scope);
    expect(local.localFoodsOf(d, YESTERDAY)).toMatchObject({ known: true, readOnly: true });
    expect(d.days[YESTERDAY]!.foods[0]!.food_name).toBe('板面');
    // 旧数据仍保留，today 来自响应
    expect(d.today).toBe(DATE);
  });

  it('账号隔离：另一 userId 的本地数据互不影响', () => {
    local.applySync(scope, makeSync());
    local.applySync(OTHER, makeSync({ user: makeUser({ id: 'user-b', nickname: '小刚' }) }));
    expect(local.readLocal(scope).user!.nickname).toBe('小美');
    expect(local.readLocal(OTHER).user!.nickname).toBe('小刚');
  });
});

describe('食物乐观写 + 待同步队列叠加', () => {
  beforeEach(() => {
    local.applySync(scope, makeSync({ foods: [makeFood('f1', '苹果', 350), makeFood('f2', '鸡蛋', 75)] }));
  });

  it('修正：本地立即生效并入队；后台旧数据刷新不会覆盖乐观修改', () => {
    const opId = local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派', calories_kcal: 400 });
    expect(opId).toBeTruthy();
    let d = local.readLocal(scope);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')).toMatchObject({
      food_name: '苹果派',
      calories_kcal: 400,
      source_label: '手动修正',
      edited_by_user: true,
    });
    expect(d.pending).toHaveLength(1);
    expect(d.pending[0]).toMatchObject({ kind: 'food_patch', foodId: 'f1', patch: { food_name: '苹果派', calories_kcal: 400 } });

    // 服务端还没收到修改：旧数据刷新仍保持乐观结果
    local.applySync(scope, makeSync({ foods: [makeFood('f1', '苹果', 350), makeFood('f2', '鸡蛋', 75)] }));
    d = local.readLocal(scope);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')!.food_name).toBe('苹果派');
    expect(d.pending).toHaveLength(1);

    // 服务端成功后：以服务端返回替换并出队
    local.applyFoodResult(scope, DATE, opId!, makeFood('f1', '苹果派', 400));
    d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')!.food_name).toBe('苹果派');
  });

  it('删除：本地立即移除并入队；旧数据刷新不复活；回滚可恢复', () => {
    const opId = local.localDeleteFood(scope, DATE, 'f2');
    expect(opId).toBeTruthy();
    let d = local.readLocal(scope);
    expect(d.days[DATE]!.foods.map((f) => f.id)).toEqual(['f1']);
    expect(d.pending[0]).toMatchObject({ kind: 'food_delete', foodId: 'f2' });

    local.applySync(scope, makeSync({ foods: [makeFood('f1', '苹果', 350), makeFood('f2', '鸡蛋', 75)] }));
    d = local.readLocal(scope);
    expect(d.days[DATE]!.foods.map((f) => f.id)).toEqual(['f1']);

    // 永久失败回滚：恢复被删食物
    local.revertPending(scope, opId!);
    d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods.map((f) => f.id).sort()).toEqual(['f1', 'f2']);
  });

  it('修正回滚：恢复修改前内容并出队', () => {
    const opId = local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派', calories_kcal: 400 });
    local.revertPending(scope, opId!);
    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')).toMatchObject({ food_name: '苹果', calories_kcal: 350, edited_by_user: false });
  });

  it('同一食物连续修改：先后入队；回滚第一笔时保留第二笔的乐观结果', () => {
    const op1 = local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派' })!;
    const op2 = local.localPatchFood(scope, DATE, 'f1', { calories_kcal: 500 })!;
    let d = local.readLocal(scope);
    expect(d.pending.map((p) => p.opId)).toEqual([op1, op2]);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')).toMatchObject({ food_name: '苹果派', calories_kcal: 500 });

    local.revertPending(scope, op1);
    d = local.readLocal(scope);
    expect(d.pending.map((p) => p.opId)).toEqual([op2]);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')).toMatchObject({ food_name: '苹果', calories_kcal: 500 });
  });

  it('不存在的食物：修正/删除返回 null，不产生队列', () => {
    expect(local.localPatchFood(scope, DATE, 'nope', { food_name: 'x' })).toBeNull();
    expect(local.localDeleteFood(scope, DATE, 'nope')).toBeNull();
    expect(local.readLocal(scope).pending).toHaveLength(0);
  });

  it('applyFoodCreated：新记录写入对应日期（同 id 去重）', () => {
    local.applyFoodCreated(scope, makeFood('f3', '板面', 580));
    const d = local.readLocal(scope);
    expect(d.days[DATE]!.foods.map((f) => f.id)).toContain('f3');
    expect(d.days[DATE]!.foods).toHaveLength(3);
  });
});

describe('体重乐观写 + 目标联动', () => {
  beforeEach(() => {
    local.applySync(scope, makeSync({ weights: [makeWeight(YESTERDAY, 80)] }));
  });

  it('本地立即更新目标并入队；旧数据刷新保持乐观体重与目标', () => {
    const opId = local.localUpsertWeight(scope, DATE, 79.5);
    let d = local.readLocal(scope);
    expect(d.weights[0]).toMatchObject({ date: DATE, weight_kg: 79.5 });
    expect(d.goal!.current_weight_kg).toBe(79.5);
    expect(d.pending[0]).toMatchObject({ kind: 'weight', weightKg: 79.5, prevWeight: null });

    local.applySync(scope, makeSync({ weights: [makeWeight(YESTERDAY, 80)] }));
    d = local.readLocal(scope);
    expect(d.weights[0]!.weight_kg).toBe(79.5);
    expect(d.goal!.current_weight_kg).toBe(79.5);
    expect(d.pending).toHaveLength(1);

    // 服务端成功：以服务端权威结果替换（同日仅一条）
    const serverWeight = makeWeight(DATE, 79.5, 'server-w');
    local.applyWeightResult(scope, { weight: serverWeight, weight_goal: makeGoal({ current_weight_kg: 79.5, current_date: DATE }) }, opId);
    d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.weights.filter((w) => w.date === DATE)).toHaveLength(1);
    expect(d.weights[0]).toMatchObject({ id: 'server-w', weight_kg: 79.5 });
    expect(d.goal!.current_weight_kg).toBe(79.5);
  });

  it('回滚：恢复原体重并重算目标', () => {
    const opId = local.localUpsertWeight(scope, DATE, 79.5);
    local.revertPending(scope, opId);
    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.weights.some((w) => w.date === DATE)).toBe(false);
    expect(d.goal!.current_weight_kg).toBe(80);
  });
});

describe('资料乐观写 + 身高改目标', () => {
  beforeEach(() => {
    local.applySync(scope, makeSync());
  });

  it('昵称/身高立即生效并入队；改身高立即重算目标；回滚恢复', () => {
    const opId = local.localPatchProfile(scope, { nickname: '新名字', height_cm: 160 });
    expect(opId).toBeTruthy();
    let d = local.readLocal(scope);
    expect(d.user).toMatchObject({ nickname: '新名字', height_cm: 160 });
    expect(d.goal!.target_weight_kg).toBe(targetWeightKg(160));
    expect(d.pending[0]).toMatchObject({ kind: 'profile', profilePatch: { nickname: '新名字', height_cm: 160 } });

    local.revertPending(scope, opId!);
    d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.user).toMatchObject({ nickname: '小美', height_cm: 170 });
    expect(d.goal!.target_weight_kg).toBe(targetWeightKg(170));
  });

  it('保存成功：以服务端用户为准并出队；剩余资料 pending 叠加回来', () => {
    const op1 = local.localPatchProfile(scope, { nickname: '甲' })!;
    const op2 = local.localPatchProfile(scope, { height_cm: 165 })!;
    const serverUser = makeUser({ nickname: '甲', height_cm: 170 });
    let d = local.applyProfileResult(scope, serverUser, op1);
    expect(d.pending.map((p) => p.opId)).toEqual([op2]);
    expect(d.user).toMatchObject({ nickname: '甲', height_cm: 165 });
    expect(d.goal!.target_weight_kg).toBe(targetWeightKg(165));

    d = local.applyProfileResult(scope, serverUser, op2);
    expect(d.pending).toHaveLength(0);
    expect(d.user!.nickname).toBe('甲');
  });
});

describe('PK 缓存（仅对方数据）', () => {
  it('未配对：写入连接码并清空所有日期的对方数据', () => {
    local.applyPk(scope, {
      paired: true,
      today: DATE,
      date: DATE,
      read_only: false,
      my_code: 'OLD123',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      rooms: [makeBuddy('r1', '小满')],
    } satisfies PkResponse);
    expect(local.localPkOf(local.readLocal(scope), DATE)!.rooms).toHaveLength(1);

    local.applyPk(scope, { paired: false, today: DATE, my_code: 'NEW456', my_code_updated_at: `${DATE}T06:00:00.000Z` });
    const d = local.readLocal(scope);
    expect(d.pk[DATE]).toMatchObject({ paired: false, rooms: [], myCode: 'NEW456' });
    expect(local.localPkOf(d, YESTERDAY)).toBeNull();
  });

  it('已配对：按日期缓存房间（无 me 字段）；历史日期各自缓存', () => {
    local.applyPk(scope, {
      paired: true,
      today: DATE,
      date: DATE,
      read_only: false,
      my_code: 'CODE11',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      rooms: [makeBuddy('r1', '小满'), makeBuddy('r2', '阿栗')],
    });
    local.applyPk(scope, {
      paired: true,
      today: DATE,
      date: YESTERDAY,
      read_only: true,
      my_code: 'CODE11',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      rooms: [makeBuddy('r1', '小满')],
    });
    const d = local.readLocal(scope);
    expect(local.localPkOf(d, DATE)!.rooms.map((r) => r.other.nickname)).toEqual(['小满', '阿栗']);
    expect(local.localPkOf(d, DATE)!.rooms[0]).not.toHaveProperty('me');
    expect(local.localPkOf(d, YESTERDAY)).toMatchObject({ readOnly: true });
  });

  it('配对成功/刷新连接码/移除房间 均即时更新本地', () => {
    local.applyPairedRoom(scope, {
      today: DATE,
      date: DATE,
      read_only: false,
      my_code: 'CODE11',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      rooms: [makeBuddy('r1', '小满'), makeBuddy('r2', '阿栗')],
    });
    expect(local.localPkOf(local.readLocal(scope), DATE)!.rooms).toHaveLength(2);

    local.applyMyCode(scope, { my_code: 'ZZZ999', my_code_updated_at: `${DATE}T06:00:00.000Z` });
    expect(local.readLocal(scope).pk[DATE]).toMatchObject({ myCode: 'ZZZ999' });

    // 解绑一个房间 → 仍配对；解绑最后一个 → 未配对
    local.removeRoomLocal(scope, 'r1');
    expect(local.localPkOf(local.readLocal(scope), DATE)).toMatchObject({ paired: true, rooms: [expect.objectContaining({ id: 'r2' })] });
    local.removeRoomLocal(scope, 'r2');
    const d = local.readLocal(scope);
    expect(d.pk[DATE]).toMatchObject({ paired: false, rooms: [] });
  });
});

describe('其他', () => {
  it('mergeOlderWeights：合并更早体重（去重）并更新 hasMore', () => {
    local.applySync(scope, makeSync({ weights: [makeWeight(DATE, 80)], weights_has_more: true }));
    local.mergeOlderWeights(scope, {
      today: DATE,
      weights: [makeWeight(YESTERDAY, 80.5), makeWeight('2026-12-14', 81)],
      has_more: false,
    });
    const d = local.readLocal(scope);
    expect(d.weights.map((w) => w.date)).toEqual([DATE, YESTERDAY, '2026-12-14']);
    expect(d.weightsHasMore).toBe(false);
  });

  it('clearLocalPending：保留本地缓存只清队列；hasPendingMutations 反映队列', () => {
    local.applySync(scope, makeSync());
    local.localPatchFood(scope, DATE, 'f1', { calories_kcal: 400 });
    expect(local.hasPendingMutations(local.readLocal(scope))).toBe(true);
    local.clearLocalPending(scope);
    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods).toHaveLength(1);
  });

  it('cacheUser / applyProfilePatch 只改对应字段', () => {
    local.cacheUser(scope, makeUser());
    local.applyProfilePatch(local.readLocal(scope).user!, { avatar_key: 'star' });
    expect(local.readLocal(scope).user!.avatar_key).toBe('peach'); // 纯函数不改原对象
    expect(local.applyProfilePatch(local.readLocal(scope).user!, { avatar_key: 'star', height_cm: 175 })).toMatchObject({
      avatar_key: 'star',
      height_cm: 175,
      nickname: '小美',
    });
  });
});
