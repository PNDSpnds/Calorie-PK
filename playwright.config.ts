import { defineConfig } from '@playwright/test';

/**
 * 热量PK E2E 配置。
 *
 * 运行前置：
 *   1. Node 22 在 PATH 上（`node -v` → v22.x），pnpm 9。
 *   2. 已构建服务端：`pnpm --filter @reliang-pk/server build`（webServer 直接跑 apps/server/dist/index.js）。
 *   3. 使用本机 Edge（channel: 'msedge'），不下载 Chromium；无 Edge 时设 PLAYWRIGHT_CHANNEL=chromium。
 *
 * 启动两个 webServer：E2E 专属后端（端口 8791、Mock AI、独立数据目录 `.e2e-data/`）
 * 与 Vite dev server（端口 5199，`/api` 代理到 8791）。每次运行前由 `e2e/start-server.mjs` 清空数据。
 */
const node = process.execPath;
const channel = process.env.PLAYWRIGHT_CHANNEL || 'msedge';

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/artifacts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5199',
    channel,
    headless: true,
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: `"${node}" e2e/start-server.mjs`,
      url: 'http://127.0.0.1:8791/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: `"${node}" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5199 --strictPort`,
      cwd: 'apps/mobile',
      env: { ...process.env, VITE_API_PROXY: 'http://127.0.0.1:8791' },
      url: 'http://127.0.0.1:5199',
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
