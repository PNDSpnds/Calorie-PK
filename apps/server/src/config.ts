/**
 * 配置加载（提示词 §13.2 / docs/API.md §8）。
 * - 仅在启动时从环境变量读取；缺省值见 DEFAULT_*；格式错误 fail fast（报错只提变量名，不打印值/密钥）。
 * - 生产环境禁止 AI_MOCK=1；AI_MOCK=0 但缺 AI 配置时仍启动，health 显示 unconfigured、AI 接口 503（见 NOTES.md）。
 * - 测试可传 env + overrides 注入（createApp({ env, config })）。
 */

import type { AiStatus } from './types.js';

export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  host: string;
  appTimezone: string;

  databasePath: string;
  uploadDir: string;
  tempDir: string;

  sessionTtlDays: number;
  idempotencyTtlDays: number;
  idempotencyTombstoneDays: number;
  idempotencyProcessingStaleMs: number;
  pairCodeLength: number;
  pairCodeTtlMinutes: number;

  corsOrigins: string[];
  corsAllowAll: boolean;
  trustProxy: boolean;

  maxUploadBytes: number;
  maxImagePixels: number;
  /** 每用户最多保留的图片数量（0=不限）；超过时照片识别返回 429 RATE_LIMITED。 */
  maxUserImages: number;
  logLevel: LogLevel;

  aiMock: boolean;
  aiProvider: 'openai-compatible';
  aiBaseUrl: string | null;
  aiApiKey: string | null;
  aiModel: string | null;
  aiVisionModel: string | null;
  aiTextModel: string | null;
  aiJsonMode: boolean;
  aiTimeoutMs: number;
  aiTextTimeoutMs: number;
  aiMaxTokens: number;
  aiExtraBody: Record<string, unknown>;
  aiMaxRetries: number;
  aiTemperature: number;
  aiDailyPhotoLimit: number;
  aiDailyTextLimit: number;
  /** 可选总上限（photo+text 合计）；null = 不启用（默认）；超限 429 RATE_LIMITED（见 NOTES.md）。 */
  aiDailyLimit: number | null;

  rateLimitGlobalPerMin: number;
  rateLimitLoginFails: number;
  rateLimitRegister: number;
  rateLimitPairPreview: number;
  rateLimitPairConfirm: number;
  rateLimitPairRefresh: number;
  rateLimitPhoto: number;
  rateLimitText: number;
  rateLimitMedia: number;

  promptDir: string | null;
  appVersion: string;
  adminContact: string;

  mediaOrphanGraceMs: number;
  mediaCleanupIntervalMs: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

type Env = Record<string, string | undefined>;

export const DEFAULT_CORS_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

const NODE_ENVS: readonly NodeEnv[] = ['development', 'test', 'production'];
const LOG_LEVELS: readonly LogLevel[] = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
const FORBIDDEN_EXTRA_BODY_KEYS = ['api_key', 'apikey', 'authorization', 'headers'];

function rawValue(env: Env, key: string): string | undefined {
  const value = env[key];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function parseBool(env: Env, key: string, defaultValue: boolean): boolean {
  const value = rawValue(env, key);
  if (value === undefined) return defaultValue;
  const lower = value.toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
  if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  throw new ConfigError(`环境变量 ${key} 需为布尔值（1/0/true/false）`);
}

interface IntOptions {
  min: number;
  max: number;
}

function parseIntValue(env: Env, key: string, defaultValue: number, options: IntOptions): number {
  const value = rawValue(env, key);
  if (value === undefined) return defaultValue;
  if (!/^-?\d+$/.test(value)) {
    throw new ConfigError(`环境变量 ${key} 需为整数`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < options.min || parsed > options.max) {
    throw new ConfigError(`环境变量 ${key} 需在 ${options.min}–${options.max} 之间`);
  }
  return parsed;
}

function parseTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    throw new ConfigError('APP_TIMEZONE / TZ 不是合法的 IANA 时区名');
  }
}

function parseCorsOrigins(env: Env): { corsOrigins: string[]; corsAllowAll: boolean } {
  const value = rawValue(env, 'CORS_ORIGINS');
  if (value === undefined) {
    return { corsOrigins: [...DEFAULT_CORS_ORIGINS], corsAllowAll: false };
  }
  if (value === '*') {
    return { corsOrigins: [], corsAllowAll: true };
  }
  const list = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (list.includes('*')) {
    return { corsOrigins: [], corsAllowAll: true };
  }
  if (list.length === 0) {
    throw new ConfigError('环境变量 CORS_ORIGINS 不能为空列表（可用 * 表示允许任意来源，仅建议本地调试）');
  }
  return { corsOrigins: list, corsAllowAll: false };
}

function parseAiExtraBody(env: Env): Record<string, unknown> {
  const value = rawValue(env, 'AI_EXTRA_BODY_JSON');
  if (value === undefined) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new ConfigError('环境变量 AI_EXTRA_BODY_JSON 需为合法 JSON 对象');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ConfigError('环境变量 AI_EXTRA_BODY_JSON 需为 JSON 对象');
  }
  const body = parsed as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_EXTRA_BODY_KEYS.includes(key.toLowerCase())) {
      throw new ConfigError(`AI_EXTRA_BODY_JSON 不允许包含 ${key}（密钥/鉴权/请求头只能来自服务端环境变量）`);
    }
  }
  return body;
}

function parseAiDailyLimit(env: Env): number | null {
  const value = rawValue(env, 'AI_DAILY_LIMIT');
  if (value === undefined) return null;
  if (!/^\d+$/.test(value)) {
    throw new ConfigError('环境变量 AI_DAILY_LIMIT 需为非负整数（0 表示关闭总上限）');
  }
  const parsed = Number(value);
  if (parsed === 0) return null;
  if (parsed > 1_000_000) {
    throw new ConfigError('环境变量 AI_DAILY_LIMIT 过大');
  }
  return parsed;
}

/** 从环境变量加载配置（默认值独立于进程环境，便于测试确定性）。 */
export function loadConfig(env: Env = {}, overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnvRaw = rawValue(env, 'NODE_ENV') ?? 'development';
  if (!(NODE_ENVS as readonly string[]).includes(nodeEnvRaw)) {
    throw new ConfigError('环境变量 NODE_ENV 需为 development / test / production 之一');
  }
  const nodeEnv = nodeEnvRaw as NodeEnv;

  // 生产环境禁止 Mock；未显式设置时：生产=0（真实 AI），开发/测试=1（Mock）。
  const aiMockDefault = nodeEnv !== 'production';
  const aiMock = parseBool(env, 'AI_MOCK', aiMockDefault);
  if (nodeEnv === 'production' && aiMock) {
    throw new ConfigError(
      '生产环境（NODE_ENV=production）禁止 AI_MOCK=1：请设置 AI_MOCK=0 并配置 AI_BASE_URL / AI_API_KEY / AI_MODEL',
    );
  }

  const aiProviderRaw = rawValue(env, 'AI_PROVIDER') ?? 'openai-compatible';
  if (aiProviderRaw !== 'openai-compatible') {
    throw new ConfigError('环境变量 AI_PROVIDER 目前仅支持 openai-compatible');
  }

  const timezoneRaw = rawValue(env, 'APP_TIMEZONE') ?? rawValue(env, 'TZ') ?? 'Asia/Shanghai';
  const appTimezone = parseTimezone(timezoneRaw);

  const logLevelRaw = rawValue(env, 'LOG_LEVEL') ?? 'info';
  if (!(LOG_LEVELS as readonly string[]).includes(logLevelRaw)) {
    throw new ConfigError(`环境变量 LOG_LEVEL 需为 ${LOG_LEVELS.join(' / ')} 之一`);
  }

  const cors = parseCorsOrigins(env);

  const config: AppConfig = {
    nodeEnv,
    port: parseIntValue(env, 'PORT', 8787, { min: 1, max: 65535 }),
    host: rawValue(env, 'HOST') ?? '0.0.0.0',
    appTimezone,

    databasePath: rawValue(env, 'DATABASE_PATH') ?? './data/app.db',
    uploadDir: rawValue(env, 'UPLOAD_DIR') ?? './data/uploads',
    tempDir: rawValue(env, 'TEMP_DIR') ?? './data/tmp',

    sessionTtlDays: parseIntValue(env, 'SESSION_TTL_DAYS', 30, { min: 1, max: 3650 }),
    idempotencyTtlDays: parseIntValue(env, 'IDEMPOTENCY_TTL_DAYS', 7, { min: 1, max: 3650 }),
    idempotencyTombstoneDays: parseIntValue(env, 'IDEMPOTENCY_TOMBSTONE_DAYS', 30, { min: 1, max: 3650 }),
    idempotencyProcessingStaleMs: parseIntValue(env, 'IDEMPOTENCY_PROCESSING_STALE_MS', 600_000, {
      min: 1000,
      max: 86_400_000,
    }),
    pairCodeLength: 6,
    pairCodeTtlMinutes: parseIntValue(env, 'PAIR_CODE_TTL_MINUTES', 0, { min: 0, max: 525_600 }),

    corsOrigins: cors.corsOrigins,
    corsAllowAll: cors.corsAllowAll,
    trustProxy: parseBool(env, 'TRUST_PROXY', false),

    maxUploadBytes: parseIntValue(env, 'MAX_UPLOAD_BYTES', 8_388_608, { min: 256, max: 100 * 1024 * 1024 }),
    maxImagePixels: parseIntValue(env, 'MAX_IMAGE_PIXELS', 50_000_000, { min: 1, max: 500_000_000 }),
    maxUserImages: parseIntValue(env, 'MAX_USER_IMAGES', 1000, { min: 0, max: 1_000_000 }),
    logLevel: logLevelRaw as LogLevel,

    aiMock,
    aiProvider: 'openai-compatible',
    aiBaseUrl: rawValue(env, 'AI_BASE_URL') ?? null,
    aiApiKey: rawValue(env, 'AI_API_KEY') ?? null,
    aiModel: rawValue(env, 'AI_MODEL') ?? null,
    aiVisionModel: rawValue(env, 'AI_VISION_MODEL') ?? null,
    aiTextModel: rawValue(env, 'AI_TEXT_MODEL') ?? null,
    aiJsonMode: parseBool(env, 'AI_JSON_MODE', true),
    aiTimeoutMs: parseIntValue(env, 'AI_TIMEOUT_MS', 45_000, { min: 50, max: 600_000 }),
    aiTextTimeoutMs: parseIntValue(env, 'AI_TEXT_TIMEOUT_MS', 30_000, { min: 50, max: 600_000 }),
    aiMaxTokens: parseIntValue(env, 'AI_MAX_TOKENS', 800, { min: 1, max: 32_768 }),
    aiExtraBody: parseAiExtraBody(env),
    aiMaxRetries: parseIntValue(env, 'AI_MAX_RETRIES', 1, { min: 0, max: 5 }),
    aiTemperature: 0.2,
    aiDailyPhotoLimit: parseIntValue(env, 'AI_DAILY_PHOTO_LIMIT', 100, { min: 0, max: 1_000_000 }),
    aiDailyTextLimit: parseIntValue(env, 'AI_DAILY_TEXT_LIMIT', 200, { min: 0, max: 1_000_000 }),
    aiDailyLimit: parseAiDailyLimit(env),

    rateLimitGlobalPerMin: parseIntValue(env, 'RATE_LIMIT_GLOBAL_PER_MIN', 300, { min: 0, max: 1_000_000 }),
    rateLimitLoginFails: parseIntValue(env, 'RATE_LIMIT_LOGIN_FAILS', 10, { min: 0, max: 1_000_000 }),
    rateLimitRegister: parseIntValue(env, 'RATE_LIMIT_REGISTER', 5, { min: 0, max: 1_000_000 }),
    rateLimitPairPreview: parseIntValue(env, 'RATE_LIMIT_PAIR_PREVIEW', 20, { min: 0, max: 1_000_000 }),
    rateLimitPairConfirm: parseIntValue(env, 'RATE_LIMIT_PAIR_CONFIRM', 10, { min: 0, max: 1_000_000 }),
    rateLimitPairRefresh: parseIntValue(env, 'RATE_LIMIT_PAIR_REFRESH', 10, { min: 0, max: 1_000_000 }),
    rateLimitPhoto: parseIntValue(env, 'RATE_LIMIT_PHOTO', 20, { min: 0, max: 1_000_000 }),
    rateLimitText: parseIntValue(env, 'RATE_LIMIT_TEXT', 60, { min: 0, max: 1_000_000 }),
    rateLimitMedia: parseIntValue(env, 'RATE_LIMIT_MEDIA', 600, { min: 0, max: 1_000_000 }),

    promptDir: rawValue(env, 'PROMPT_DIR') ?? null,
    appVersion: rawValue(env, 'APP_VERSION') ?? '1.0.0',
    adminContact: rawValue(env, 'ADMIN_CONTACT') ?? '',

    mediaOrphanGraceMs: parseIntValue(env, 'MEDIA_ORPHAN_GRACE_MS', 86_400_000, { min: 0, max: 30 * 86_400_000 }),
    mediaCleanupIntervalMs: parseIntValue(env, 'MEDIA_CLEANUP_INTERVAL_MS', 86_400_000, {
      min: 0,
      max: 30 * 86_400_000,
    }),
  };

  const merged: AppConfig = { ...config, ...overrides };
  // 覆盖后再次校验关键安全约束。
  if (merged.port < 1 || merged.port > 65535 || !Number.isInteger(merged.port)) {
    throw new ConfigError('PORT 需在 1–65535 之间');
  }
  if (merged.nodeEnv === 'production' && merged.aiMock) {
    throw new ConfigError(
      '生产环境（NODE_ENV=production）禁止 AI_MOCK=1：请设置 AI_MOCK=0 并配置 AI_BASE_URL / AI_API_KEY / AI_MODEL',
    );
  }
  if (merged.nodeEnv === 'production' && !merged.aiMock) {
    const missing = missingAiConfigKeys(merged);
    if (missing.length > 0) {
      throw new ConfigError(
        `生产环境缺少 AI 配置：${missing.join('、')}（AI_MOCK=0 时必填；仅本地演示请显式设置 NODE_ENV=development）`,
      );
    }
  }
  return merged;
}

/** 模型选择优先级（§9.3）：文字 = AI_TEXT_MODEL 非空否则 AI_MODEL；图片 = AI_VISION_MODEL 非空否则 AI_MODEL。 */
export function resolveModels(config: Pick<AppConfig, 'aiModel' | 'aiVisionModel' | 'aiTextModel'>): {
  visionModel: string | null;
  textModel: string | null;
} {
  return {
    visionModel: config.aiVisionModel ?? config.aiModel,
    textModel: config.aiTextModel ?? config.aiModel,
  };
}

/** 可用模型：AI_MODEL 非空，或 AI_VISION_MODEL 与 AI_TEXT_MODEL 同时非空。 */
export function hasUsableModel(config: Pick<AppConfig, 'aiModel' | 'aiVisionModel' | 'aiTextModel'>): boolean {
  return Boolean(config.aiModel || (config.aiVisionModel && config.aiTextModel));
}

/** AI 是否配置完整（base URL + key + 可用模型）。 */
export function isAiConfigured(config: AppConfig): boolean {
  return Boolean(config.aiBaseUrl && config.aiApiKey && hasUsableModel(config));
}

/** 列出缺失的 AI 必填项（仅变量名，不含值），用于启动报错/日志提示。 */
export function missingAiConfigKeys(config: AppConfig): string[] {
  const missing: string[] = [];
  if (!config.aiBaseUrl) missing.push('AI_BASE_URL');
  if (!config.aiApiKey) missing.push('AI_API_KEY');
  if (!hasUsableModel(config)) missing.push('AI_MODEL（或同时设置 AI_VISION_MODEL 与 AI_TEXT_MODEL）');
  return missing;
}

/** health 的 ai 状态：mock / configured / unconfigured（只表示是否配置，不暴露细节）。 */
export function getAiStatus(config: AppConfig): AiStatus {
  if (config.aiMock) return 'mock';
  return isAiConfigured(config) ? 'configured' : 'unconfigured';
}
