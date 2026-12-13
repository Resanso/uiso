import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: path.resolve('web'),
  plugins: [react()],
  resolve: { alias: { '@shared': path.resolve('shared') } },
  server: { fs: { allow: [path.resolve('.')] } },
});
