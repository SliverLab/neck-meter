import { defineConfig } from 'vite';

export default defineConfig({
  // 本地静态服务器 / 直接部署到子路径都可用；不要用 file:// 打开
  base: './',
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
  build: {
    target: 'es2022',
  },
});
