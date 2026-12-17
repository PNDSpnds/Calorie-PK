import {
  createSession,
  hashPassword,
  revokeSession,
  verifyPassword,
} from '../auth.js';
import type { AppContext } from '../context.js';
import { getRow, isUniqueConstraintError, runSql, withTransaction } from '../db/index.js';
import { toUserPublic } from '../dto.js';
import { AppError } from '../errors.js';
import { avatarKeyForUser, randomUuid } from '../lib/crypto.js';
import { formatDateInTimeZone, toIso } from '../lib/time.js';
import type { UserPublic, UserRow, WeightRow } from '../types.js';
import {
  validateLoginCredentials,
  validateOnboarding,
  validatePatchMe,
  validateRegisterCredentials,
} from '../validation.js';

export interface AuthResult {
  token: string;
  user: UserPublic;
  onboarding_required: boolean;
}

/** 未知用户名也做一次等价 Argon2 校验，降低用户名枚举的时序差异。 */
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword(`dummy-${randomUuid()}`);
  }
  return dummyHashPromise;
}

function onboardingRequired(user: UserRow): boolean {
  return user.onboarding_completed_at === null;
}

function loadUser(db: AppContext['db'], userId: string): UserRow {
  const user = getRow<UserRow>(db, 'SELECT * FROM users WHERE id = ?', userId);
  if (!user) throw new AppError('UNAUTHORIZED');
  return user;
}

/** POST /api/auth/register：仅 username + password；成功即创建会话并登录（201）。 */
export async function registerUser(ctx: AppContext, rawInput: unknown): Promise<AuthResult> {
  const { username, password } = validateRegisterCredentials(rawInput);
  // 密码哈希（Argon2id）在事务外计算，避免长时间占用写锁。
  const passwordHash = await hashPassword(password);
  const now = ctx.now();
  const nowIso = toIso(now);
  const userId = randomUuid();
  const avatarKey = avatarKeyForUser(userId);

  try {
    const token = withTransaction(ctx.db, () => {
      const existing = getRow<{ id: string }>(
        ctx.db,
        'SELECT id FROM users WHERE username = ? COLLATE NOCASE',
        username,
      );
      if (existing) throw new AppError('USERNAME_TAKEN');
      runSql(
        ctx.db,
        `INSERT INTO users (id, username, password_hash, nickname, avatar_key, height_cm, initial_weight_kg, onboarding_completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
        userId,
        username,
        passwordHash,
        username,
        avatarKey,
        nowIso,
        nowIso,
      );
      return createSession(ctx.db, userId, now, ctx.config.sessionTtlDays).token;
    });
    const user = loadUser(ctx.db, userId);
    return { token, user: toUserPublic(user), onboarding_required: true };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isUniqueConstraintError(error)) throw new AppError('USERNAME_TAKEN');
    throw error;
  }
}

/** POST /api/auth/login：错误统一 401 INVALID_CREDENTIALS（不区分用户不存在/密码错误）。 */
export async function loginUser(ctx: AppContext, rawInput: unknown): Promise<AuthResult> {
  const { username, password } = validateLoginCredentials(rawInput);
  const user = getRow<UserRow>(ctx.db, 'SELECT * FROM users WHERE username = ? COLLATE NOCASE', username);

  if (!user) {
    const dummy = await getDummyHash();
    await verifyPassword(dummy, password);
    throw new AppError('INVALID_CREDENTIALS');
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) throw new AppError('INVALID_CREDENTIALS');

  const now = ctx.now();
  const token = withTransaction(ctx.db, () => createSession(ctx.db, user.id, now, ctx.config.sessionTtlDays).token);
  return { token, user: toUserPublic(user), onboarding_required: onboardingRequired(user) };
}

/** POST /api/auth/logout：撤销当前会话（只影响当前 token）。 */
export function logoutSession(ctx: AppContext, sessionId: string): void {
  revokeSession(ctx.db, sessionId);
}

/** GET /api/me */
export function getMe(ctx: AppContext, userId: string): { user: UserPublic; onboarding_required: boolean } {
  const user = loadUser(ctx.db, userId);
  return { user: toUserPublic(user), onboarding_required: onboardingRequired(user) };
}

/** PATCH /api/me（需已完善资料）：仅改昵称/头像/身高；返回 { user }。 */
export function patchMe(ctx: AppContext, userId: string, rawInput: unknown): { user: UserPublic } {
  const patch = validatePatchMe(rawInput);
  const now = ctx.now();
  const nowIso = toIso(now);
  const updated = withTransaction(ctx.db, () => {
    const current = getRow<UserRow>(ctx.db, 'SELECT * FROM users WHERE id = ?', userId);
    if (!current) throw new AppError('UNAUTHORIZED');
    if (current.onboarding_completed_at === null) throw new AppError('ONBOARDING_REQUIRED');
    runSql(
      ctx.db,
      `UPDATE users SET nickname = ?, avatar_key = ?, height_cm = ?, updated_at = ? WHERE id = ?`,
      patch.nickname ?? current.nickname,
      patch.avatar_key ?? current.avatar_key,
      patch.height_cm ?? current.height_cm,
      nowIso,
      userId,
    );
    return loadUser(ctx.db, userId);
  });
  return { user: toUserPublic(updated) };
}

/**
 * POST /api/onboarding（仅需登录）：只允许未完成用户；单事务写身高/初始体重/完成时间，
 * 并 upsert 今日体重记录（覆盖异常已有今日记录）。已完成 → 409 ONBOARDING_ALREADY_DONE。
 */
export function completeOnboarding(ctx: AppContext, userId: string, rawInput: unknown): { user: UserPublic } {
  const input = validateOnboarding(rawInput);
  const now = ctx.now();
  const nowIso = toIso(now);
  const today = formatDateInTimeZone(now, ctx.config.appTimezone);

  const updated = withTransaction(ctx.db, () => {
    const current = getRow<UserRow>(ctx.db, 'SELECT * FROM users WHERE id = ?', userId);
    if (!current) throw new AppError('UNAUTHORIZED');
    if (current.onboarding_completed_at !== null) throw new AppError('ONBOARDING_ALREADY_DONE');

    runSql(
      ctx.db,
      `UPDATE users
          SET height_cm = ?, initial_weight_kg = ?, onboarding_completed_at = ?,
              nickname = ?, avatar_key = ?, updated_at = ?
        WHERE id = ?`,
      input.height_cm,
      input.weight_kg,
      nowIso,
      input.nickname ?? current.nickname,
      input.avatar_key ?? current.avatar_key,
      nowIso,
      userId,
    );

    // upsert 今日体重（覆盖异常已有记录）。
    const existing = getRow<WeightRow>(
      ctx.db,
      'SELECT * FROM weights WHERE user_id = ? AND date = ?',
      userId,
      today,
    );
    if (existing) {
      runSql(ctx.db, 'UPDATE weights SET weight_kg = ?, updated_at = ? WHERE id = ?', input.weight_kg, nowIso, existing.id);
    } else {
      runSql(
        ctx.db,
        'INSERT INTO weights (id, user_id, date, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        randomUuid(),
        userId,
        today,
        input.weight_kg,
        nowIso,
        nowIso,
      );
    }
    return loadUser(ctx.db, userId);
  });

  return { user: toUserPublic(updated) };
}
