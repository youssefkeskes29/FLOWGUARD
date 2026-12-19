import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.FLOWGUARD_API || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: API, changeOrigin: true },
      '/twin': { target: API, changeOrigin: true },
      '/ws': { target: API.replace(/^http/, 'ws'), ws: true, changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
});
