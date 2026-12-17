/**
 * 本地优先同步引擎（v1.0.0）：
 * - `flushPendingOps`：按入队顺序重放「修正食物 / 删除食物 / 更新体重 / 修改资料」的待同步队列；
 *   网络层错误 → 保留队列并停止（下次自动重试）；4xx 永久失败 → 回滚该条乐观修改并上报。
 * - `syncOwn`：先重放队列，再拉 `GET /api/sync`（旧后端 404 → 回退旧接口拼装）；成功合并到本地。
 * - `syncPk`：拉 `GET /api/pk`（旧后端 404 → 回退 `GET /api/room` 去掉 me）。
 * - 失败不抛错：返回结构化结果，由页面决定提示策略（后台静默 / 显式刷新 toast）。
 */
import type { ApiClient } from './api';
import { isApiError, isNetworkError } from './errors';
import type { StoreScope } from './localStore';
import * as local from './localData';
import type {
  Food,
  PkResponse,
  RoomResponseDto,
  SyncResponse,
} from './types';

export interface PendingError {
  opId: string;
  code: string;
}

export interface FlushResult {
  synced: number;
  errors: PendingError[];
  /** 因网络错误/401 提前停止（剩余队列保留，稍后重试）。 */
  stoppedByNetwork: boolean;
  stoppedByAuth: boolean;
}

function isRetryable(err: unknown): boolean {
  if (isNetworkError(err)) return true;
  if (isApiError(err)) return err.status === 0 || err.status >= 500;
  return true;
}

function isAuthError(err: unknown): boolean {
  return isApiError(err) && err.status === 401;
}

function codeOf(err: unknown): string {
  return isApiError(err) ? err.code : 'UNKNOWN';
}

/** 同一账号的同步/重放串行执行（避免页面并发刷新把同一 pending 重复发送）。 */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(scope: StoreScope, fn: () => Promise<T>): Promise<T> {
  const key = `${scope.server}|${scope.userId}`;
  const prev = queues.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  const settled = run.catch(() => undefined);
  queues.set(key, settled);
  void settled.finally(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return run;
}

/** 重放待同步队列（按入队顺序，串行；保证同一食物的多次修改按顺序到达服务端）。 */
async function flushPendingOpsInner(scope: StoreScope, api: ApiClient): Promise<FlushResult> {
  const result: FlushResult = { synced: 0, errors: [], stoppedByNetwork: false, stoppedByAuth: false };
  const snapshot = local.readLocal(scope).pending.slice();
  for (const op of snapshot) {
    // 可能已被页面回滚/清除
    if (!local.readLocal(scope).pending.some((p) => p.opId === op.opId)) continue;
    try {
      if (op.kind === 'food_patch') {
        if (!op.foodId || !op.date || !op.patch) throw new Error('bad pending food_patch');
        const res = await api.patchFood(op.foodId, op.patch);
        local.applyFoodResult(scope, op.date, op.opId, res.food);
      } else if (op.kind === 'food_delete') {
        if (!op.foodId || !op.date) throw new Error('bad pending food_delete');
        try {
          await api.deleteFood(op.foodId);
        } catch (err) {
          // 已被删除（例如另一台设备）→ 视为成功
          if (!(isApiError(err) && err.status === 404)) throw err;
        }
        local.removePendingOp(scope, op.opId);
      } else if (op.kind === 'weight') {
        if (op.weightKg === undefined || !op.date) throw new Error('bad pending weight');
        const res = await api.addWeight(op.weightKg);
        local.applyWeightResult(scope, res, op.opId);
      } else if (op.kind === 'profile') {
        if (!op.profilePatch) throw new Error('bad pending profile');
        const res = await api.patchMe(op.profilePatch);
        local.applyProfileResult(scope, res.user, op.opId);
      }
      result.synced += 1;
    } catch (err) {
      if (isAuthError(err)) {
        result.stoppedByAuth = true;
        break;
      }
      if (isRetryable(err)) {
        result.stoppedByNetwork = true;
        break;
      }
      // 4xx 永久失败：回滚该条乐观修改并继续处理其余队列
      local.revertPending(scope, op.opId);
      result.errors.push({ opId: op.opId, code: codeOf(err) });
    }
  }
  return result;
}

/** 重放待同步队列（对外：与同步串行，避免重复发送）。 */
export function flushPendingOps(scope: StoreScope, api: ApiClient): Promise<FlushResult> {
  return serial(scope, () => flushPendingOpsInner(scope, api));
}

/** 旧后端（无 /sync）：用旧接口拼出同形状结果。 */
async function legacySync(api: ApiClient, date?: string): Promise<SyncResponse> {
  const [me, goal, weights, foods] = await Promise.all([
    api.me(),
    api.weightGoal(),
    api.weights({ limit: 365 }),
    api.foods(date),
  ]);
  return {
    today: foods.today,
    date: foods.date,
    read_only: foods.read_only,
    user: me.user,
    onboarding_required: me.onboarding_required,
    weight_goal: goal,
    weights: weights.weights,
    weights_has_more: weights.has_more,
    foods: foods.foods,
    total_calories: foods.total_calories,
    food_count: foods.food_count,
    has_records: foods.has_records,
  };
}

/** 旧后端（无 /pk）：用 GET /room 去掉 me 得到同形状结果。 */
function legacyPk(res: RoomResponseDto): PkResponse {
  if (!res.paired) {
    return { paired: false, today: res.today, my_code: res.my_code, my_code_updated_at: res.my_code_updated_at };
  }
  return {
    paired: true,
    today: res.today,
    date: res.date,
    read_only: res.read_only,
    my_code: res.my_code,
    my_code_updated_at: res.my_code_updated_at,
    rooms: res.rooms,
  };
}

export interface SyncResult {
  ok: boolean;
  /** 网络/服务不可用（页面保留本地数据，不报错页）。 */
  offline: boolean;
  error?: unknown;
  /** 本次重放中永久失败并被回滚的待同步修改。 */
  pendingErrors: PendingError[];
}

/** 同步「我自己的」数据：先重放待同步队列，再拉 /api/sync 并合并到本地。不抛错。 */
export function syncOwn(scope: StoreScope, api: ApiClient, date?: string, opts: { flush?: boolean } = {}): Promise<SyncResult> {
  return serial(scope, () => syncOwnInner(scope, api, date, opts));
}

async function syncOwnInner(scope: StoreScope, api: ApiClient, date?: string, opts: { flush?: boolean } = {}): Promise<SyncResult> {
  let pendingErrors: PendingError[] = [];
  if (opts.flush !== false && local.readLocal(scope).pending.length > 0) {
    const flush = await flushPendingOpsInner(scope, api);
    pendingErrors = flush.errors;
    if (flush.stoppedByAuth) return { ok: false, offline: false, pendingErrors };
    if (flush.stoppedByNetwork) return { ok: false, offline: true, pendingErrors };
  }
  try {
    let res: SyncResponse;
    try {
      res = await api.sync(date);
    } catch (err) {
      if (isApiError(err) && err.status === 404) res = await legacySync(api, date);
      else throw err;
    }
    local.applySync(scope, res);
    return { ok: true, offline: false, pendingErrors };
  } catch (err) {
    const offline = !isApiError(err) || err.status === 0 || err.status >= 500 || isNetworkError(err);
    return { ok: false, offline, error: err, pendingErrors };
  }
}

/** 同步「对方」数据（PK 页专用）：拉 /api/pk 并合并（未配对手动码也更新）。不抛错。 */
export function syncPk(scope: StoreScope, api: ApiClient, date?: string): Promise<SyncResult> {
  return serial(scope, () => syncPkInner(scope, api, date));
}

async function syncPkInner(scope: StoreScope, api: ApiClient, date?: string): Promise<SyncResult> {
  try {
    let res: PkResponse;
    try {
      res = await api.pk(date);
    } catch (err) {
      if (isApiError(err) && err.status === 404) res = legacyPk(await api.room(date));
      else throw err;
    }
    local.applyPk(scope, res);
    return { ok: true, offline: false, pendingErrors: [] };
  } catch (err) {
    const offline = !isApiError(err) || err.status === 0 || err.status >= 500 || isNetworkError(err);
    return { ok: false, offline, error: err, pendingErrors: [] };
  }
}

/** 历史分页（体重记录页「加载更多」）：用旧接口 /weights?before= 取更早记录并入本地。 */
export function loadOlderWeights(scope: StoreScope, api: ApiClient, before: string, limit = 30): Promise<{ ok: boolean; error?: unknown }> {
  return serial(scope, () => loadOlderWeightsInner(scope, api, before, limit));
}

async function loadOlderWeightsInner(scope: StoreScope, api: ApiClient, before: string, limit = 30): Promise<{ ok: boolean; error?: unknown }> {
  try {
    const res = await api.weights({ limit, before });
    local.mergeOlderWeights(scope, res);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}

/** 便于页面判断：本地已知的某天食物（含 pending 乐观结果已由写操作直接写入本地）。 */
export function hasFoodsCached(scope: StoreScope, date: string): boolean {
  return local.readLocal(scope).days[date] !== undefined;
}

export type { Food };
