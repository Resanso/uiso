import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@shared': path.resolve('shared') } },
  test: { include: ['tests/unit/**/*.test.js'], environment: 'node' },
});
