import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { vitePwaPlugin } from './scripts/vitePwaPlugin.mjs';

export default defineConfig({
  plugins: [react(), tailwindcss(), vitePwaPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5175,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5176',
        ws: true,
      },
    },
  },
});
