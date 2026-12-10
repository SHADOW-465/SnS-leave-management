import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
      '/healthz': { target: 'http://127.0.0.1:3000', changeOrigin: false },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Libraries change rarely; their own chunk stays cached across app releases.
        manualChunks: (id) =>
          id.includes('node_modules') && /react|scheduler|tanstack|react-router/.test(id)
            ? 'vendor'
            : undefined,
      },
    },
  },
  preview: { port: 5173 },
});
