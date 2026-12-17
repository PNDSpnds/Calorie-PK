import fs from 'node:fs/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentAuth, createRequireAuth, createRequireOnboarded } from '../auth.js';
import { getAiStatus } from '../config.js';
import type { AppContext } from '../context.js';
import { AppError, rateLimitedError } from '../errors.js';
import { formatDateInTimeZone, toIso } from '../lib/time.js';
import { resolveMediaFile } from '../services/media.js';
import {
  completeOnboarding,
  getMe,
  loginUser,
  logoutSession,
  patchMe,
  registerUser,
} from '../services/accounts.js';
import {
  createPhotoFood,
  createTextFood,
  deleteFood,
  listFoods,
  patchFood,
} from '../services/foods.js';
import {
  confirmPairing,
  getPkView,
  getRoomView,
  previewPartner,
  refreshPairingCode,
  unbindPairing,
} from '../services/pairing.js';
import { getSyncView } from '../services/sync.js';
import { getWeightGoal, listWeights, upsertWeight } from '../services/weights.js';
import type { HealthDto } from '../types.js';
import { assertUuid } from '../validation.js';

/** 读取可选请求头（字符串；数组/缺失返回 undefined）。 */
function headerString(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return typeof value === 'string' ? value : undefined;
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  return (request.query ?? {}) as Record<string, unknown>;
}

function paramsOf(request: FastifyRequest): Record<string, string> {
  return (request.params ?? {}) as Record<string, string>;
}

/** 登录失败限流 key：IP + 规范化用户名（小写）。 */
function loginLimitKey(request: FastifyRequest): string {
  const body = request.body as unknown;
  let username = '';
  if (body !== null && typeof body === 'object' && 'username' in body) {
    const raw = (body as { username?: unknown }).username;
    if (typeof raw === 'string') username = raw.trim().toLowerCase();
  }
  return `${request.ip}|${username}`;
}

function isFileTooLargeError(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'FST_REQ_FILE_TOO_LARGE') return true;
  const message = error instanceof Error ? error.message : '';
  return /file too large|file size limit|exceeds the limit|request file too large/i.test(message);
}

/**
 * 注册全部 /api 路由（与 docs/API.md §3 一一对应）。
 * 注意：全局限流在 app.ts 的 onRequest 中处理（/api/health 豁免）；这里只处理端点级限流与鉴权。
 */
export function registerRoutes(app: FastifyInstance, ctx: AppContext): void {
  const requireAuth = createRequireAuth(ctx);
  const requireOnboarded = createRequireOnboarded(ctx);

  /* -------------------------------- 健康检查 -------------------------------- */

  app.get('/api/health', async (): Promise<HealthDto> => {
    const now = ctx.now();
    return {
      ok: true,
      name: '热量PK',
      version: ctx.config.appVersion,
      today: formatDateInTimeZone(now, ctx.config.appTimezone),
      timezone: ctx.config.appTimezone,
      server_time: toIso(now),
      ai: getAiStatus(ctx.config),
      admin_contact: ctx.config.adminContact,
    };
  });

  /* --------------------------------- 账号 --------------------------------- */

  app.post('/api/auth/register', async (request, reply) => {
    const limited = ctx.limiters.register.consume(request.ip, ctx.now().getTime());
    if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);
    const result = await registerUser(ctx, request.body);
    return reply.code(201).send(result);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const now = ctx.now();
    const limitKey = loginLimitKey(request);
    const limited = ctx.limiters.loginFail.check(limitKey, now.getTime());
    if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);
    try {
      const result = await loginUser(ctx, request.body);
      return reply.code(200).send(result);
    } catch (error) {
      if (error instanceof AppError && error.code === 'INVALID_CREDENTIALS') {
        ctx.limiters.loginFail.record(limitKey, ctx.now().getTime());
      }
      throw error;
    }
  });

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (request, reply) => {
    const auth = currentAuth(request);
    logoutSession(ctx, auth.sessionId);
    return reply.code(204).send();
  });

  /* ------------------------------ 个人资料/引导 ------------------------------ */

  app.get('/api/me', { preHandler: requireAuth }, async (request) => {
    const auth = currentAuth(request);
    return getMe(ctx, auth.userId);
  });

  app.patch('/api/me', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return patchMe(ctx, auth.userId, request.body);
  });

  app.post('/api/onboarding', { preHandler: requireAuth }, async (request) => {
    const auth = currentAuth(request);
    return completeOnboarding(ctx, auth.userId, request.body);
  });

  /* --------------------------------- 体重 --------------------------------- */

  app.get('/api/weight-goal', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return getWeightGoal(ctx, auth.user);
  });

  app.get('/api/weights', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    const query = queryOf(request);
    return listWeights(ctx, auth.userId, query.limit, query.before);
  });

  app.post('/api/weights', { preHandler: requireOnboarded }, async (request, reply) => {
    const auth = currentAuth(request);
    const result = upsertWeight(ctx, auth.user, request.body);
    return reply.code(result.created ? 201 : 200).send(result);
  });

  /* --------------------------------- 食物 --------------------------------- */

  app.get('/api/foods', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return listFoods(ctx, auth.userId, queryOf(request).date);
  });

  app.post('/api/foods/text', { preHandler: requireOnboarded }, async (request, reply) => {
    const auth = currentAuth(request);
    const result = await createTextFood(ctx, auth.userId, request.body, {
      scenario: headerString(request, 'x-mock-scenario'),
      requestId: request.id,
    });
    return reply.code(result.replayed ? 200 : 201).send({
      food: result.food,
      total_calories: result.total_calories,
      food_count: result.food_count,
    });
  });

  app.post('/api/foods/photo', { preHandler: requireOnboarded }, async (request, reply) => {
    const auth = currentAuth(request);
    const scenario = headerString(request, 'x-mock-scenario');

    let imageBuffer: Buffer | null = null;
    let originalName = 'upload';
    let clientRequestId: string | null = null;
    let sawImage = false;
    let sawClientRequestId = false;
    let duplicateImage = false;
    let duplicateClientRequestId = false;
    let unknownField = false;

    try {
      for await (const part of request.parts()) {
        if (part.type === 'file') {
          if (part.fieldname === 'image' && !sawImage) {
            sawImage = true;
            originalName = part.filename || 'upload';
            imageBuffer = await part.toBuffer();
          } else {
            if (part.fieldname === 'image') duplicateImage = true;
            else unknownField = true;
            // 消费掉多余文件，避免连接悬挂；内容直接丢弃。
            await part.toBuffer().catch(() => undefined);
          }
        } else {
          if (part.fieldname === 'client_request_id' && !sawClientRequestId) {
            sawClientRequestId = true;
            const value: unknown = part.value;
            clientRequestId = typeof value === 'string' ? value : String(value ?? '');
          } else {
            if (part.fieldname === 'client_request_id') duplicateClientRequestId = true;
            else unknownField = true;
          }
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isFileTooLargeError(error)) throw new AppError('IMAGE_TOO_LARGE');
      // 畸形 multipart / 字段数超限等 → 统一 400。
      throw new AppError('VALIDATION_ERROR');
    }

    // 只接受 image + client_request_id；其他字段（含 date）或重复字段 → 400。
    if (unknownField || duplicateImage || duplicateClientRequestId) throw new AppError('VALIDATION_ERROR');
    if (!sawImage || imageBuffer === null) throw new AppError('VALIDATION_ERROR');
    if (!sawClientRequestId || clientRequestId === null) throw new AppError('VALIDATION_ERROR');
    const validatedRequestId = assertUuid(clientRequestId);

    const result = await createPhotoFood(ctx, auth.userId, {
      imageBuffer,
      originalName,
      clientRequestId: validatedRequestId,
      scenario,
      requestId: request.id,
    });
    return reply.code(result.replayed ? 200 : 201).send({
      food: result.food,
      total_calories: result.total_calories,
      food_count: result.food_count,
    });
  });

  app.patch('/api/foods/:id', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return patchFood(ctx, auth.userId, paramsOf(request).id ?? '', request.body);
  });

  app.delete('/api/foods/:id', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return deleteFood(ctx, auth.userId, paramsOf(request).id ?? '');
  });

  /* -------------------------------- 房间/配对 ------------------------------- */

  app.get('/api/room', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return getRoomView(ctx, auth.userId, queryOf(request).date);
  });

  // 本地优先：只返回配对元信息 + 对方数据（不含 me）；与 /api/room 同源，旧 /api/room 保留兼容。
  app.get('/api/pk', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return getPkView(ctx, auth.userId, queryOf(request).date);
  });

  app.post('/api/pairing/preview', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return previewPartner(ctx, auth.userId, request.body);
  });

  app.post('/api/pairing/confirm', { preHandler: requireOnboarded }, async (request, reply) => {
    const auth = currentAuth(request);
    const view = confirmPairing(ctx, auth.userId, request.body);
    return reply.code(201).send(view);
  });

  app.post('/api/pairing/code/refresh', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return refreshPairingCode(ctx, auth.userId);
  });

  app.delete('/api/pairing/:roomId', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return unbindPairing(ctx, auth.userId, paramsOf(request).roomId ?? '');
  });

  /* --------------------------- 本地优先：本人数据聚合 --------------------------- */

  // 一次拉齐 首页/我的/体重 所需本人数据（不含房间/对方）；date 规则与 /api/foods 一致。
  app.get('/api/sync', { preHandler: requireOnboarded }, async (request) => {
    const auth = currentAuth(request);
    return getSyncView(ctx, auth.user, queryOf(request).date);
  });

  /* --------------------------------- 媒体 --------------------------------- */

  app.get('/api/media/:imageId', { preHandler: requireAuth }, async (request, reply): Promise<FastifyReply> => {
    const auth = currentAuth(request);
    const now = ctx.now();
    const limited = ctx.limiters.media.consume(`${auth.userId}|${request.ip}`, now.getTime());
    if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);

    const params = paramsOf(request);
    const query = queryOf(request);
    const resolved = resolveMediaFile(ctx, auth.userId, params.imageId, query.variant);

    let data: Buffer;
    try {
      data = await fs.readFile(resolved.absolutePath);
    } catch {
      // 文件缺失（已清理/未写入）与不存在同口径：404 NOT_FOUND，不泄露内部路径。
      throw new AppError('NOT_FOUND');
    }

    return reply
      .code(200)
      .header('Content-Type', 'image/jpeg')
      .header('Content-Length', String(data.length))
      // imageId 内容不可变（图片只写一次、按 id 寻址），且仍为 private（授权校验不变）；长缓存 + immutable。
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .send(data);
  });
}
