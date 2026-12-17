import type { AppContext } from '../context.js';
import { getRow, isUniqueConstraintError, runSql, withTransaction, type Db } from '../db/index.js';
import { buildRoomUser } from '../dto.js';
import { AppError, rateLimitedError } from '../errors.js';
import {
  generatePairingCode,
  isValidPairingCodeFormat,
  normalizePairingCode,
  randomUuid,
  type AvatarKey,
} from '../lib/crypto.js';
import { formatDateInTimeZone, isValidDateString, toIso } from '../lib/time.js';
import type {
  PairedRoomResponseDto,
  PairingCodeRow,
  PkResponseDto,
  PkDayRow,
  RoomBuddyDto,
  RoomResponseDto,
  RoomRow,
  UnbindRoomResponseDto,
  UnpairedRoomDto,
  UserRow,
} from '../types.js';
import { assertUuid, validatePairingCodeBody } from '../validation.js';
import {
  findActiveRoomBetween,
  findActiveRoomForUser,
  listActiveRooms,
  listFoodRows,
  recomputeDailyTotals,
  writePkDay,
} from './room-data.js';

const MINUTE_MS = 60_000;
const MAX_CODE_GENERATION_ATTEMPTS = 64;

/* ------------------------------ 连接码生命周期 ------------------------------ */

function codeExists(db: Db, code: string): boolean {
  const active = getRow<{ code: string }>(db, 'SELECT code FROM pairing_codes WHERE code = ?', code);
  if (active) return true;
  const retired = getRow<{ code: string }>(db, 'SELECT code FROM retired_codes WHERE code = ?', code);
  return Boolean(retired);
}

/** CSPRNG 生成全局唯一（活跃 + 退役均不重复）的 6 位连接码。 */
export function generateUniqueCode(db: Db): string {
  for (let i = 0; i < MAX_CODE_GENERATION_ATTEMPTS; i += 1) {
    const code = generatePairingCode();
    if (!codeExists(db, code)) return code;
  }
  throw new AppError('INTERNAL_ERROR');
}

/** 退役并删除某用户当前连接码（旧码永不复用；保留归属用户用于错误码映射）。 */
function retireUserCode(db: Db, userId: string, nowIso: string): void {
  const row = getRow<PairingCodeRow>(db, 'SELECT * FROM pairing_codes WHERE user_id = ?', userId);
  if (!row) return;
  runSql(
    db,
    'INSERT OR IGNORE INTO retired_codes (code, user_id, retired_at) VALUES (?, ?, ?)',
    row.code,
    userId,
    nowIso,
  );
  runSql(db, 'DELETE FROM pairing_codes WHERE user_id = ?', userId);
}

function createFreshCode(db: Db, userId: string, nowIso: string): PairingCodeRow {
  const code = generateUniqueCode(db);
  runSql(
    db,
    `INSERT INTO pairing_codes (user_id, code, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET code = excluded.code, updated_at = excluded.updated_at`,
    userId,
    code,
    nowIso,
  );
  return { user_id: userId, code, updated_at: nowIso };
}

/**
 * 懒生成/读取用户当前连接码；同一码在本人刷新前保持不变（可被多人复用、不消费）。
 * PAIR_CODE_TTL_MINUTES > 0 时过期自动换新（默认 0 = 不过期）。
 */
export function ensureUserCode(db: Db, userId: string, now: Date, ttlMinutes: number): PairingCodeRow {
  const nowIso = toIso(now);
  const existing = getRow<PairingCodeRow>(db, 'SELECT * FROM pairing_codes WHERE user_id = ?', userId);
  if (existing) {
    if (ttlMinutes > 0) {
      const updatedMs = Date.parse(existing.updated_at);
      const expired = !Number.isFinite(updatedMs) || now.getTime() - updatedMs > ttlMinutes * MINUTE_MS;
      if (expired) {
        retireUserCode(db, userId, nowIso);
        return createFreshCode(db, userId, nowIso);
      }
    }
    return existing;
  }
  return createFreshCode(db, userId, nowIso);
}

/* --------------------------------- 目标解析 --------------------------------- */

type PairTarget =
  | { kind: 'user'; userId: string; nickname: string; avatarKey: AvatarKey }
  | { kind: 'self' }
  | { kind: 'invalid' };

/**
 * 解析连接码指向的用户（不修改任何状态）：
 *  - 活跃码：命中 → 本人 CODE_SELF；过期（TTL）→ CODE_INVALID；否则指向该用户（码可被多人复用）；
 *  - 退役码（仅本人刷新时旧码失效）：归属者本人 → CODE_SELF；他人 → CODE_INVALID；
 *  - 其他 → CODE_INVALID。
 */
export function resolvePairTarget(
  db: Db,
  callerId: string,
  code: string,
  nowMs: number,
  ttlMinutes: number,
): PairTarget {
  const active = getRow<{ user_id: string; updated_at: string; nickname: string; avatar_key: AvatarKey }>(
    db,
    `SELECT pc.user_id, pc.updated_at, u.nickname, u.avatar_key
       FROM pairing_codes pc JOIN users u ON u.id = pc.user_id
      WHERE pc.code = ?`,
    code,
  );
  if (active) {
    if (active.user_id === callerId) return { kind: 'self' };
    if (ttlMinutes > 0) {
      const updatedMs = Date.parse(active.updated_at);
      const expired = !Number.isFinite(updatedMs) || nowMs - updatedMs > ttlMinutes * MINUTE_MS;
      if (expired) return { kind: 'invalid' };
    }
    return { kind: 'user', userId: active.user_id, nickname: active.nickname, avatarKey: active.avatar_key };
  }

  const retired = getRow<{ user_id: string; nickname: string; avatar_key: AvatarKey }>(
    db,
    `SELECT rc.user_id, u.nickname, u.avatar_key
       FROM retired_codes rc JOIN users u ON u.id = rc.user_id
      WHERE rc.code = ?`,
    code,
  );
  if (retired) {
    if (retired.user_id === callerId) return { kind: 'self' };
    return { kind: 'invalid' };
  }
  return { kind: 'invalid' };
}

/* --------------------------------- 业务入口 --------------------------------- */

type PairPreviewResult = { partner: { nickname: string; avatar_key: AvatarKey } };

/**
 * POST /api/pairing/preview：校验连接码并返回对方展示信息（不消耗连接码、不建立关系）。
 * 调用方或目标已有的其他饭搭子不影响预览；只有双方之间已存在活跃房间才报 ALREADY_PAIRED。
 */
export function previewPartner(ctx: AppContext, userId: string, rawInput: unknown): PairPreviewResult {
  const now = ctx.now();
  const limited = ctx.limiters.pairPreview.consume(userId, now.getTime());
  if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);

  const { code: rawCode } = validatePairingCodeBody(rawInput);
  const code = normalizePairingCode(rawCode);
  if (!isValidPairingCodeFormat(code)) throw new AppError('CODE_INVALID');

  const target = resolvePairTarget(ctx.db, userId, code, now.getTime(), ctx.config.pairCodeTtlMinutes);
  if (target.kind === 'self') throw new AppError('CODE_SELF');
  if (target.kind === 'invalid') throw new AppError('CODE_INVALID');
  if (findActiveRoomBetween(ctx.db, userId, target.userId)) throw new AppError('ALREADY_PAIRED');

  return { partner: { nickname: target.nickname, avatar_key: target.avatarKey } };
}

/**
 * POST /api/pairing/confirm：单事务建立新房间（调用方=user_a，目标=user_b）。
 * 连接码不退役、不消费：双方当前码保持有效，可继续添加其他饭搭子；调用方无码则懒生成。
 * 同一对用户同时最多一个活跃房间：已有 → 409 ALREADY_PAIRED（并发由 DB 部分唯一索引兜底）。
 * 成功 201 返回调用方当天完整 PairedRoom（含全部活跃房间）。
 */
export function confirmPairing(ctx: AppContext, userId: string, rawInput: unknown): PairedRoomResponseDto {
  const now = ctx.now();
  const nowMs = now.getTime();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);

  const limited = ctx.limiters.pairConfirm.consume(userId, nowMs);
  if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);

  const { code: rawCode } = validatePairingCodeBody(rawInput);
  const code = normalizePairingCode(rawCode);

  let targetUserId: string | null = null;
  try {
    withTransaction(ctx.db, () => {
      if (!isValidPairingCodeFormat(code)) throw new AppError('CODE_INVALID');

      const target = resolvePairTarget(ctx.db, userId, code, nowMs, ctx.config.pairCodeTtlMinutes);
      if (target.kind === 'self') throw new AppError('CODE_SELF');
      if (target.kind === 'invalid') throw new AppError('CODE_INVALID');
      if (findActiveRoomBetween(ctx.db, userId, target.userId)) throw new AppError('ALREADY_PAIRED');
      // 先记录目标：若随后 INSERT 触发部分唯一索引冲突（并发兜底），catch 里用于复核映射到 ALREADY_PAIRED。
      targetUserId = target.userId;

      const roomId = randomUuid();
      runSql(
        ctx.db,
        `INSERT INTO rooms (id, user_a_id, user_b_id, paired_date, paired_at, unbound_at, unbound_by, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
        roomId,
        userId,
        target.userId,
        today,
        nowIso,
        nowIso,
      );
      runSql(
        ctx.db,
        'INSERT INTO room_members (room_id, user_id, role, active) VALUES (?, ?, ?, 1)',
        roomId,
        userId,
        'a',
      );
      runSql(
        ctx.db,
        'INSERT INTO room_members (room_id, user_id, role, active) VALUES (?, ?, ?, 1)',
        roomId,
        target.userId,
        'b',
      );

      // 不退役、不消费任何连接码：双方码保持有效，供继续添加其他饭搭子；调用方无码则懒生成。
      ensureUserCode(ctx.db, userId, now, ctx.config.pairCodeTtlMinutes);

      // 绑定成功时按双方今日已有食物初始化 pk_days（配对前记录也计入今日 PK）。
      const room = getRow<RoomRow>(ctx.db, 'SELECT * FROM rooms WHERE id = ?', roomId);
      if (!room) throw new AppError('INTERNAL_ERROR');
      writePkDay(ctx.db, room, today, nowIso);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isUniqueConstraintError(error)) {
      // 并发/重复配对由部分唯一索引兜底：复核后映射到 ALREADY_PAIRED。
      if (targetUserId && findActiveRoomBetween(ctx.db, userId, targetUserId)) {
        throw new AppError('ALREADY_PAIRED');
      }
      throw error;
    }
    throw error;
  }

  return getRoomView(ctx, userId, today) as PairedRoomResponseDto;
}

/**
 * POST /api/pairing/code/refresh：任何已引导用户（无论是否有饭搭子）随时换新码。
 * 把当前活跃码退役并生成新码；旧码立即失效（本人 → CODE_SELF，他人 → CODE_INVALID）；不影响已存在房间。
 */
export function refreshPairingCode(
  ctx: AppContext,
  userId: string,
): { my_code: string; my_code_updated_at: string } {
  const now = ctx.now();
  const nowMs = now.getTime();
  const nowIso = toIso(now);

  const limited = ctx.limiters.pairRefresh.consume(userId, nowMs);
  if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);

  const row = withTransaction(ctx.db, () => {
    retireUserCode(ctx.db, userId, nowIso);
    return createFreshCode(ctx.db, userId, nowIso);
  });
  return { my_code: row.code, my_code_updated_at: row.updated_at };
}

/**
 * DELETE /api/pairing/:roomId：只解绑指定饭搭子（房间），不影响其他房间与连接码。
 * roomId 非 UUID → 400 VALIDATION_ERROR；不是调用方参与的活跃房间 → 409 NOT_PAIRED（不区分不存在/非成员/已解绑）。
 * 旧房间数据保留在 DB 但不再授权；返回解绑后调用方仍活跃的房间数。
 */
export function unbindPairing(ctx: AppContext, userId: string, roomIdRaw: unknown): UnbindRoomResponseDto {
  const now = ctx.now();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);
  const roomId = assertUuid(typeof roomIdRaw === 'string' ? roomIdRaw : '');

  return withTransaction(ctx.db, () => {
    const room = findActiveRoomForUser(ctx.db, userId, roomId);
    if (!room) throw new AppError('NOT_PAIRED');
    runSql(ctx.db, 'UPDATE rooms SET unbound_at = ?, unbound_by = ? WHERE id = ?', nowIso, userId, room.id);
    runSql(ctx.db, 'UPDATE room_members SET active = 0 WHERE room_id = ?', room.id);
    // 连接码不受影响：双方码保持有效，可继续添加/维持其他饭搭子。
    return { room_id: room.id, today, remaining_rooms: listActiveRooms(ctx.db, userId).length };
  });
}

/**
 * GET /api/room?date=：
 *  - 无任何活跃房间：懒生成/返回连接码（忽略 date，不校验日期参数）；
 *  - 有活跃房间：date 缺省今天；仅返回 paired_date <= date 的活跃房间（按 paired_at ASC, id ASC）；
 *    今天按 food_entries 重算双方 daily_totals 并 upsert 各房间 pk_days；历史优先读 pk_days（缺失补建、已有保持稳定）；
 *    没有任何活跃房间覆盖该日期 → 409 BEFORE_PAIRING；未来日期 → 400 FUTURE_DATE。
 */
export function getRoomView(ctx: AppContext, userId: string, dateRaw: unknown): RoomResponseDto {
  const now = ctx.now();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);
  const db = ctx.db;

  const activeRooms = listActiveRooms(db, userId);
  if (activeRooms.length === 0) {
    const codeRow = ensureUserCode(db, userId, now, ctx.config.pairCodeTtlMinutes);
    const unpaired: UnpairedRoomDto = {
      paired: false,
      today,
      my_code: codeRow.code,
      my_code_updated_at: codeRow.updated_at,
    };
    return unpaired;
  }

  let date = today;
  if (dateRaw !== undefined) {
    if (typeof dateRaw !== 'string' || !isValidDateString(dateRaw)) throw new AppError('VALIDATION_ERROR');
    date = dateRaw;
  }
  if (date > today) throw new AppError('FUTURE_DATE');

  // 只保留配对日 <= date 的房间；每个饭搭子各有独立配对日期与历史。
  const rooms = activeRooms.filter((room) => room.paired_date <= date);
  if (rooms.length === 0) throw new AppError('BEFORE_PAIRING');

  const meRow = getRow<UserRow>(db, 'SELECT * FROM users WHERE id = ?', userId);
  if (!meRow) throw new AppError('UNAUTHORIZED');

  const isToday = date === today;
  const meFoods = listFoodRows(db, userId, date);
  const roomDtos: RoomBuddyDto[] = rooms.map((room) => {
    const partnerId = room.user_a_id === userId ? room.user_b_id : room.user_a_id;
    const otherRow = getRow<UserRow>(db, 'SELECT * FROM users WHERE id = ?', partnerId);
    if (!otherRow) throw new AppError('INTERNAL_ERROR');

    let pk: PkDayRow;
    if (isToday) {
      // 今天：以 food_entries 为准重算双方 daily_totals 与各房间 pk_days（实时性）。
      recomputeDailyTotals(db, room.user_a_id, date, nowIso);
      recomputeDailyTotals(db, room.user_b_id, date, nowIso);
      pk = writePkDay(db, room, date, nowIso);
    } else {
      const existingPk = getRow<PkDayRow>(
        db,
        'SELECT * FROM pk_days WHERE room_id = ? AND date = ?',
        room.id,
        date,
      );
      // 历史：已有 pk_days 保持稳定（不改写、不更新 updated_at）；缺失时按当天数据补建。
      pk = existingPk ?? writePkDay(db, room, date, nowIso);
    }

    return {
      id: room.id,
      paired_date: room.paired_date,
      paired_at: room.paired_at,
      updated_at: pk.updated_at,
      other: buildRoomUser(otherRow, listFoodRows(db, partnerId, date)),
    };
  });

  const codeRow = ensureUserCode(db, userId, now, ctx.config.pairCodeTtlMinutes);
  const paired: PairedRoomResponseDto = {
    paired: true,
    today,
    date,
    read_only: date < today,
    my_code: codeRow.code,
    my_code_updated_at: codeRow.updated_at,
    me: buildRoomUser(meRow, meFoods),
    rooms: roomDtos,
  };
  return paired;
}

/**
 * GET /api/pk?date=：
 *  - 与 getRoomView 完全同源（可见性/排序/历史日期/read_only/未来日期/BEFORE_PAIRING/未配对形状一致），
 *    仅做「去掉 me」的投影：只返回配对元信息 + 对方数据，绝不泄露调用方自己的任何数据；
 *  - 未配对（无任何活跃房间）沿用 getRoomView 的 `{ paired:false, today, my_code, my_code_updated_at }`；
 *  - 已配对：rooms 显式重建（id/paired_date/paired_at/updated_at/other），other 显式重建
 *    （nickname/avatar_key/total_calories/food_count/has_records/foods），不携带 me；
 *  - other.foods[].image_id 沿用现有规则（前端只取 thumb；display 授权只限本人）。
 */
export function getPkView(ctx: AppContext, userId: string, dateRaw: unknown): PkResponseDto {
  const view = getRoomView(ctx, userId, dateRaw);
  if (!view.paired) return view;
  return {
    paired: true,
    today: view.today,
    date: view.date,
    read_only: view.read_only,
    my_code: view.my_code,
    my_code_updated_at: view.my_code_updated_at,
    rooms: view.rooms.map((room) => ({
      id: room.id,
      paired_date: room.paired_date,
      paired_at: room.paired_at,
      updated_at: room.updated_at,
      other: {
        nickname: room.other.nickname,
        avatar_key: room.other.avatar_key,
        total_calories: room.other.total_calories,
        food_count: room.other.food_count,
        has_records: room.other.has_records,
        foods: room.other.foods.map((food) => ({
          id: food.id,
          food_name: food.food_name,
          calories_kcal: food.calories_kcal,
          image_id: food.image_id,
          source_label: food.source_label,
          edited_by_user: food.edited_by_user,
          created_at: food.created_at,
        })),
      },
    })),
  };
}
