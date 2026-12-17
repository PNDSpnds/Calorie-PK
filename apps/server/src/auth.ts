import { Algorithm, hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from './context.js';
import { getRow, runSql, type Db } from './db/index.js';
import { AppError } from './errors.js';
import { hashSessionToken, randomSessionToken, randomUuid } from './lib/crypto.js';
import { toIso } from './lib/time.js';
import type { AuthInfo, SessionRow, UserRow } from './types.js';

/** Argon2id 参数（提示词 §14：内存 19 MiB / 2 轮 / 并行 1；OWASP 推荐下限）。 */
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await argonVerify(passwordHash, password, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

export interface CreatedSession {
  token: string;
  sessionId: string;
  expiresAt: string;
}

/** 创建会话：只把 token 的 SHA-256 存库，明文 token 只在响应里返回一次。 */
export function createSession(db: Db, userId: string, now: Date, ttlDays: number): CreatedSession {
  const token = randomSessionToken();
  const tokenHash = hashSessionToken(token);
  const sessionId = randomUuid();
  const nowIso = toIso(now);
  const expiresAt = toIso(new Date(now.getTime() + ttlDays * 24 * 3600 * 1000));
  runSql(
    db,
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, NULL)',
    sessionId,
    userId,
    tokenHash,
    expiresAt,
    nowIso,
  );
  return { token, sessionId, expiresAt };
}

export function revokeSession(db: Db, sessionId: string): void {
  runSql(db, 'DELETE FROM sessions WHERE id = ?', sessionId);
}

const BEARER_RE = /^Bearer\s+(\S+)$/i;

export function extractBearerToken(header: string | undefined): string | null {
  if (typeof header !== 'string') return null;
  const match = BEARER_RE.exec(header.trim());
  if (!match || match[1] === undefined) return null;
  return match[1];
}

/** 校验 token：存在、未过期；返回会话与用户；懒更新 last_used_at（>60s 才写，避免每次请求都写库）。 */
export function resolveSession(db: Db, token: string, now: Date): AuthInfo | null {
  const tokenHash = hashSessionToken(token);
  const session = getRow<SessionRow>(db, 'SELECT * FROM sessions WHERE token_hash = ?', tokenHash);
  if (!session) return null;
  const nowMs = now.getTime();
  if (new Date(session.expires_at).getTime() <= nowMs) return null;
  const user = getRow<UserRow>(db, 'SELECT * FROM users WHERE id = ?', session.user_id);
  if (!user) return null;
  const lastUsedMs = session.last_used_at ? new Date(session.last_used_at).getTime() : 0;
  if (nowMs - lastUsedMs > 60_000) {
    runSql(db, 'UPDATE sessions SET last_used_at = ? WHERE id = ?', toIso(now), session.id);
  }
  return { userId: user.id, sessionId: session.id, tokenHash, user };
}

/** 从请求头解析 Bearer 并校验会话；失败抛 401 UNAUTHORIZED（统一错误，不区分原因）。 */
export function authenticateRequest(ctx: AppContext, request: FastifyRequest): AuthInfo {
  const token = extractBearerToken(request.headers.authorization);
  if (!token) throw new AppError('UNAUTHORIZED');
  const auth = resolveSession(ctx.db, token, ctx.now());
  if (!auth) throw new AppError('UNAUTHORIZED');
  return auth;
}

/** preHandler：仅要求登录。 */
export function createRequireAuth(ctx: AppContext): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    request.auth = authenticateRequest(ctx, request);
  };
}

/** preHandler：要求登录 + 已完成基础资料（未完成 → 403 ONBOARDING_REQUIRED）。 */
export function createRequireOnboarded(ctx: AppContext): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const auth = authenticateRequest(ctx, request);
    request.auth = auth;
    if (auth.user.onboarding_completed_at === null) {
      throw new AppError('ONBOARDING_REQUIRED');
    }
  };
}

/** 取当前认证信息（在 requireAuth/requireOnboarded 之后的 handler 中使用）。 */
export function currentAuth(request: FastifyRequest): AuthInfo {
  if (!request.auth) throw new AppError('UNAUTHORIZED');
  return request.auth;
}
