// Records the entrance animation of an exported HTML file to MP4 + GIF (and a frame strip).
// Usage: node scripts/record-animation.js <file.html> <outBase> [width] [height] [ms]
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [file, outBase, w = '1440', h = '900', ms = '2200'] = process.argv.slice(2);
const dir = fs.mkdtempSync(path.join(path.dirname(outBase), '.rec-'));
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, recordVideo: { dir, size: { width: +w, height: +h } } });
const p = await ctx.newPage();
// load fonts/images first, then reload so the animation plays with everything cached
await p.goto('file://' + path.resolve(file), { waitUntil: 'networkidle' });
await p.waitForTimeout(400);
const t0 = Date.now();
await p.reload({ waitUntil: 'load' });
const frames = [];
for (const t of [0, 150, 300, 450, 600, 800, 1100, 1500]) {
  const wait = t - (Date.now() - t0);
  if (wait > 0) await p.waitForTimeout(wait);
  const f = `${outBase}-frame-${String(t).padStart(4, '0')}.png`;
  await p.screenshot({ path: f });
  frames.push(f);
}
await p.waitForTimeout(Math.max(0, +ms - (Date.now() - t0)));
const video = await p.video().path();
await ctx.close();
await b.close();
const mp4 = `${outBase}.mp4`;
const gif = `${outBase}.gif`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4]);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', 'fps=20,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', gif]);
// frame strip
const strip = `${outBase}-strip.png`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...frames.flatMap((f) => ['-i', f]), '-filter_complex', frames.map((_, i) => `[${i}]scale=480:-1[s${i}]`).join(';') + ';' + frames.map((_, i) => `[s${i}]`).join('') + `hstack=inputs=${frames.length}`, strip]);
frames.forEach((f) => fs.unlinkSync(f));
fs.rmSync(dir, { recursive: true, force: true });
console.log(JSON.stringify({ mp4, gif, strip }));
