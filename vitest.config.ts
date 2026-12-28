import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      environmentMatchGlobs: [['src/**', 'happy-dom']],
      setupFiles: ['src/__tests__/setup.ts'],
    },
  })
);
