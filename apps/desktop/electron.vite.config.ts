import { resolve } from 'path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@agpet/core'] })],
    resolve: {
      alias: {
        '@agpet/core': resolve('../../packages/core/src/index.ts')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@agpet/core'] })],
    resolve: {
      alias: {
        '@agpet/core': resolve('../../packages/core/src/index.ts')
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@agpet/core': resolve('../../packages/core/src/index.ts')
      }
    },
    plugins: [react()]
  }
});
