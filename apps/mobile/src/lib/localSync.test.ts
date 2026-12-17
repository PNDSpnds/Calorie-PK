/**
 * 本地优先同步引擎单元测试（v1.0.0）：
 * - flushPendingOps：顺序重放、网络错误保留队列、401 停止、4xx 永久失败回滚、删除 404 视为成功；
 * - syncOwn：/api/sync 合并；旧后端 404 回退旧接口；离线保留本地；
 * - syncPk：/api/pk 合并；旧后端 404 回退 /api/room 并去掉 me；
 * - loadOlderWeights：历史分页并入本地。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { targetWeightKg, TARGET_NOTE } from '@reliang-pk/shared';
import type { ApiClient } from './api';
import { ApiError } from './errors';
import * as local from './localData';
import { flushPendingOps, hasFoodsCached, loadOlderWeights, syncOwn, syncPk } from './localSync';
import type { StoreScope } from './localStore';
import type {
  AddWeightResponse,
  DeleteFoodResponse,
  Food,
  FoodWriteResponse,
  FoodsResponse,
  MeResponse,
  PairedRoomResponseDto,
  PatchMeResponse,
  PkResponse,
  RoomResponseDto,
  SyncResponse,
  User,
  WeightEntry,
  WeightGoal,
  WeightsResponse,
} from './types';

const scope: StoreScope = { server: 'http://home.test:13579', userId: 'user-sync' };
const DATE = '2026-12-16';
const YESTERDAY = '2026-12-15';

function makeUser(over: Partial<User> = {}): User {
  return {
    id: 'user-sync',
    username: 'sync',
    nickname: '小美',
    avatar_key: 'peach',
    height_cm: 170,
    onboarding_completed: true,
    created_at: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}
function makeFood(id: string, name: string, kcal: number, date = DATE): Food {
  return {
    id,
    date,
    food_name: name,
    calories_kcal: kcal,
    source_label: 'AI 估算',
    result_type: 'ai_estimate',
    basis: 'mock',
    raw_text: name,
    image_id: null,
    edited_by_user: false,
    created_at: `${date}T01:00:00.000Z`,
    updated_at: `${date}T01:00:00.000Z`,
  };
}
function makeWeight(date: string, kg: number): WeightEntry {
  return { id: `w-${date}`, date, weight_kg: kg, created_at: `${date}T08:00:00.000Z`, updated_at: `${date}T08:00:00.000Z` };
}
function makeGoal(over: Partial<WeightGoal> = {}): WeightGoal {
  return {
    height_cm: 170,
    initial_weight_kg: 80,
    current_weight_kg: 80,
    target_weight_kg: targetWeightKg(170),
    diff_kg: 16.4,
    status: 'over',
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
    total_calories: foods.reduce((s, f) => s + f.calories_kcal, 0),
    food_count: foods.length,
    has_records: foods.length > 0,
    ...over,
  };
}

/** 可编程假 ApiClient：只实现同步引擎会用到的端点。 */
function fakeApi() {
  return {
    sync: vi.fn<() => Promise<SyncResponse>>(),
    pk: vi.fn<() => Promise<PkResponse>>(),
    room: vi.fn<() => Promise<RoomResponseDto>>(),
    me: vi.fn<() => Promise<MeResponse>>(),
    weightGoal: vi.fn<() => Promise<WeightGoal>>(),
    weights: vi.fn<(p?: { limit?: number; before?: string }) => Promise<WeightsResponse>>(),
    foods: vi.fn<() => Promise<FoodsResponse>>(),
    patchFood: vi.fn<(id: string, patch: { food_name?: string; calories_kcal?: number }) => Promise<FoodWriteResponse>>(),
    deleteFood: vi.fn<(id: string) => Promise<DeleteFoodResponse>>(),
    addWeight: vi.fn<(kg: number) => Promise<AddWeightResponse>>(),
    patchMe: vi.fn<() => Promise<PatchMeResponse>>(),
  };
}
type FakeApi = ReturnType<typeof fakeApi>;
const clientOf = (fake: FakeApi): ApiClient => fake as unknown as ApiClient;

function seed() {
  local.applySync(scope, makeSync({ foods: [makeFood('f1', '苹果', 350), makeFood('f2', '鸡蛋', 75)] }));
}

beforeEach(() => {
  local.resetLocalDataMemory();
});

describe('flushPendingOps：待同步队列重放', () => {
  it('按入队顺序重放四类操作并清空队列', async () => {
    seed();
    local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派', calories_kcal: 400 });
    local.localDeleteFood(scope, DATE, 'f2');
    local.localUpsertWeight(scope, DATE, 79.5);
    local.localPatchProfile(scope, { nickname: '新名字' });

    const fake = fakeApi();
    const patched = makeFood('f1', '苹果派', 400);
    fake.patchFood.mockResolvedValue({ food: patched, total_calories: 400, food_count: 1 });
    fake.deleteFood.mockResolvedValue({ deleted: true, total_calories: 400, food_count: 1 });
    fake.addWeight.mockResolvedValue({ weight: makeWeight(DATE, 79.5), weight_goal: makeGoal({ current_weight_kg: 79.5 }), created: true });
    fake.patchMe.mockResolvedValue({ user: makeUser({ nickname: '新名字' }) });

    const res = await flushPendingOps(scope, clientOf(fake));
    expect(res).toEqual({ synced: 4, errors: [], stoppedByNetwork: false, stoppedByAuth: false });
    expect(fake.patchFood).toHaveBeenCalledWith('f1', { food_name: '苹果派', calories_kcal: 400 });
    expect(fake.deleteFood).toHaveBeenCalledWith('f2');
    expect(fake.addWeight).toHaveBeenCalledWith(79.5);
    expect(fake.patchMe).toHaveBeenCalledWith({ nickname: '新名字' });
    // 调用顺序按入队顺序
    expect(fake.patchFood.mock.invocationCallOrder[0]!).toBeLessThan(fake.deleteFood.mock.invocationCallOrder[0]!);
    expect(fake.deleteFood.mock.invocationCallOrder[0]!).toBeLessThan(fake.addWeight.mock.invocationCallOrder[0]!);
    expect(fake.addWeight.mock.invocationCallOrder[0]!).toBeLessThan(fake.patchMe.mock.invocationCallOrder[0]!);

    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods.map((f) => f.id)).toEqual(['f1']);
    expect(d.weights[0]!.weight_kg).toBe(79.5);
    expect(d.user!.nickname).toBe('新名字');
  });

  it('网络错误：保留队列与乐观结果，停止重放后续操作', async () => {
    seed();
    local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派' });
    local.localUpsertWeight(scope, DATE, 79.5);

    const fake = fakeApi();
    fake.patchFood.mockRejectedValue(new ApiError('NETWORK_ERROR', 0));

    const res = await flushPendingOps(scope, clientOf(fake));
    expect(res).toMatchObject({ synced: 0, stoppedByNetwork: true, stoppedByAuth: false, errors: [] });
    expect(fake.addWeight).not.toHaveBeenCalled();
    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(2);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')!.food_name).toBe('苹果派');
    expect(d.weights[0]!.weight_kg).toBe(79.5);
  });

  it('401：停止并保留队列（等待重新登录）', async () => {
    seed();
    local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派' });
    const fake = fakeApi();
    fake.patchFood.mockRejectedValue(new ApiError('UNAUTHORIZED', 401));
    const res = await flushPendingOps(scope, clientOf(fake));
    expect(res).toMatchObject({ synced: 0, stoppedByAuth: true, stoppedByNetwork: false });
    expect(local.readLocal(scope).pending).toHaveLength(1);
  });

  it('4xx 永久失败：回滚该条乐观修改、上报错误并继续处理后续队列', async () => {
    seed();
    local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派', calories_kcal: 400 });
    const opWeight = local.localUpsertWeight(scope, DATE, 79.5);

    const fake = fakeApi();
    fake.patchFood.mockRejectedValue(new ApiError('PAST_READ_ONLY', 409));
    fake.addWeight.mockResolvedValue({ weight: makeWeight(DATE, 79.5), weight_goal: makeGoal({ current_weight_kg: 79.5 }), created: true });

    const res = await flushPendingOps(scope, clientOf(fake));
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toMatchObject({ code: 'PAST_READ_ONLY', opId: expect.any(String) });
    expect(res.synced).toBe(1);
    expect(fake.addWeight).toHaveBeenCalledTimes(1);

    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    // 修正被回滚
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')).toMatchObject({ food_name: '苹果', calories_kcal: 350 });
    // 后续体重成功
    expect(d.weights[0]).toMatchObject({ date: DATE, weight_kg: 79.5 });
    expect(opWeight).toBeTruthy();
  });

  it('删除遇 404 视为已删除（成功出队，不回滚）', async () => {
    seed();
    local.localDeleteFood(scope, DATE, 'f2');
    const fake = fakeApi();
    fake.deleteFood.mockRejectedValue(new ApiError('NOT_FOUND', 404));
    const res = await flushPendingOps(scope, clientOf(fake));
    expect(res).toMatchObject({ synced: 1, errors: [], stoppedByNetwork: false });
    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods.map((f) => f.id)).toEqual(['f1']);
  });
});

describe('syncOwn：拉取并合并自己的数据', () => {
  it('/api/sync 成功：合并到本地（不调用旧接口）', async () => {
    const fake = fakeApi();
    fake.sync.mockResolvedValue(makeSync({ foods: [makeFood('f9', '板面', 580)], weights: [makeWeight(DATE, 78.5)], weights_has_more: true }));

    const res = await syncOwn(scope, clientOf(fake));
    expect(res).toEqual({ ok: true, offline: false, pendingErrors: [] });
    expect(fake.me).not.toHaveBeenCalled();
    const d = local.readLocal(scope);
    expect(d.days[DATE]!.foods[0]).toMatchObject({ id: 'f9', food_name: '板面', calories_kcal: 580 });
    expect(d.weights[0]!.weight_kg).toBe(78.5);
    expect(d.weightsHasMore).toBe(true);
    expect(d.today).toBe(DATE);
  });

  it('先重放待同步队列再拉 /api/sync', async () => {
    seed();
    local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派' });
    const fake = fakeApi();
    fake.patchFood.mockResolvedValue({ food: makeFood('f1', '苹果派', 350), total_calories: 350, food_count: 1 });
    fake.sync.mockResolvedValue(makeSync({ foods: [makeFood('f1', '苹果派', 350), makeFood('f2', '鸡蛋', 75)] }));

    const res = await syncOwn(scope, clientOf(fake));
    expect(res.ok).toBe(true);
    expect(fake.patchFood).toHaveBeenCalledTimes(1);
    expect(fake.sync).toHaveBeenCalledTimes(1);
    expect(fake.patchFood.mock.invocationCallOrder[0]!).toBeLessThan(fake.sync.mock.invocationCallOrder[0]!);
    const d = local.readLocal(scope);
    expect(d.pending).toHaveLength(0);
    expect(d.days[DATE]!.foods.find((f) => f.id === 'f1')!.food_name).toBe('苹果派');
  });

  it('旧后端（/api/sync 404）：回退旧接口拼装并合并', async () => {
    const fake = fakeApi();
    fake.sync.mockRejectedValue(new ApiError('NOT_FOUND', 404));
    fake.me.mockResolvedValue({ user: makeUser({ nickname: '旧后端' }), onboarding_required: false });
    fake.weightGoal.mockResolvedValue(makeGoal());
    fake.weights.mockResolvedValue({ today: DATE, weights: [makeWeight(DATE, 80)], has_more: false });
    fake.foods.mockResolvedValue({
      today: DATE,
      date: DATE,
      read_only: false,
      foods: [makeFood('f1', '苹果', 350)],
      total_calories: 350,
      food_count: 1,
      has_records: true,
    });

    const res = await syncOwn(scope, clientOf(fake));
    expect(res).toEqual({ ok: true, offline: false, pendingErrors: [] });
    expect(fake.me).toHaveBeenCalledTimes(1);
    expect(fake.foods).toHaveBeenCalledTimes(1);
    const d = local.readLocal(scope);
    expect(d.user!.nickname).toBe('旧后端');
    expect(d.days[DATE]!.foods[0]!.food_name).toBe('苹果');
    expect(d.weights).toHaveLength(1);
  });

  it('网络失败：返回 offline，保留本地缓存（不抛错）', async () => {
    seed();
    const fake = fakeApi();
    fake.sync.mockRejectedValue(new ApiError('NETWORK_ERROR', 0));
    const res = await syncOwn(scope, clientOf(fake));
    expect(res).toMatchObject({ ok: false, offline: true, pendingErrors: [] });
    const d = local.readLocal(scope);
    expect(d.days[DATE]!.foods).toHaveLength(2);
    expect(d.user!.nickname).toBe('小美');
  });

  it('队列重放遇网络错误：直接视为离线，不再请求 /api/sync', async () => {
    seed();
    local.localPatchFood(scope, DATE, 'f1', { food_name: '苹果派' });
    const fake = fakeApi();
    fake.patchFood.mockRejectedValue(new ApiError('NETWORK_ERROR', 0));
    const res = await syncOwn(scope, clientOf(fake));
    expect(res).toMatchObject({ ok: false, offline: true });
    expect(fake.sync).not.toHaveBeenCalled();
    expect(local.readLocal(scope).pending).toHaveLength(1);
  });
});

describe('syncPk：只拉对方数据', () => {
  const buddy = {
    id: 'room-1',
    paired_date: DATE,
    paired_at: `${DATE}T05:00:00.000Z`,
    updated_at: `${DATE}T05:00:00.000Z`,
    other: {
      nickname: '小满',
      avatar_key: 'sprout' as const,
      total_calories: 170,
      food_count: 2,
      has_records: true,
      foods: [
        { id: 'pf1', food_name: '苹果', calories_kcal: 95, image_id: null },
        { id: 'pf2', food_name: '鸡蛋', calories_kcal: 75, image_id: null },
      ],
    },
  };

  it('/api/pk 已配对：合并房间到当日 PK 缓存', async () => {
    const fake = fakeApi();
    fake.pk.mockResolvedValue({
      paired: true,
      today: DATE,
      date: DATE,
      read_only: false,
      my_code: 'ABC123',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      rooms: [buddy],
    });
    const res = await syncPk(scope, clientOf(fake));
    expect(res).toMatchObject({ ok: true, offline: false });
    const d = local.readLocal(scope);
    expect(d.pk[DATE]).toMatchObject({ paired: true, myCode: 'ABC123' });
    expect(d.pk[DATE]!.rooms[0]!.other.foods.map((f) => f.food_name)).toEqual(['苹果', '鸡蛋']);
    // pk 缓存里绝不含 me
    expect(d.pk[DATE]!.rooms[0]).not.toHaveProperty('me');
    expect(fake.room).not.toHaveBeenCalled();
  });

  it('旧后端（/api/pk 404）：回退 /api/room 并去掉 me', async () => {
    const fake = fakeApi();
    fake.pk.mockRejectedValue(new ApiError('NOT_FOUND', 404));
    const room: PairedRoomResponseDto = {
      paired: true,
      today: DATE,
      date: DATE,
      read_only: false,
      my_code: 'ABC123',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      me: { nickname: '小美', avatar_key: 'peach', total_calories: 350, food_count: 1, has_records: true, foods: [] },
      rooms: [buddy],
    };
    fake.room.mockResolvedValue(room);

    const res = await syncPk(scope, clientOf(fake));
    expect(res.ok).toBe(true);
    const d = local.readLocal(scope);
    expect(d.pk[DATE]!.rooms).toHaveLength(1);
    expect(d.pk[DATE]!.rooms[0]).not.toHaveProperty('me');
  });

  it('旧后端未配对：回退 /api/room 写入连接码', async () => {
    const fake = fakeApi();
    fake.pk.mockRejectedValue(new ApiError('NOT_FOUND', 404));
    fake.room.mockResolvedValue({ paired: false, today: DATE, my_code: 'XYZ789', my_code_updated_at: `${DATE}T05:00:00.000Z` });
    const res = await syncPk(scope, clientOf(fake));
    expect(res.ok).toBe(true);
    expect(local.localPkOf(local.readLocal(scope), DATE)).toMatchObject({ paired: false, myCode: 'XYZ789' });
  });

  it('网络失败：返回 offline 且不破坏已有 PK 缓存', async () => {
    local.applyPk(scope, {
      paired: true,
      today: DATE,
      date: DATE,
      read_only: false,
      my_code: 'ABC123',
      my_code_updated_at: `${DATE}T05:00:00.000Z`,
      rooms: [buddy],
    });
    const fake = fakeApi();
    fake.pk.mockRejectedValue(new ApiError('NETWORK_ERROR', 0));
    const res = await syncPk(scope, clientOf(fake));
    expect(res).toMatchObject({ ok: false, offline: true });
    expect(local.localPkOf(local.readLocal(scope), DATE)!.rooms).toHaveLength(1);
  });
});

describe('loadOlderWeights / hasFoodsCached', () => {
  it('历史分页：并入更早记录并更新 hasMore', async () => {
    local.applySync(scope, makeSync({ weights: [makeWeight(DATE, 80)], weights_has_more: true }));
    const fake = fakeApi();
    fake.weights.mockResolvedValue({ today: DATE, weights: [makeWeight(YESTERDAY, 80.5)], has_more: false });
    const res = await loadOlderWeights(scope, clientOf(fake), DATE, 30);
    expect(res.ok).toBe(true);
    expect(fake.weights).toHaveBeenCalledWith({ limit: 30, before: DATE });
    const d = local.readLocal(scope);
    expect(d.weights.map((w) => w.date)).toEqual([DATE, YESTERDAY]);
    expect(d.weightsHasMore).toBe(false);
  });

  it('hasFoodsCached：未缓存日期 false，缓存后 true', () => {
    expect(hasFoodsCached(scope, DATE)).toBe(false);
    local.applySync(scope, makeSync());
    expect(hasFoodsCached(scope, DATE)).toBe(true);
    expect(hasFoodsCached(scope, YESTERDAY)).toBe(false);
  });
});
