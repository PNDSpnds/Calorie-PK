#!/usr/bin/env node
/**
 * E2E 专用后端启动器：清空 `.e2e-data/` 后以 Mock AI + 独立端口启动已构建的服务端。
 * 由 playwright.config.ts 的 webServer 调用；不要用于生产。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.e2e-data');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });

const serverDir = path.join(root, 'apps/server');
const child = spawn(process.execPath, ['dist/index.js'], {
  cwd: serverDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'development',
    PORT: '8791',
    HOST: '127.0.0.1',
    AI_MOCK: '1',
    APP_TIMEZONE: 'Asia/Shanghai',
    LOG_LEVEL: 'warn',
    DATABASE_PATH: path.join(dataDir, 'app.db'),
    UPLOAD_DIR: path.join(dataDir, 'uploads'),
    TEMP_DIR: path.join(dataDir, 'tmp'),
    CORS_ORIGINS: 'http://127.0.0.1:5199,http://localhost:5199',
    // E2E 会创建较多账号/配对请求；放宽限流避免测试互相影响（限流本身由服务端单测覆盖）。
    RATE_LIMIT_GLOBAL_PER_MIN: '10000',
    RATE_LIMIT_LOGIN_FAILS: '100',
    RATE_LIMIT_REGISTER: '100',
    RATE_LIMIT_PAIR_PREVIEW: '100',
    RATE_LIMIT_PAIR_CONFIRM: '100',
    RATE_LIMIT_PAIR_REFRESH: '100',
    RATE_LIMIT_PHOTO: '100',
    RATE_LIMIT_TEXT: '100',
    RATE_LIMIT_MEDIA: '10000',
    AI_DAILY_LIMIT: '0',
    AI_DAILY_PHOTO_LIMIT: '0',
    AI_DAILY_TEXT_LIMIT: '0',
  },
});

child.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGTERM', () => child.kill());
process.on('SIGINT', () => child.kill());
