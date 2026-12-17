import { defineConfig } from 'vitest/config';

/**
 * Vitest 配置。
 * 说明：`node:sqlite` 通过 `src/db/index.ts` 里的 createRequire 运行时加载（Vite 5 不识别该内置模块），
 * 因此这里不需要额外插件。
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
  },
});
