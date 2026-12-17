import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Web 预览（浏览器）通过 Vite 代理访问后端，避免 CORS；原生 APK 直连用户填写的服务器地址。
// 代理目标可用环境变量 VITE_API_PROXY 覆盖（Playwright E2E 使用独立端口）。
const proxyTarget = process.env.VITE_API_PROXY || 'http://127.0.0.1:13579';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    host: '127.0.0.1',
    watch: {
      // 原生工程与构建产物不参与热更新（避免 Android 构建期间触发页面 reload）。
      ignored: ['**/android/**', '**/dist/**'],
    },
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: false,
      },
    },
  },
  preview: {
    port: 4173,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
  },
});
