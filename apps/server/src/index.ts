/**
 * 生产/开发入口：读取环境（.env + 进程环境）→ 加载配置 → 启动 Fastify → 监听 → 优雅关闭。
 * 配置错误（ConfigError）与提示词/迁移等启动错误在此 fail fast（只输出变量名/路径，不输出密钥值）。
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { ConfigError, getAiStatus, isAiConfigured, loadConfig, missingAiConfigKeys, type AppConfig } from './config.js';
import { formatDateInTimeZone } from './lib/time.js';

/** 依次尝试加载 .env：cwd、cwd/apps/server、上级、上上级（已存在的第一个优先；dotenv 不覆盖已有环境变量）。 */
function loadDotEnvFiles(): void {
  const cwd = process.cwd();
  const candidates = [
    path.resolve(cwd, '.env'),
    path.resolve(cwd, 'apps', 'server', '.env'),
    path.resolve(cwd, '..', '.env'),
    path.resolve(cwd, '..', '..', '.env'),
  ];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      if (fs.existsSync(candidate)) dotenv.config({ path: candidate });
    } catch {
      // .env 不可读时忽略；环境变量仍可提供配置。
    }
  }
}

loadDotEnvFiles();

let config: AppConfig;
try {
  config = loadConfig(process.env);
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(`配置错误：${error.message}`);
    process.exit(1);
  }
  throw error;
}

const app = createApp({
  env: process.env,
  logger: {
    level: config.logLevel,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', 'authorization'],
      censor: '[redacted]',
    },
  },
});

// 启动时清理一次过期会话/幂等键/孤儿图片（失败不阻塞启动，只记日志）。
try {
  const result = await app.appContext.cleanup();
  app.log.info({ cleanup: result }, 'startup_cleanup');
} catch (error) {
  app.log.warn({ error_message: error instanceof Error ? error.message : 'unknown' }, 'startup_cleanup_failed');
}

if (config.aiMock) {
  app.log.info({ ai: 'mock' }, 'ai_mode');
} else if (isAiConfigured(config)) {
  app.log.info({ ai: 'configured' }, 'ai_mode');
} else {
  app.log.warn(
    { ai: 'unconfigured', missing: missingAiConfigKeys(config) },
    'AI 未配置完整：健康检查显示 unconfigured，识别接口将返回 503 AI_UNAVAILABLE',
  );
}

// 周期性清理（unref，不阻止进程退出；0=关闭）。
let cleanupTimer: NodeJS.Timeout | null = null;
if (config.mediaCleanupIntervalMs > 0) {
  cleanupTimer = setInterval(() => {
    app.appContext
      .cleanup()
      .then((result) => {
        app.log.info({ cleanup: result }, 'scheduled_cleanup');
      })
      .catch((error: unknown) => {
        app.log.warn({ error_message: error instanceof Error ? error.message : 'unknown' }, 'scheduled_cleanup_failed');
      });
  }, config.mediaCleanupIntervalMs);
  cleanupTimer.unref();
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting_down');
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
  try {
    await app.close();
  } catch (error) {
    app.log.error({ error_message: error instanceof Error ? error.message : 'unknown' }, 'shutdown_error');
  }
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

try {
  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    {
      port: config.port,
      host: config.host,
      env: config.nodeEnv,
      ai: getAiStatus(config),
      today: formatDateInTimeZone(new Date(), config.appTimezone),
      timezone: config.appTimezone,
    },
    'server_listening',
  );
} catch (error) {
  console.error(`启动失败：${error instanceof Error ? error.message : 'unknown error'}`);
  process.exit(1);
}
