import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.reliangpk.app',
  appName: '热量PK',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
  server: {
    // 原生端使用 https://localhost 作为本地源；用户填写的自建服务器可为 http://<局域网IP>:8787（manifest 已允许 cleartext）
    androidScheme: 'https',
  },
  plugins: {
    Camera: {
      // 权限文案在 AndroidManifest/strings 中配置
    },
  },
};

export default config;
