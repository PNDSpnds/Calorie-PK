import { defineConfig } from 'vitest/config';

// 单元测试独立配置：mobile 用 vite 6，而 vitest 2 自带 vite 5 类型；
// 放在单独配置文件里避免与 @vitejs/plugin-react 的 vite 6 类型冲突。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
