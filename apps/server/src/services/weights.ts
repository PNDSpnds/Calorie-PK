import type { AppContext } from '../context.js';
import { allRows, getRow, runSql, withTransaction } from '../db/index.js';
import { toWeightEntry } from '../dto.js';
import { AppError } from '../errors.js';
import { buildWeightGoal } from '../lib/calc.js';
import { randomUuid } from '../lib/crypto.js';
import { formatDateInTimeZone, isValidDateString, toIso } from '../lib/time.js';
import type { UserRow, WeightEntryDto, WeightGoalDto, WeightRow } from '../types.js';
import { parseBeforeQuery, parseLimitQuery, validateWeightPost } from '../validation.js';

/** 最新体重记录（date DESC 第一条）；没有则 undefined。 */
function latestWeightRow(db: AppContext['db'], userId: string): WeightRow | undefined {
  return getRow<WeightRow>(db, 'SELECT * FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT 1', userId);
}

/**
 * 组装 weight-goal（§8.4）：
 *  - initial_weight_kg = 首次建档快照；
 *  - current = 最新体重记录，无记录回退初始；
 *  - current_date = 最新记录日期，无记录回退 today；
 *  - 目标/状态/进度由身高实时计算（改身高只改 users.height_cm，初始快照不变）。
 */
export function weightGoalForUser(
  ctx: AppContext,
  user: UserRow,
  today: string,
  now: Date = ctx.now(),
): WeightGoalDto {
  void now;
  if (user.height_cm === null || user.initial_weight_kg === null) {
    // 路由守卫已保证 onboarded；这里兜底避免非空断言。
    throw new AppError('ONBOARDING_REQUIRED');
  }
  const latest = latestWeightRow(ctx.db, user.id);
  const currentWeightKg = latest ? latest.weight_kg : user.initial_weight_kg;
  const currentDate = latest ? latest.date : today;
  return buildWeightGoal({
    heightCm: user.height_cm,
    initialWeightKg: user.initial_weight_kg,
    currentWeightKg,
    currentDate,
  });
}

/** GET /api/weight-goal → 直接返回 12 字段 WeightGoal（不包 wrapper）。 */
export function getWeightGoal(ctx: AppContext, user: UserRow): WeightGoalDto {
  const today = formatDateInTimeZone(ctx.now(), ctx.config.appTimezone);
  return weightGoalForUser(ctx, user, today);
}

/** GET /api/weights?limit=&before= → { today, weights, has_more }（date DESC）。 */
export function listWeights(
  ctx: AppContext,
  userId: string,
  limitRaw: unknown,
  beforeRaw: unknown,
): { today: string; weights: WeightEntryDto[]; has_more: boolean } {
  const limit = parseLimitQuery(limitRaw, 100, 1, 365);
  const before = parseBeforeQuery(beforeRaw, isValidDateString);
  const today = formatDateInTimeZone(ctx.now(), ctx.config.appTimezone);

  let rows: WeightRow[];
  if (before !== undefined) {
    rows = allRows<WeightRow>(
      ctx.db,
      'SELECT * FROM weights WHERE user_id = ? AND date < ? ORDER BY date DESC LIMIT ?',
      userId,
      before,
      limit + 1,
    );
  } else {
    rows = allRows<WeightRow>(
      ctx.db,
      'SELECT * FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT ?',
      userId,
      limit + 1,
    );
  }
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  return { today, weights: page.map(toWeightEntry), has_more: hasMore };
}

export interface UpsertWeightResult {
  weight: WeightEntryDto;
  weight_goal: WeightGoalDto;
  created: boolean;
}

/**
 * POST /api/weights：只写服务端今天（不接受 date）；同日首次 201 创建、再次 200 更新。
 */
export function upsertWeight(ctx: AppContext, user: UserRow, rawInput: unknown): UpsertWeightResult {
  const { weight_kg } = validateWeightPost(rawInput);
  void user;
  const now = ctx.now();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);

  let created = false;
  let row: WeightRow | undefined;
  withTransaction(ctx.db, () => {
    const existing = getRow<WeightRow>(
      ctx.db,
      'SELECT * FROM weights WHERE user_id = ? AND date = ?',
      user.id,
      today,
    );
    if (existing) {
      runSql(
        ctx.db,
        'UPDATE weights SET weight_kg = ?, updated_at = ? WHERE id = ?',
        weight_kg,
        nowIso,
        existing.id,
      );
      row = { ...existing, weight_kg, updated_at: nowIso };
      created = false;
    } else {
      const id = randomUuid();
      runSql(
        ctx.db,
        'INSERT INTO weights (id, user_id, date, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        user.id,
        today,
        weight_kg,
        nowIso,
        nowIso,
      );
      row = { id, user_id: user.id, date: today, weight_kg, created_at: nowIso, updated_at: nowIso };
      created = true;
    }
  });
  if (!row) throw new AppError('INTERNAL_ERROR');
  return {
    weight: toWeightEntry(row),
    weight_goal: weightGoalForUser(ctx, user, today, now),
    created,
  };
}
