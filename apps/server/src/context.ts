import fs from 'node:fs';
import path from 'node:path';
import { createAiProvider } from './ai/factory.js';
import type { AiLogger, AiProvider } from './ai/types.js';
import type { AppConfig } from './config.js';
import { closeDatabase, openDatabase, type Db } from './db/index.js';
import { DailyCounter, FailureWindowLimiter, SlidingWindowLimiter } from './lib/rate-limit.js';
import { formatDateInTimeZone, toIso } from './lib/time.js';
import { runCleanup, type CleanupResult } from './media/cleanup.js';
import { loadPrompts, type PromptSet } from './prompts.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** 所有限流器（单进程内存计数；窗口固定为 API.md §5 默认窗口，阈值来自 env）。 */
export interface AppLimiters {
  global: SlidingWindowLimiter;
  loginFail: FailureWindowLimiter;
  register: SlidingWindowLimiter;
  pairPreview: SlidingWindowLimiter;
  pairConfirm: SlidingWindowLimiter;
  pairRefresh: SlidingWindowLimiter;
  photo: SlidingWindowLimiter;
  text: SlidingWindowLimiter;
  media: SlidingWindowLimiter;
}

export interface AppContext {
  config: AppConfig;
  db: Db;
  prompts: PromptSet;
  now: () => Date;
  ai: AiProvider;
  limiters: AppLimiters;
  aiDaily: DailyCounter;
  /** 服务端“今天”（APP_TIMEZONE 下的 YYYY-MM-DD）。 */
  today(): string;
  nowIso(): string;
  cleanup(): Promise<CleanupResult>;
  close(): void;
}

export interface CreateContextOptions {
  config: AppConfig;
  /** 可注入时钟（测试用于跨天/过期/清理场景）；默认系统时间。 */
  now?: () => Date;
  /** 可注入 AI provider（测试）；默认按配置创建 Mock / OpenAI 兼容 / 未配置(503)。 */
  aiProvider?: AiProvider;
  aiLog?: AiLogger;
}

export function createContext(options: CreateContextOptions): AppContext {
  const { config } = options;
  const now = options.now ?? (() => new Date());

  // 数据目录（DB 目录由 openDatabase 创建；上传/临时目录在此确保存在）。
  const uploadRoot = path.resolve(config.uploadDir);
  fs.mkdirSync(path.join(uploadRoot, 'display'), { recursive: true });
  fs.mkdirSync(path.join(uploadRoot, 'thumb'), { recursive: true });
  fs.mkdirSync(path.resolve(config.tempDir), { recursive: true });

  const prompts = loadPrompts(config.promptDir);
  const db = openDatabase(config.databasePath);
  const ai =
    options.aiProvider ??
    createAiProvider({
      config,
      prompts,
      log: options.aiLog,
    });

  const limiters: AppLimiters = {
    global: new SlidingWindowLimiter(config.rateLimitGlobalPerMin, MINUTE_MS),
    loginFail: new FailureWindowLimiter(config.rateLimitLoginFails, 5 * MINUTE_MS),
    register: new SlidingWindowLimiter(config.rateLimitRegister, HOUR_MS),
    pairPreview: new SlidingWindowLimiter(config.rateLimitPairPreview, 10 * MINUTE_MS),
    pairConfirm: new SlidingWindowLimiter(config.rateLimitPairConfirm, 10 * MINUTE_MS),
    pairRefresh: new SlidingWindowLimiter(config.rateLimitPairRefresh, HOUR_MS),
    photo: new SlidingWindowLimiter(config.rateLimitPhoto, HOUR_MS),
    text: new SlidingWindowLimiter(config.rateLimitText, HOUR_MS),
    media: new SlidingWindowLimiter(config.rateLimitMedia, MINUTE_MS),
  };

  const ctx: AppContext = {
    config,
    db,
    prompts,
    now,
    ai,
    limiters,
    aiDaily: new DailyCounter(),
    today: () => formatDateInTimeZone(now(), config.appTimezone),
    nowIso: () => toIso(now()),
    cleanup: () => runCleanup(db, config, now()),
    close: () => closeDatabase(db),
  };
  return ctx;
}
