/**
 * 本地优先数据层（v1.0.0，用户反馈：「大部分数据保存在用户本地，仅在 PK 页再拉对方的数据」）：
 *
 * 职责（与 localStore 的「原图 / 待上传照片」分层，互不混用）：
 * - 本机缓存当前账号的：用户资料、体重目标、体重记录、按日食物、房间/对方 PK 数据、待同步修改；
 * - 页面先渲染本地数据（同步读取，立即可用），后台用 /api/sync、/api/pk 刷新并合并；
 * - 写操作（修正食物 / 删除食物 / 更新体重 / 修改资料）先乐观更新本地并进入待同步队列，
 *   网络不稳时保留队列、下次前台/刷新/进页自动重放；永久失败（4xx）回滚并上报；
 * - 存储：`localStorage` 键 `rp.data.<server>_<userId>`（原生 WebView 与浏览器均持久；按账号隔离）；
 *   图片不存这里：本机原图走 localStore，服务端图（缩略图/展示图）走 media 的持久缓存。
 * - 退出登录：保留本地缓存（同账号再次进入秒开），清空待同步队列（由 SessionContext 调用）。
 * - 结构版本 v:1；解析失败/版本不符时丢弃重来（不阻塞启动）。
 */
import { useSyncExternalStore } from 'react';
import {
  TARGET_NOTE,
  computeWeightProgress,
  localTodayInZone,
  targetWeightKg,
} from '@reliang-pk/shared';
import type { StoreScope } from './localStore';
import { serverKey } from './server';
import type {
  AvatarKey,
  Food,
  PkResponse,
  RoomBuddyDto,
  SyncResponse,
  User,
  WeightEntry,
  WeightGoal,
  WeightsResponse,
} from './types';

export const LOCAL_DATA_VERSION = 1 as const;

export interface LocalFoodsDay {
  date: string;
  foods: Food[];
  readOnly: boolean;
  syncedAt: number;
}

export interface LocalPkDay {
  date: string;
  paired: boolean;
  readOnly: boolean;
  myCode: string;
  myCodeUpdatedAt: string;
  rooms: RoomBuddyDto[];
  syncedAt: number;
}

export type PendingMutationKind = 'food_patch' | 'food_delete' | 'weight' | 'profile';

export interface PendingMutation {
  opId: string;
  kind: PendingMutationKind;
  createdAt: number;
  attempts: number;
  lastErrorCode?: string;
  /** food_patch / food_delete / weight（写入目标日期） */
  date?: string;
  foodId?: string;
  patch?: { food_name?: string; calories_kcal?: number };
  /** 回滚用：修改前的食物（null = 不存在） */
  prevFood?: Food | null;
  /** weight（kg，写入 date 当天） */
  weightKg?: number;
  prevWeight?: WeightEntry | null;
  /** profile */
  profilePatch?: { nickname?: string; avatar_key?: AvatarKey; height_cm?: number };
  prevUser?: User | null;
}

export interface LocalData {
  v: typeof LOCAL_DATA_VERSION;
  userId: string;
  /** 服务端 today（最近一次 sync/pk 得知）；未知时 null。 */
  today: string | null;
  user: User | null;
  goal: WeightGoal | null;
  weights: WeightEntry[];
  weightsHasMore: boolean;
  weightsSyncedAt: number;
  days: Record<string, LocalFoodsDay>;
  pk: Record<string, LocalPkDay>;
  pending: PendingMutation[];
  syncedAt: number;
}

// ---------------------------------------------------------------------------
// 存储键 / 内存缓存 / 订阅
// ---------------------------------------------------------------------------
function sanitizeServer(server: string): string {
  return serverKey(server).replace(/[^A-Za-z0-9_.-]/g, '_');
}

export function localDataKey(scope: StoreScope): string {
  return `rp.data.${sanitizeServer(scope.server)}_${scope.userId}`;
}

function emptyLocal(userId: string): LocalData {
  return {
    v: LOCAL_DATA_VERSION,
    userId,
    today: null,
    user: null,
    goal: null,
    weights: [],
    weightsHasMore: false,
    weightsSyncedAt: 0,
    days: {},
    pk: {},
    pending: [],
    syncedAt: 0,
  };
}

function normalizeLocal(raw: Partial<LocalData>, userId: string): LocalData {
  const base = emptyLocal(userId);
  return {
    ...base,
    today: typeof raw.today === 'string' ? raw.today : null,
    user: raw.user ?? null,
    goal: raw.goal ?? null,
    weights: Array.isArray(raw.weights) ? raw.weights : [],
    weightsHasMore: raw.weightsHasMore === true,
    weightsSyncedAt: typeof raw.weightsSyncedAt === 'number' ? raw.weightsSyncedAt : 0,
    days: raw.days && typeof raw.days === 'object' ? raw.days : {},
    pk: raw.pk && typeof raw.pk === 'object' ? raw.pk : {},
    pending: Array.isArray(raw.pending) ? raw.pending : [],
    syncedAt: typeof raw.syncedAt === 'number' ? raw.syncedAt : 0,
  };
}

const mem = new Map<string, LocalData>();
const listeners = new Map<string, Set<() => void>>();
/** 未登录/无 scope 时返回的稳定空数据。 */
const EMPTY_LOCAL = emptyLocal('');

/** 同步读取本地数据（首次从 localStorage 解析，之后走内存缓存；返回引用稳定，变更时才替换）。 */
export function readLocal(scope: StoreScope): LocalData {
  const key = localDataKey(scope);
  const hit = mem.get(key);
  if (hit) return hit;
  let parsed: LocalData | null = null;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (raw) {
      const obj = JSON.parse(raw) as Partial<LocalData> | null;
      if (obj && obj.v === LOCAL_DATA_VERSION && obj.userId === scope.userId) parsed = normalizeLocal(obj, scope.userId);
    }
  } catch {
    parsed = null;
  }
  const data = parsed ?? emptyLocal(scope.userId);
  mem.set(key, data);
  return data;
}

function emit(key: string): void {
  const set = listeners.get(key);
  if (!set) return;
  for (const cb of Array.from(set)) {
    try {
      cb();
    } catch {
      /* 监听器异常不影响写入 */
    }
  }
}

function persist(key: string, data: LocalData): void {
  mem.set(key, data);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(data));
  } catch {
    /* 配额/隐私模式失败：保留内存副本，本次会话仍可用 */
  }
  emit(key);
}

/** 订阅某账号本地数据的变更。 */
export function subscribeLocal(scope: StoreScope, cb: () => void): () => void {
  const key = localDataKey(scope);
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(cb);
  return () => {
    const cur = listeners.get(key);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) listeners.delete(key);
  };
}

/** 更新本地数据（不可变替换 + 持久化 + 通知订阅者）。 */
export function updateLocal(scope: StoreScope, updater: (prev: LocalData) => LocalData): LocalData {
  const key = localDataKey(scope);
  const prev = readLocal(scope);
  const next = updater(prev);
  if (next === prev) return prev;
  persist(key, next);
  return next;
}

/** React 钩子：订阅本地数据（无 scope 时返回空数据）。 */
export function useLocalData(scope: StoreScope | null): LocalData {
  const key = scope ? localDataKey(scope) : '';
  const subscribe = (cb: () => void): (() => void) => (scope ? subscribeLocal(scope, cb) : () => {});
  const getSnapshot = (): LocalData => (scope ? readLocal(scope) : EMPTY_LOCAL);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 清空内存缓存（测试用；不删 localStorage）。 */
export function resetLocalDataMemory(): void {
  mem.clear();
  listeners.clear();
}

/** 清空某账号的全部本机数据（含 localStorage；「清理本机缓存」/测试用）。 */
export function clearLocalDataAll(scope: StoreScope): void {
  const key = localDataKey(scope);
  mem.delete(key);
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  emit(key);
}

/** 缓存用户资料到本地（启动/登录/更新资料后调用；不改变其它数据）。 */
export function cacheUser(scope: StoreScope, user: User): LocalData {
  return updateLocal(scope, (d) => ({ ...d, user, updatedAt: Date.now() }));
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------
const nowIso = (): string => new Date().toISOString();

function newOpId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* fallthrough */
  }
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sortWeightsDesc(list: WeightEntry[]): WeightEntry[] {
  return [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function sortFoodsAsc(list: Food[]): Food[] {
  return [...list].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
}

/** 应用资料补丁到用户（nickname/avatar_key/height_cm）。 */
export function applyProfilePatch(user: User, patch: { nickname?: string; avatar_key?: AvatarKey; height_cm?: number }): User {
  return {
    ...user,
    ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
    ...(patch.avatar_key !== undefined ? { avatar_key: patch.avatar_key } : {}),
    ...(patch.height_cm !== undefined ? { height_cm: patch.height_cm } : {}),
  };
}

/**
 * 由本地数据推导体重目标（与后端 buildWeightGoal 同口径）：
 * - initial 取服务端已下发目标的 initial_weight_kg（首次建档快照）；
 * - current = 本地体重列表里最新一条，无记录回退 initial；
 * - 目标/状态/进度由当前身高实时计算（改身高只变身高，初始快照不变）。
 */
export function deriveGoal(data: Pick<LocalData, 'user' | 'goal' | 'weights' | 'today'>): WeightGoal | null {
  const height = data.user?.height_cm ?? data.goal?.height_cm ?? null;
  if (height === null) return data.goal;
  const sorted = sortWeightsDesc(data.weights);
  const latest = sorted[0] ?? null;
  const initial = data.goal?.initial_weight_kg ?? latest?.weight_kg ?? null;
  if (initial === null) return data.goal;
  const current = latest ? latest.weight_kg : (data.goal?.current_weight_kg ?? initial);
  const target = targetWeightKg(height);
  const p = computeWeightProgress(initial, current, target);
  return {
    height_cm: height,
    initial_weight_kg: initial,
    current_weight_kg: current,
    target_weight_kg: target,
    diff_kg: p.diffKg,
    status: p.status,
    progress: p.progress,
    progress_percent: p.progressPercent,
    status_text: p.statusText,
    target_note: TARGET_NOTE,
    current_date: latest ? latest.date : (data.goal?.current_date ?? data.today ?? ''),
  };
}

// ---------------------------------------------------------------------------
// 待同步队列叠加（把 pending 的乐观修改套到服务端/本地数据上）
// ---------------------------------------------------------------------------
export function applyPendingToFoods(baseFoods: Food[], pending: PendingMutation[], date: string): Food[] {
  let foods = [...baseFoods];
  const ops = pending.filter((p) => p.date === date && (p.kind === 'food_patch' || p.kind === 'food_delete'));
  for (const op of ops) {
    const idx = foods.findIndex((f) => f.id === op.foodId);
    if (idx < 0) continue;
    if (op.kind === 'food_delete') {
      foods = foods.filter((f) => f.id !== op.foodId);
    } else if (op.kind === 'food_patch' && op.patch) {
      const prev = foods[idx]!;
      foods = foods.map((f) =>
        f.id === op.foodId
          ? {
              ...f,
              ...(op.patch!.food_name !== undefined ? { food_name: op.patch!.food_name } : {}),
              ...(op.patch!.calories_kcal !== undefined ? { calories_kcal: op.patch!.calories_kcal } : {}),
              source_label: '手动修正' as const,
              edited_by_user: true,
              updated_at: prev.updated_at,
            }
          : f,
      );
    }
  }
  return sortFoodsAsc(foods);
}

export function mergeWeightsWithPending(baseWeights: WeightEntry[], pending: PendingMutation[]): WeightEntry[] {
  const byDate = new Map<string, WeightEntry>();
  for (const w of baseWeights) byDate.set(w.date, w);
  for (const op of pending) {
    if (op.kind !== 'weight' || !op.date || op.weightKg === undefined) continue;
    const prev = op.prevWeight ?? null;
    byDate.set(op.date, {
      id: prev?.id ?? `local-${op.date}`,
      date: op.date,
      weight_kg: op.weightKg,
      created_at: prev?.created_at ?? new Date(op.createdAt).toISOString(),
      updated_at: new Date(op.createdAt).toISOString(),
    });
  }
  return sortWeightsDesc(Array.from(byDate.values()));
}

// ---------------------------------------------------------------------------
// 合并服务端结果
// ---------------------------------------------------------------------------

/** 合并 /api/sync 结果（保留待同步修改的叠加；服务端数据为准、pending 覆盖在其上）。 */
export function applySync(scope: StoreScope, res: SyncResponse, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => {
    const pending = cur.pending;
    let user = res.user;
    for (const op of pending) {
      if (op.kind === 'profile' && op.profilePatch) user = applyProfilePatch(user, op.profilePatch);
    }
    const weights = mergeWeightsWithPending(res.weights, pending);
    const foods = applyPendingToFoods(res.foods, pending, res.date);
    let goal = res.weight_goal;
    const p = {
      ...cur,
      today: res.today,
      user,
      goal: cur.goal,
      weights,
      days: { ...cur.days, [res.date]: { date: res.date, foods, readOnly: res.read_only, syncedAt: now } },
    };
    const needDerive = pending.some(
      (op) => op.kind === 'weight' || (op.kind === 'profile' && op.profilePatch?.height_cm !== undefined),
    );
    if (needDerive) goal = deriveGoal(p) ?? res.weight_goal;
    return {
      ...p,
      goal,
      weightsHasMore: res.weights_has_more,
      weightsSyncedAt: now,
      syncedAt: now,
    };
  });
}

/** 合并 /api/pk 结果（仅对方数据 + 配对元信息）。未配对时清掉所有日期缓存里的对方数据。 */
export function applyPk(scope: StoreScope, res: PkResponse, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => {
    if (!res.paired) {
      const pk: Record<string, LocalPkDay> = {};
      for (const [date, day] of Object.entries(cur.pk)) {
        pk[date] = { ...day, paired: false, rooms: [] };
      }
      pk[res.today] = {
        date: res.today,
        paired: false,
        readOnly: false,
        myCode: res.my_code,
        myCodeUpdatedAt: res.my_code_updated_at,
        rooms: [],
        syncedAt: now,
      };
      return { ...cur, today: res.today, pk };
    }
    const day: LocalPkDay = {
      date: res.date,
      paired: true,
      readOnly: res.read_only,
      myCode: res.my_code,
      myCodeUpdatedAt: res.my_code_updated_at,
      rooms: res.rooms,
      syncedAt: now,
    };
    return { ...cur, today: res.today, pk: { ...cur.pk, [res.date]: day } };
  });
}

/** 配对成功（/pairing/confirm 返回完整 PairedRoom）→ 立即写入本地 PK 缓存（含 me 的完整房间数据）。 */
export function applyPairedRoom(scope: StoreScope, res: { today: string; date: string; read_only: boolean; my_code: string; my_code_updated_at: string; rooms: RoomBuddyDto[] }, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => ({
    ...cur,
    today: res.today,
    pk: {
      ...cur.pk,
      [res.date]: {
        date: res.date,
        paired: true,
        readOnly: res.read_only,
        myCode: res.my_code,
        myCodeUpdatedAt: res.my_code_updated_at,
        rooms: res.rooms,
        syncedAt: now,
      },
    },
  }));
}

/** 刷新连接码成功 → 更新本地所有 PK 缓存里的 my_code。 */
export function applyMyCode(scope: StoreScope, code: { my_code: string; my_code_updated_at: string }): LocalData {
  return updateLocal(scope, (cur) => {
    const pk: Record<string, LocalPkDay> = {};
    for (const [date, day] of Object.entries(cur.pk)) {
      pk[date] = { ...day, myCode: code.my_code, myCodeUpdatedAt: code.my_code_updated_at };
    }
    return { ...cur, pk };
  });
}

/** 按房间解绑成功 → 先本地移除该房间（随后 syncPk 再校准）；没有剩余房间的日期置为未配对。 */
export function removeRoomLocal(scope: StoreScope, roomId: string): LocalData {
  return updateLocal(scope, (cur) => {
    const pk: Record<string, LocalPkDay> = {};
    for (const [date, day] of Object.entries(cur.pk)) {
      const rooms = day.rooms.filter((r) => r.id !== roomId);
      pk[date] = { ...day, rooms, paired: rooms.length > 0 };
    }
    return { ...cur, pk };
  });
}

/** 历史分页：把更早的体重记录并入本地（去重，服务端为准）。 */
export function mergeOlderWeights(scope: StoreScope, res: WeightsResponse, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => {
    const byDate = new Map<string, WeightEntry>();
    for (const w of [...cur.weights, ...res.weights]) byDate.set(w.date, w);
    const weights = mergeWeightsWithPending(Array.from(byDate.values()), cur.pending);
    return { ...cur, weights, weightsHasMore: res.has_more, weightsSyncedAt: now };
  });
}

/** 写入一条已成功创建的食物（照片/文字上传成功后，由 HomePage 调用）。 */
export function applyFoodCreated(scope: StoreScope, food: Food, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => {
    const date = food.date;
    const day = cur.days[date] ?? { date, foods: [], readOnly: false, syncedAt: 0 };
    const foods = sortFoodsAsc([...day.foods.filter((f) => f.id !== food.id), food]);
    return { ...cur, days: { ...cur.days, [date]: { ...day, foods, syncedAt: now } } };
  });
}

// ---------------------------------------------------------------------------
// 乐观写操作 + 待同步队列
// ---------------------------------------------------------------------------

/** 修正食物（乐观）：立即改本地 + 入队；返回 opId。食物不存在时返回 null。 */
export function localPatchFood(
  scope: StoreScope,
  date: string,
  foodId: string,
  patch: { food_name?: string; calories_kcal?: number },
): string | null {
  const cur = readLocal(scope);
  const day = cur.days[date];
  const prev = day?.foods.find((f) => f.id === foodId) ?? null;
  if (!day || !prev) return null;
  const opId = newOpId();
  updateLocal(scope, (c) => {
    const d = c.days[date];
    if (!d) return c;
    const foods = sortFoodsAsc(
      d.foods.map((f) =>
        f.id === foodId
          ? {
              ...f,
              ...(patch.food_name !== undefined ? { food_name: patch.food_name } : {}),
              ...(patch.calories_kcal !== undefined ? { calories_kcal: patch.calories_kcal } : {}),
              source_label: '手动修正' as const,
              edited_by_user: true,
              updated_at: nowIso(),
            }
          : f,
      ),
    );
    const op: PendingMutation = {
      opId,
      kind: 'food_patch',
      createdAt: Date.now(),
      attempts: 0,
      date,
      foodId,
      patch: { ...patch },
      prevFood: prev,
    };
    return { ...c, days: { ...c.days, [date]: { ...d, foods } }, pending: [...c.pending, op] };
  });
  return opId;
}

/** 删除食物（乐观）：立即从本地移除 + 入队；返回 opId。 */
export function localDeleteFood(scope: StoreScope, date: string, foodId: string): string | null {
  const cur = readLocal(scope);
  const day = cur.days[date];
  const prev = day?.foods.find((f) => f.id === foodId) ?? null;
  if (!day || !prev) return null;
  const opId = newOpId();
  updateLocal(scope, (c) => {
    const d = c.days[date];
    if (!d) return c;
    const op: PendingMutation = {
      opId,
      kind: 'food_delete',
      createdAt: Date.now(),
      attempts: 0,
      date,
      foodId,
      prevFood: prev,
    };
    return {
      ...c,
      days: { ...c.days, [date]: { ...d, foods: d.foods.filter((f) => f.id !== foodId) } },
      pending: [...c.pending, op],
    };
  });
  return opId;
}

/** 更新当日体重（乐观）：立即写本地 + 重算目标 + 入队；返回 opId。 */
export function localUpsertWeight(scope: StoreScope, date: string, weightKg: number): string {
  const opId = newOpId();
  updateLocal(scope, (cur) => {
    const prev = cur.weights.find((w) => w.date === date) ?? null;
    const entry: WeightEntry = {
      id: prev?.id ?? `local-${date}`,
      date,
      weight_kg: weightKg,
      created_at: prev?.created_at ?? nowIso(),
      updated_at: nowIso(),
    };
    const weights = sortWeightsDesc([entry, ...cur.weights.filter((w) => w.date !== date)]);
    const op: PendingMutation = {
      opId,
      kind: 'weight',
      createdAt: Date.now(),
      attempts: 0,
      date,
      weightKg,
      prevWeight: prev,
    };
    const next: LocalData = {
      ...cur,
      today: cur.today ?? date,
      weights,
      pending: [...cur.pending, op],
    };
    return { ...next, goal: deriveGoal(next) ?? next.goal };
  });
  return opId;
}

/** 修改资料（乐观）：立即改本地用户 + 重算目标（身高变化时）+ 入队；返回 opId。 */
export function localPatchProfile(
  scope: StoreScope,
  patch: { nickname?: string; avatar_key?: AvatarKey; height_cm?: number },
): string | null {
  const cur = readLocal(scope);
  if (!cur.user) return null;
  const opId = newOpId();
  const prevUser = cur.user;
  updateLocal(scope, (c) => {
    if (!c.user) return c;
    const user = applyProfilePatch(c.user, patch);
    const op: PendingMutation = {
      opId,
      kind: 'profile',
      createdAt: Date.now(),
      attempts: 0,
      profilePatch: { ...patch },
      prevUser,
    };
    const next: LocalData = { ...c, user, pending: [...c.pending, op] };
    return patch.height_cm !== undefined ? { ...next, goal: deriveGoal(next) ?? next.goal } : next;
  });
  return opId;
}

// ---------------------------------------------------------------------------
// 服务端成功 / 永久失败的结果合并
// ---------------------------------------------------------------------------

/** 修正成功：用服务端返回的食物替换本地，并移除该 pending。 */
export function applyFoodResult(scope: StoreScope, date: string, opId: string, food: Food, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => {
    const pending = cur.pending.filter((p) => p.opId !== opId);
    const day = cur.days[date] ?? { date, foods: [], readOnly: false, syncedAt: 0 };
    const foods = sortFoodsAsc([...day.foods.filter((f) => f.id !== food.id), food]);
    return { ...cur, days: { ...cur.days, [date]: { ...day, foods, syncedAt: now } }, pending };
  });
}

/** 删除成功：本地已移除，只需移除该 pending（服务端 404 视为已删除）。 */
export function removePendingOp(scope: StoreScope, opId: string): LocalData {
  return updateLocal(scope, (cur) => ({ ...cur, pending: cur.pending.filter((p) => p.opId !== opId) }));
}

/** 体重保存成功：用服务端体重/目标替换（含跨零点修正），并移除该 pending。 */
export function applyWeightResult(
  scope: StoreScope,
  res: { weight: WeightEntry; weight_goal: WeightGoal },
  opId: string,
  now: number = Date.now(),
): LocalData {
  return updateLocal(scope, (cur) => {
    const op = cur.pending.find((p) => p.opId === opId);
    const pending = cur.pending.filter((p) => p.opId !== opId);
    // 去掉本地乐观/同日期旧条目，再放入服务端权威条目
    let weights = cur.weights.filter((w) => w.id !== res.weight.id && w.date !== res.weight.date);
    if (op && op.date && op.date !== res.weight.date) {
      weights = weights.filter((w) => !(w.date === op.date && w.id === `local-${op.date}`));
    }
    weights = sortWeightsDesc([res.weight, ...weights]);
    const next: LocalData = { ...cur, weights, goal: res.weight_goal, pending, weightsSyncedAt: now };
    const needDerive = pending.some(
      (p) => p.kind === 'weight' || (p.kind === 'profile' && p.profilePatch?.height_cm !== undefined),
    );
    return needDerive ? { ...next, goal: deriveGoal(next) ?? res.weight_goal } : next;
  });
}

/** 资料保存成功：服务端用户为准（再把尚未完成的资料 pending 叠加回去），移除该 pending。 */
export function applyProfileResult(scope: StoreScope, user: User, opId: string, now: number = Date.now()): LocalData {
  return updateLocal(scope, (cur) => {
    const pending = cur.pending.filter((p) => p.opId !== opId);
    let merged = user;
    for (const op of pending) {
      if (op.kind === 'profile' && op.profilePatch) merged = applyProfilePatch(merged, op.profilePatch);
    }
    const next: LocalData = { ...cur, user: merged, pending, syncedAt: cur.syncedAt };
    const needDerive = pending.some(
      (p) => p.kind === 'weight' || (p.kind === 'profile' && p.profilePatch?.height_cm !== undefined),
    );
    return needDerive ? { ...next, goal: deriveGoal(next) ?? next.goal } : next;
  });
}

/**
 * 永久失败回滚：把该 pending 的乐观效果撤销（其余 pending 保留），并移出队列。
 * 调用方负责 toast 提示。
 */
export function revertPending(scope: StoreScope, opId: string): LocalData {
  return updateLocal(scope, (cur) => {
    const op = cur.pending.find((p) => p.opId === opId);
    if (!op) return cur;
    const pending = cur.pending.filter((p) => p.opId !== opId);
    if (op.kind === 'food_patch' || op.kind === 'food_delete') {
      const date = op.date;
      const day = date ? cur.days[date] : undefined;
      if (!date || !day) return { ...cur, pending };
      let foods = day.foods;
      if (op.kind === 'food_delete') {
        // 撤销删除：食物放回（若已被其它 pending 修改则以 pending 为准 → 先放回再重放该日期剩余的 pending）
        if (op.prevFood && !foods.some((f) => f.id === op.prevFood!.id)) {
          foods = sortFoodsAsc([...foods, op.prevFood]);
        }
      } else {
        foods = foods.map((f) => (f.id === op.foodId && op.prevFood ? op.prevFood : f));
      }
      // 重放该日期剩余的 pending（保住后续未失败的乐观修改）
      foods = applyPendingToFoods(foods, pending, date);
      return { ...cur, days: { ...cur.days, [date]: { ...day, foods } }, pending };
    }
    if (op.kind === 'weight') {
      const date = op.date;
      let weights = cur.weights;
      if (date) {
        weights = cur.weights.filter((w) => w.date !== date);
        if (op.prevWeight) weights = sortWeightsDesc([op.prevWeight, ...weights]);
        weights = mergeWeightsWithPending(weights, pending);
      }
      const next: LocalData = { ...cur, weights, pending };
      return { ...next, goal: deriveGoal(next) ?? next.goal };
    }
    // profile
    if (op.prevUser && cur.user) {
      const user = op.prevUser;
      // 其余资料 pending 重放（若有）
      let merged = user;
      for (const p2 of pending) {
        if (p2.kind === 'profile' && p2.profilePatch) merged = applyProfilePatch(merged, p2.profilePatch);
      }
      const next: LocalData = { ...cur, user: merged, pending };
      return { ...next, goal: deriveGoal(next) ?? next.goal };
    }
    return { ...cur, pending };
  });
}

/** 退出登录/失效：保留本地缓存，清空待同步队列（未同步的乐观修改随下次 sync 被服务端数据覆盖）。 */
export function clearLocalPending(scope: StoreScope): LocalData {
  return updateLocal(scope, (cur) => (cur.pending.length === 0 ? cur : { ...cur, pending: [] }));
}

export function hasPendingMutations(data: LocalData): boolean {
  return data.pending.length > 0;
}

/** 取某日本地食物（未缓存时 known=false）。 */
export function localFoodsOf(data: LocalData, date: string): { foods: Food[]; readOnly: boolean; known: boolean } {
  const day = data.days[date];
  if (!day) return { foods: [], readOnly: false, known: false };
  return { foods: day.foods, readOnly: day.readOnly, known: true };
}

/** 取某日本地 PK 数据（未缓存时 null）。 */
export function localPkOf(data: LocalData, date: string): LocalPkDay | null {
  return data.pk[date] ?? null;
}

/** 本机今天（无服务端 today 时的兜底展示日期；权威 today 以 sync/pk 返回为准）。 */
export function localTodayGuess(data: LocalData): string {
  return data.today ?? localTodayInZone('Asia/Shanghai');
}
