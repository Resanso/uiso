// Build the UI bundle once, before the per-file servers start (they would otherwise race to build it).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export default async function () {
  await build({ root: path.join(ROOT, 'web'), configFile: path.join(ROOT, 'vite.config.js'), logLevel: 'warn', build: { outDir: path.join(ROOT, '.build/web'), assetsDir: '_app', emptyOutDir: true, sourcemap: true, chunkSizeWarningLimit: 4000 } });
}
