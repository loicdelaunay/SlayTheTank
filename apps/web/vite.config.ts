import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En développement, l'API et le WebSocket sont relayés vers le serveur de jeu.
const target = process.env.AM_SERVER ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target, changeOrigin: false },
      '/ws': { target: target.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: {
    target: 'es2022',
    // « assets/ » est réservé aux images et musiques générées (public/assets) : le code va ailleurs.
    assetsDir: 'build',
    rollupOptions: {
      output: {
        manualChunks: (id: string) =>
          id.includes('node_modules') ? 'vendor' : id.includes('/packages/engine/') ? 'engine' : undefined,
      },
    },
  },
});
