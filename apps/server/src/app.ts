import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import type { AiProvider } from './ai/types.js';
import { loadConfig, type AppConfig } from './config.js';
import { createContext } from './context.js';
import { AppError, ERROR_DEFINITIONS, rateLimitedError, type ErrorCode } from './errors.js';
import { randomUuid } from './lib/crypto.js';
import { registerRoutes } from './routes/index.js';

export interface CreateAppOptions {
  /** 环境变量来源（默认 process.env）；测试可传空对象/自定义。 */
  env?: Record<string, string | undefined>;
  /** 配置覆盖（优先级高于 env，用于测试注入临时路径、低阈值等）。 */
  config?: Partial<AppConfig>;
  /** 可注入时钟（测试跨天/过期/清理）；默认系统时间。 */
  now?: () => Date;
  /** 可注入 AI provider；默认按配置创建。 */
  aiProvider?: AiProvider;
  /** pino 日志配置；默认关闭（测试/嵌入用）。index.ts 会传入生产日志配置。 */
  logger?: FastifyServerOptions['logger'] | false;
}

const JSON_BODY_LIMIT_BYTES = 1024 * 1024;

/** 统一错误 envelope：`{ error: { code, message }, request_id }`。 */
function sendError(
  reply: FastifyReply,
  request: FastifyRequest,
  code: ErrorCode,
  options: { status?: number; headers?: Record<string, string> } = {},
): FastifyReply {
  const def = ERROR_DEFINITIONS[code];
  reply.header('X-Request-Id', request.id);
  if (options.headers) reply.headers(options.headers);
  return reply.code(options.status ?? def.status).send({
    error: { code, message: def.message },
    request_id: request.id,
  });
}

/**
 * 应用工厂：加载配置 → 建上下文（DB/上传目录/提示词/AI provider/限流器）→ 装配 Fastify。
 * 不调用 listen；测试用 `app.inject` 或 `app.listen({ port: 0 })`，生产入口见 index.ts。
 */
export function createApp(options: CreateAppOptions = {}): FastifyInstance {
  const config = loadConfig(options.env ?? process.env, options.config ?? {});

  const app = Fastify({
    logger: options.logger ?? false,
    genReqId: () => randomUuid(),
    requestIdHeader: false,
    trustProxy: config.trustProxy,
    bodyLimit: JSON_BODY_LIMIT_BYTES,
  });

  // 上下文（内部确保 DB 迁移、目录、提示词与 AI provider 就绪；配置/提示词问题在此 fail fast）。
  const ctx = createContext({
    config,
    now: options.now,
    aiProvider: options.aiProvider,
    aiLog: (entry) => {
      app.log.info(entry, 'ai_call');
    },
  });

  app.decorate('appContext', ctx);
  app.decorateRequest('auth', null);

  /* ------------------------------- 生命周期钩子 ------------------------------ */

  // 请求 ID 回显 + 全局限流（/api/health 豁免；OPTIONS 预检豁免）。
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
    if (request.method === 'OPTIONS') return;
    const pathname = request.url.split('?')[0] ?? request.url;
    if (request.method === 'GET' && pathname === '/api/health') return;
    const limited = ctx.limiters.global.consume(request.ip, ctx.now().getTime());
    if (!limited.allowed) throw rateLimitedError(limited.retryAfterSeconds);
  });

  // 安全响应头 + 默认禁缓存（媒体端点自己设置私有缓存）。
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    if (!reply.getHeader('cache-control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.addHook('onClose', async () => {
    ctx.close();
  });

  /* --------------------------------- 插件 --------------------------------- */

  app.register(cors, {
    origin: (origin: string | undefined, callback: (err: Error | null, allow: boolean) => void) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (config.corsAllowAll) {
        callback(null, true);
        return;
      }
      callback(null, config.corsOrigins.includes(origin));
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Mock-Scenario', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
    credentials: false,
    maxAge: 600,
  });

  app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: 6,
      fields: 16,
      fieldSize: 4096,
      parts: 32,
    },
  });

  /* -------------------------------- 错误处理 ------------------------------- */

  app.setNotFoundHandler((request, reply) => {
    reply.header('X-Request-Id', request.id);
    return reply.code(404).send({
      error: { code: 'NOT_FOUND', message: ERROR_DEFINITIONS.NOT_FOUND.message },
      request_id: request.id,
    });
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      reply.header('X-Request-Id', request.id);
      if (Object.keys(error.headers).length > 0) reply.headers(error.headers);
      return reply.code(error.status).send({
        error: { code: error.code, message: error.message },
        request_id: request.id,
      });
    }

    const fastifyError = error as FastifyError;
    const code = typeof fastifyError.code === 'string' ? fastifyError.code : '';

    // 上传文件超限 → 413 IMAGE_TOO_LARGE（其余 multipart 结构问题 → 400）。
    if (code === 'FST_REQ_FILE_TOO_LARGE') {
      return sendError(reply, request, 'IMAGE_TOO_LARGE');
    }
    // 请求体解析/校验类错误：畸形 JSON、不支持的类型、过大 body、schema 校验等 → 400/413 envelope。
    if (code.startsWith('FST_ERR_CTP_') || code === 'FST_ERR_VALIDATION' || code === 'FST_ERR_NOT_FOUND') {
      const status = code === 'FST_ERR_CTP_BODY_TOO_LARGE' || fastifyError.statusCode === 413 ? 413 : 400;
      return sendError(reply, request, 'VALIDATION_ERROR', { status });
    }
    if (
      code === 'FST_FILES_LIMIT' ||
      code === 'FST_FIELDS_LIMIT' ||
      code === 'FST_PARTS_LIMIT' ||
      code === 'FST_INVALID_MULTIPART_CONTENT_TYPE'
    ) {
      return sendError(reply, request, 'VALIDATION_ERROR');
    }
    // 兜底：其他任何 4xx 都按请求不合法处理；5xx 不泄露内部信息。
    if (typeof fastifyError.statusCode === 'number' && fastifyError.statusCode >= 400 && fastifyError.statusCode < 500) {
      return sendError(reply, request, 'VALIDATION_ERROR', { status: 400 });
    }

    request.log.error(
      { request_id: request.id, error_name: fastifyError.name, error_message: fastifyError.message },
      'unhandled_error',
    );
    return sendError(reply, request, 'INTERNAL_ERROR');
  });

  /* --------------------------------- 路由 --------------------------------- */

  registerRoutes(app, ctx);

  return app;
}
