import { AiError } from '../ai/types.js';
import type { AppContext } from '../context.js';
import { getRow, isUniqueConstraintError, runSql, withTransaction } from '../db/index.js';
import { toFoodDto } from '../dto.js';
import { AppError, rateLimitedError } from '../errors.js';
import { hashTextFingerprint, PHOTO_FINGERPRINT, randomUuid } from '../lib/crypto.js';
import { formatDateInTimeZone, isValidDateString, nextLocalMidnight, retryAfterSeconds, toIso } from '../lib/time.js';
import { normalizeWhitespace } from '../lib/text.js';
import {
  deleteImageFiles,
  imageRelativePaths,
  newImageId,
  processUploadedImage,
  writeImageFiles,
} from '../media/image.js';
import type { FoodDto, FoodKind, FoodRow, IdempotencyKeyRow, UserRow } from '../types.js';
import { validateFoodPatch, validateFoodText } from '../validation.js';
import {
  computeTotals,
  listFoodRows,
  recomputeDailyTotals,
  refreshPkDayForUser,
} from './room-data.js';

const DAY_MS = 86_400_000;
const MAX_IDEMPOTENCY_ATTEMPTS = 4;

export interface FoodMutationResult {
  food: FoodDto;
  total_calories: number;
  food_count: number;
}

export interface IdempotentFoodResult extends FoodMutationResult {
  /** true = 幂等重放（未调用 AI、未新增记录）。 */
  replayed: boolean;
}

export interface FoodListResult {
  date: string;
  today: string;
  read_only: boolean;
  foods: FoodDto[];
  total_calories: number;
  food_count: number;
  has_records: boolean;
}

/* --------------------------- AI 错误映射与每日限额 --------------------------- */

/** 把 AI 层错误映射为契约错误（API.md §1/§9）。 */
function mapAiError(error: unknown): never {
  if (error instanceof AiError) {
    switch (error.code) {
      case 'FOOD_NOT_RECOGNIZED':
        throw new AppError('FOOD_NOT_RECOGNIZED');
      case 'AI_TIMEOUT':
        throw new AppError('AI_TIMEOUT');
      case 'AI_UNAVAILABLE':
        throw new AppError('AI_UNAVAILABLE');
      case 'AI_INVALID_RESPONSE':
        throw new AppError('AI_INVALID_RESPONSE');
    }
  }
  throw error;
}

async function callAi<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    mapAiError(error);
  }
}

/** 每日 AI 限额超限：429 RATE_LIMITED + Retry-After 到次日 00:00（APP_TIMEZONE）。 */
function dailyLimitError(ctx: AppContext, now: Date): AppError {
  const midnight = nextLocalMidnight(now, ctx.config.appTimezone);
  return rateLimitedError(retryAfterSeconds(midnight, now));
}

/**
 * 占用一次 AI 每日配额（分类型 + 可选总上限）：
 *  - 分类型：`${today}:${kind}:${userId}`，上限 AI_DAILY_PHOTO_LIMIT / AI_DAILY_TEXT_LIMIT（0=不限）；
 *  - 总上限：`${today}:total:${userId}`，上限 AI_DAILY_LIMIT（0/不设=关闭）。
 * 重放不经过这里（不计数）；失败也计数（先占用再调用 AI）。
 */
function enforceAiDailyLimits(ctx: AppContext, kind: FoodKind, userId: string, today: string, now: Date): void {
  const perKindLimit = kind === 'photo' ? ctx.config.aiDailyPhotoLimit : ctx.config.aiDailyTextLimit;
  const entries = [
    { key: `${today}:${kind}:${userId}`, limit: perKindLimit },
    { key: `${today}:total:${userId}`, limit: ctx.config.aiDailyLimit ?? 0 },
  ];
  if (!ctx.aiDaily.tryConsumeAll(entries)) {
    throw dailyLimitError(ctx, now);
  }
}

function markIdempotencySucceeded(
  db: AppContext['db'],
  userId: string,
  clientRequestId: string,
  foodId: string,
  nowIso: string,
  expiresAt: string,
): void {
  runSql(
    db,
    `UPDATE idempotency_keys
        SET state = 'succeeded', food_id = ?, error_code = NULL, http_status = NULL, expires_at = ?, updated_at = ?
      WHERE user_id = ? AND client_request_id = ?`,
    foodId,
    expiresAt,
    nowIso,
    userId,
    clientRequestId,
  );
}

/* --------------------------------- 幂等核心 --------------------------------- */

interface IdempotentFoodRequest {
  userId: string;
  kind: FoodKind;
  fingerprint: string;
  clientRequestId: string;
  /** 真正执行（限流 → 图片/AI → 落库 + 标记 succeeded）；抛 AppError 表示业务失败。 */
  run: () => Promise<FoodRow>;
}

/**
 * 幂等状态机（API.md §4 / 提示词 §8.1）：
 *  - succeeded + 同一语义 → 200 重放原 food（不调用 AI、不新增记录）；
 *  - processing（未过期）→ 409 IDEMPOTENCY_CONFLICT；
 *  - failed + 同一语义 → 允许同 ID 重试（重新占用 processing，再调 AI）；
 *  - deleted 墓碑 → 404 IDEMPOTENCY_GONE；
 *  - 不同 kind / 文字指纹不同 → 409 IDEMPOTENCY_CONFLICT；
 *  - 任何失败（含 AI/校验/限流）→ 标记 failed（不落 food、不留文件），同 ID 之后可重试。
 */
export async function handleIdempotentFood(
  ctx: AppContext,
  request: IdempotentFoodRequest,
): Promise<IdempotentFoodResult> {
  const db = ctx.db;
  const { userId, kind, fingerprint, clientRequestId } = request;
  const now = ctx.now();
  const nowMs = now.getTime();
  const nowIso = toIso(now);
  const ttlMs = ctx.config.idempotencyTtlDays * DAY_MS;
  const expiresAt = toIso(new Date(nowMs + ttlMs));
  const processingStaleMs = ctx.config.idempotencyProcessingStaleMs;

  const readKey = (): IdempotencyKeyRow | undefined =>
    getRow<IdempotencyKeyRow>(
      db,
      'SELECT * FROM idempotency_keys WHERE user_id = ? AND client_request_id = ?',
      userId,
      clientRequestId,
    );

  const replayFood = (food: FoodRow): IdempotentFoodResult => {
    const totals = computeTotals(db, userId, food.date);
    return {
      food: toFoodDto(food),
      total_calories: totals.total_calories,
      food_count: totals.food_count,
      replayed: true,
    };
  };

  const succeededReplay = (key: IdempotencyKeyRow): IdempotentFoodResult => {
    const food = key.food_id
      ? getRow<FoodRow>(db, 'SELECT * FROM food_entries WHERE id = ? AND user_id = ?', key.food_id, userId)
      : undefined;
    if (!food) throw new AppError('IDEMPOTENCY_GONE');
    return replayFood(food);
  };

  /** 尝试接管已有键（failed 或过期 processing）：条件更新，成功返回 true。 */
  const tryTakeover = (key: IdempotencyKeyRow): boolean => {
    const result = runSql(
      db,
      `UPDATE idempotency_keys
          SET state = 'processing', error_code = NULL, http_status = NULL, updated_at = ?
        WHERE user_id = ? AND client_request_id = ? AND updated_at = ? AND state IN ('failed', 'processing')`,
      nowIso,
      userId,
      clientRequestId,
      key.updated_at,
    );
    return result.changes === 1;
  };

  /**
   * 处理已存在的键：返回重放结果 / 抛冲突或墓碑错误 / 返回 'proceed'（本次已拿到处理权；调用方去执行 run）。
   */
  const inspectExisting = (key: IdempotencyKeyRow): 'proceed' | IdempotentFoodResult => {
    if (key.kind !== kind || key.fingerprint !== fingerprint) {
      throw new AppError('IDEMPOTENCY_CONFLICT');
    }
    if (key.state === 'succeeded') return succeededReplay(key);
    if (key.state === 'deleted') throw new AppError('IDEMPOTENCY_GONE');
    if (key.state === 'processing') {
      const updatedMs = Date.parse(key.updated_at);
      const isStale = !Number.isFinite(updatedMs) || nowMs - updatedMs > processingStaleMs;
      if (!isStale) throw new AppError('IDEMPOTENCY_CONFLICT');
      // 过期 processing（进程崩溃遗留）→ 允许接管重试。
    }
    if (tryTakeover(key)) return 'proceed';
    // 抢占失败：并发请求已接管/完成，重新读取后按最新状态判定。
    const latest = readKey();
    if (!latest) throw new AppError('IDEMPOTENCY_CONFLICT');
    if (latest.kind !== kind || latest.fingerprint !== fingerprint) throw new AppError('IDEMPOTENCY_CONFLICT');
    if (latest.state === 'succeeded') return succeededReplay(latest);
    if (latest.state === 'deleted') throw new AppError('IDEMPOTENCY_GONE');
    throw new AppError('IDEMPOTENCY_CONFLICT');
  };

  /** 键缺失/已过期时的兼容回退：按 food_entries 里的 (user, client_request_id) 判断重放或冲突。 */
  const fallbackFromFood = (): IdempotentFoodResult | null => {
    const food = getRow<FoodRow>(
      db,
      'SELECT * FROM food_entries WHERE user_id = ? AND client_request_id = ?',
      userId,
      clientRequestId,
    );
    if (!food) return null;
    if (food.image_id !== null) {
      if (kind === 'photo') return replayFood(food);
      throw new AppError('IDEMPOTENCY_CONFLICT');
    }
    if (kind !== 'text') throw new AppError('IDEMPOTENCY_CONFLICT');
    const fallbackFingerprint = hashTextFingerprint(normalizeWhitespace(food.raw_text ?? ''));
    if (fallbackFingerprint === fingerprint) return replayFood(food);
    throw new AppError('IDEMPOTENCY_CONFLICT');
  };

  /** 执行 run；失败时把 processing 键标记为 failed 后原样抛出。 */
  const executeRun = async (): Promise<IdempotentFoodResult> => {
    try {
      const food = await request.run();
      const totals = computeTotals(db, userId, food.date);
      return {
        food: toFoodDto(food),
        total_calories: totals.total_calories,
        food_count: totals.food_count,
        replayed: false,
      };
    } catch (error) {
      const appError = error instanceof AppError ? error : null;
      const errorCode = appError ? appError.code : 'INTERNAL_ERROR';
      const httpStatus = appError ? appError.status : 500;
      try {
        runSql(
          db,
          `UPDATE idempotency_keys
              SET state = 'failed', error_code = ?, http_status = ?, updated_at = ?
            WHERE user_id = ? AND client_request_id = ? AND state = 'processing'`,
          errorCode,
          httpStatus,
          toIso(ctx.now()),
          userId,
          clientRequestId,
        );
      } catch {
        // 标记失败不应掩盖原始错误。
      }
      throw error;
    }
  };

  for (let attempt = 0; attempt < MAX_IDEMPOTENCY_ATTEMPTS; attempt += 1) {
    const existingKey = readKey();
    if (existingKey) {
      const inspected = inspectExisting(existingKey);
      if (inspected !== 'proceed') return inspected;
      return await executeRun();
    }

    const fallback = fallbackFromFood();
    if (fallback) return fallback;

    // 占位 processing：唯一键竞争失败说明有并发请求抢先创建 → 重新读取判定。
    try {
      runSql(
        db,
        `INSERT INTO idempotency_keys
           (user_id, client_request_id, kind, fingerprint, state, food_id, error_code, http_status, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'processing', NULL, NULL, NULL, ?, ?, ?)`,
        userId,
        clientRequestId,
        kind,
        fingerprint,
        expiresAt,
        nowIso,
        nowIso,
      );
    } catch (error) {
      if (isUniqueConstraintError(error)) continue;
      throw error;
    }
    return await executeRun();
  }
  throw new AppError('IDEMPOTENCY_CONFLICT');
}

/* ------------------------------- 文字识别落库 ------------------------------- */

interface TextRunParams {
  text: string;
  clientRequestId: string;
  scenario?: string;
  requestId: string;
}

async function runTextFood(ctx: AppContext, userId: string, params: TextRunParams): Promise<FoodRow> {
  const startNow = ctx.now();
  const startMs = startNow.getTime();
  const hourly = ctx.limiters.text.consume(userId, startMs);
  if (!hourly.allowed) throw rateLimitedError(hourly.retryAfterSeconds);
  const startToday = formatDateInTimeZone(startNow, ctx.config.appTimezone);
  enforceAiDailyLimits(ctx, 'text', userId, startToday, startNow);

  const result = await callAi(() =>
    ctx.ai.estimateText({
      text: params.text,
      scenario: params.scenario ?? null,
      requestId: params.requestId,
      userId,
    }),
  );

  // 落库时间取 AI 完成之后（date = 创建时服务端今天）。
  const endNow = ctx.now();
  const endMs = endNow.getTime();
  const nowIso = toIso(endNow);
  const today = formatDateInTimeZone(endNow, ctx.config.appTimezone);
  const expiresAt = toIso(new Date(endMs + ctx.config.idempotencyTtlDays * DAY_MS));
  const foodId = randomUuid();

  return withTransaction(ctx.db, () => {
    runSql(
      ctx.db,
      `INSERT INTO food_entries
         (id, user_id, date, food_name, calories_kcal, result_type, basis, raw_text, image_id, edited_by_user, client_request_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)`,
      foodId,
      userId,
      today,
      result.food_name,
      result.calories_kcal,
      result.result_type,
      result.basis,
      params.text,
      params.clientRequestId,
      nowIso,
      nowIso,
    );
    recomputeDailyTotals(ctx.db, userId, today, nowIso);
    refreshPkDayForUser(ctx.db, userId, today, nowIso);
    markIdempotencySucceeded(ctx.db, userId, params.clientRequestId, foodId, nowIso, expiresAt);
    const row = getRow<FoodRow>(ctx.db, 'SELECT * FROM food_entries WHERE id = ?', foodId);
    if (!row) throw new AppError('INTERNAL_ERROR');
    return row;
  });
}

/* ------------------------------- 照片识别落库 ------------------------------- */

interface PhotoRunParams {
  imageBuffer: Buffer;
  originalName: string;
  clientRequestId: string;
  scenario?: string;
  requestId: string;
}

async function runPhotoFood(ctx: AppContext, userId: string, params: PhotoRunParams): Promise<FoodRow> {
  const startNow = ctx.now();
  const startMs = startNow.getTime();

  // 1) 频率限制（每用户每小时照片识别次数）。
  const hourly = ctx.limiters.photo.consume(userId, startMs);
  if (!hourly.allowed) throw rateLimitedError(hourly.retryAfterSeconds);

  // 2) 单用户图片数量上限（MAX_USER_IMAGES；0=不限）。
  if (ctx.config.maxUserImages > 0) {
    const countRow = getRow<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM images WHERE user_id = ?', userId);
    if ((countRow?.n ?? 0) >= ctx.config.maxUserImages) {
      throw rateLimitedError(3600);
    }
  }

  // 3) 图片校验与处理（失败 → IMAGE_INVALID / IMAGE_TOO_LARGE，不落任何文件）。
  const processed = await processUploadedImage(params.imageBuffer, { maxPixels: ctx.config.maxImagePixels });

  // 4) 每日 AI 配额（重放不经过这里；失败也计数）。
  const startToday = formatDateInTimeZone(startNow, ctx.config.appTimezone);
  enforceAiDailyLimits(ctx, 'photo', userId, startToday, startNow);

  // 5) 调 AI（仅 work 图；失败 → 映射为契约错误）。
  const result = await callAi(() =>
    ctx.ai.estimatePhoto({
      image: processed.work.buffer,
      mime: 'image/jpeg',
      filename: params.originalName,
      scenario: params.scenario ?? null,
      requestId: params.requestId,
      userId,
    }),
  );

  // 6) 写图片文件（在 DB 事务之前；事务失败由 catch 清理）。
  const endNow = ctx.now();
  const endMs = endNow.getTime();
  const nowIso = toIso(endNow);
  const today = formatDateInTimeZone(endNow, ctx.config.appTimezone);
  const expiresAt = toIso(new Date(endMs + ctx.config.idempotencyTtlDays * DAY_MS));
  const imageId = newImageId();
  const paths = imageRelativePaths(imageId);
  await writeImageFiles(ctx.config.uploadDir, imageId, processed);

  const foodId = randomUuid();
  const uploadDir = ctx.config.uploadDir;
  try {
    return withTransaction(ctx.db, () => {
      runSql(
        ctx.db,
        `INSERT INTO images
           (id, user_id, display_path, thumb_path, display_width, display_height, thumb_width, thumb_height, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        imageId,
        userId,
        paths.display,
        paths.thumb,
        processed.display.width,
        processed.display.height,
        processed.thumb.width,
        processed.thumb.height,
        nowIso,
      );
      runSql(
        ctx.db,
        `INSERT INTO food_entries
           (id, user_id, date, food_name, calories_kcal, result_type, basis, raw_text, image_id, edited_by_user, client_request_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?)`,
        foodId,
        userId,
        today,
        result.food_name,
        result.calories_kcal,
        result.result_type,
        result.basis,
        imageId,
        params.clientRequestId,
        nowIso,
        nowIso,
      );
      recomputeDailyTotals(ctx.db, userId, today, nowIso);
      refreshPkDayForUser(ctx.db, userId, today, nowIso);
      markIdempotencySucceeded(ctx.db, userId, params.clientRequestId, foodId, nowIso, expiresAt);
      const row = getRow<FoodRow>(ctx.db, 'SELECT * FROM food_entries WHERE id = ?', foodId);
      if (!row) throw new AppError('INTERNAL_ERROR');
      return row;
    });
  } catch (error) {
    // 事务失败/回滚：删除已写入的两份图片，避免孤儿文件。
    await deleteImageFiles(uploadDir, imageId).catch(() => undefined);
    throw error;
  }
}

/* ------------------------------- 对外业务入口 ------------------------------- */

/** POST /api/foods/text：校验请求体（400）→ 幂等处理 → 调 AI → 落库。 */
export async function createTextFood(
  ctx: AppContext,
  userId: string,
  rawInput: unknown,
  meta: { scenario?: string; requestId: string },
): Promise<IdempotentFoodResult> {
  // 文本校验在幂等判定之前：非法文本/缺 client_request_id → 400（不写任何状态）。
  const validated = validateFoodText(rawInput);
  const fingerprint = hashTextFingerprint(validated.text);
  return handleIdempotentFood(ctx, {
    userId,
    kind: 'text',
    fingerprint,
    clientRequestId: validated.client_request_id,
    run: () =>
      runTextFood(ctx, userId, {
        text: validated.text,
        clientRequestId: validated.client_request_id,
        scenario: meta.scenario,
        requestId: meta.requestId,
      }),
  });
}

/**
 * POST /api/foods/photo：client_request_id 已由路由从 multipart 校验；照片校验在 run 内
 * （重放时忽略新图，故先走幂等判定再校验图片）。
 */
export async function createPhotoFood(
  ctx: AppContext,
  userId: string,
  params: { imageBuffer: Buffer; originalName: string; clientRequestId: string; scenario?: string; requestId: string },
): Promise<IdempotentFoodResult> {
  return handleIdempotentFood(ctx, {
    userId,
    kind: 'photo',
    fingerprint: PHOTO_FINGERPRINT,
    clientRequestId: params.clientRequestId,
    run: () =>
      runPhotoFood(ctx, userId, {
        imageBuffer: params.imageBuffer,
        originalName: params.originalName,
        clientRequestId: params.clientRequestId,
        scenario: params.scenario,
        requestId: params.requestId,
      }),
  });
}

/** GET /api/foods?date=：某日列表（默认今天）；未来日期 FUTURE_DATE；过去日期只读可读。 */
export function listFoods(ctx: AppContext, userId: string, dateRaw: unknown): FoodListResult {
  const today = ctx.today();
  let date = today;
  if (dateRaw !== undefined) {
    if (typeof dateRaw !== 'string' || !isValidDateString(dateRaw)) throw new AppError('VALIDATION_ERROR');
    date = dateRaw;
  }
  if (date > today) throw new AppError('FUTURE_DATE');

  const rows = listFoodRows(ctx.db, userId, date);
  let total = 0;
  for (const row of rows) total += row.calories_kcal;
  return {
    date,
    today,
    read_only: date < today,
    foods: rows.map(toFoodDto),
    total_calories: total,
    food_count: rows.length,
    has_records: rows.length > 0,
  };
}

/**
 * PATCH /api/foods/:id：仅本人、仅今天；改食物名/卡路里之一或都改；置 edited_by_user=1。
 * 保存后不重跑 AI，不重复改（再次 PATCH 只是再次覆盖字段）。返回 food + 当日合计。
 */
export function patchFood(
  ctx: AppContext,
  userId: string,
  foodId: string,
  rawInput: unknown,
): FoodMutationResult {
  const patch = validateFoodPatch(rawInput);
  const now = ctx.now();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);

  const existing = getRow<FoodRow>(ctx.db, 'SELECT * FROM food_entries WHERE id = ? AND user_id = ?', foodId, userId);
  if (!existing) throw new AppError('NOT_FOUND');
  if (existing.date < today) throw new AppError('PAST_READ_ONLY');

  const nextName = patch.food_name ?? existing.food_name;
  const nextCalories = patch.calories_kcal ?? existing.calories_kcal;

  const updated = withTransaction(ctx.db, () => {
    // 事务内重读，避免与删除竞态。
    const current = getRow<FoodRow>(ctx.db, 'SELECT * FROM food_entries WHERE id = ? AND user_id = ?', foodId, userId);
    if (!current) throw new AppError('NOT_FOUND');
    if (current.date < today) throw new AppError('PAST_READ_ONLY');
    runSql(
      ctx.db,
      `UPDATE food_entries
          SET food_name = ?, calories_kcal = ?, edited_by_user = 1, updated_at = ?
        WHERE id = ? AND user_id = ?`,
      nextName,
      nextCalories,
      nowIso,
      foodId,
      userId,
    );
    recomputeDailyTotals(ctx.db, userId, current.date, nowIso);
    refreshPkDayForUser(ctx.db, userId, current.date, nowIso);
    const row = getRow<FoodRow>(ctx.db, 'SELECT * FROM food_entries WHERE id = ?', foodId);
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  });

  const totals = computeTotals(ctx.db, userId, updated.date);
  return {
    food: toFoodDto(updated),
    total_calories: totals.total_calories,
    food_count: totals.food_count,
  };
}

export interface DeleteFoodResult {
  deleted: true;
  total_calories: number;
  food_count: number;
}

/**
 * DELETE /api/foods/:id：仅本人、仅今天；同事务删除 food + image 行 + 重算 daily/pk + 幂等键置 deleted 墓碑；
 * 提交后尽力删除图片文件（失败由孤儿清理兜底）。删除后同 client_request_id 重放 → 404 IDEMPOTENCY_GONE。
 */
export async function deleteFood(ctx: AppContext, userId: string, foodId: string): Promise<DeleteFoodResult> {
  const now = ctx.now();
  const nowMs = now.getTime();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);
  const tombstoneExpiresAt = toIso(new Date(nowMs + ctx.config.idempotencyTombstoneDays * DAY_MS));

  let imageIdToDelete: string | null = null;

  withTransaction(ctx.db, () => {
    const food = getRow<FoodRow>(ctx.db, 'SELECT * FROM food_entries WHERE id = ? AND user_id = ?', foodId, userId);
    if (!food) throw new AppError('NOT_FOUND');
    if (food.date < today) throw new AppError('PAST_READ_ONLY');

    runSql(ctx.db, 'DELETE FROM food_entries WHERE id = ? AND user_id = ?', foodId, userId);
    if (food.image_id) {
      imageIdToDelete = food.image_id;
      runSql(ctx.db, 'DELETE FROM images WHERE id = ? AND user_id = ?', food.image_id, userId);
    }
    recomputeDailyTotals(ctx.db, userId, food.date, nowIso);
    refreshPkDayForUser(ctx.db, userId, food.date, nowIso);

    // 墓碑：同事务把对应幂等键置 deleted（保留 IDEMPOTENCY_TOMBSTONE_DAYS）。
    const tombstoneKind: FoodKind = food.image_id !== null ? 'photo' : 'text';
    const tombstoneFingerprint =
      tombstoneKind === 'photo' ? PHOTO_FINGERPRINT : hashTextFingerprint(normalizeWhitespace(food.raw_text ?? ''));
    const updated = runSql(
      ctx.db,
      `UPDATE idempotency_keys
          SET state = 'deleted', error_code = NULL, http_status = NULL, expires_at = ?, updated_at = ?
        WHERE user_id = ? AND client_request_id = ?`,
      tombstoneExpiresAt,
      nowIso,
      userId,
      food.client_request_id,
    );
    if (updated.changes === 0) {
      // 幂等键此前已过期被清理：补一条墓碑，保证删除后同 ID 重放不会重新创建。
      runSql(
        ctx.db,
        `INSERT OR IGNORE INTO idempotency_keys
           (user_id, client_request_id, kind, fingerprint, state, food_id, error_code, http_status, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'deleted', ?, NULL, NULL, ?, ?, ?)`,
        userId,
        food.client_request_id,
        tombstoneKind,
        tombstoneFingerprint,
        foodId,
        tombstoneExpiresAt,
        nowIso,
        nowIso,
      );
    }
  });

  if (imageIdToDelete) {
    await deleteImageFiles(ctx.config.uploadDir, imageIdToDelete).catch(() => undefined);
  }

  const totals = computeTotals(ctx.db, userId, today);
  return { deleted: true, total_calories: totals.total_calories, food_count: totals.food_count };
}

/** 供测试/路由复用：某用户今日合计。 */
export function todayTotals(ctx: AppContext, userId: string): { total_calories: number; food_count: number } {
  return computeTotals(ctx.db, userId, ctx.today());
}

export type { UserRow };
