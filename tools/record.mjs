// Покадровая запись сцены движка без потерь.
// Открывает движок в фоновом Chrome (установленном на компьютере — ничего не качается),
// время идёт строго по 1/fps на кадр, каждый кадр сохраняется в PNG, потом ffmpeg собирает видео.
//
// Примеры:
//   node tools/record.mjs --scene s1-pingpong                       # 1920×1080, 60 к/с, вся сцена
//   node tools/record.mjs --scene s1-pingpong --scale 2              # 3840×2160 (4K)
//   node tools/record.mjs --scene s1-pingpong --still 2,5.5,9        # только кадры на этих секундах
//   node tools/record.mjs --scene s0-empty --from 3 --to 6           # кусок сцены
//   node tools/record.mjs --scene s1-pingpong --transparent --layers world,wires   # прозрачный фон, только мир и провода
//   node tools/record.mjs --scene s1-pingpong --ui                   # вместе с интерфейсом
//   node tools/record.mjs --scene s1-pingpong --bar                  # чистая картинка + полоска 33 мс
//   node tools/record.mjs ... --mp4                                  # собрать видео (прозрачное — в .mov ProRes 4444)
//
// Нужен запущенный движок (npm run dev → http://127.0.0.1:5190). Долгие записи — только после «да».
import { chromium } from 'playwright-core';
import { mkdirSync, existsSync, statSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf('--' + k);
  if (i < 0) return d;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const scene = opt('scene');
if (!scene) {
  console.error('нужно --scene <id>');
  process.exit(1);
}
const fps = Number(opt('fps', 60));
const w = Number(opt('w', 1920));
const h = Number(opt('h', 1080));
const scale = Number(opt('scale', 1));
const transparent = !!opt('transparent', false);
const ui = !!opt('ui', false);
const bar = !!opt('bar', false);
const url = opt('url', 'http://127.0.0.1:5190/');
const layersArg = opt('layers', null);
const stills = opt('still', null);
const from = Number(opt('from', 0));
const to = opt('to', null);
const mp4 = !!opt('mp4', false);
const jpg = !!opt('jpg', false); // лёгкие кадры для превью (не для монтажа)
const cleanFrames = !!opt('clean', false); // удалить кадры после сборки видео
const ext = jpg && !transparent ? 'jpg' : 'png';
const out = resolve(opt('out', join('_records', `${scene}${stills ? '-stills' : ''}${scale > 1 ? '-4k' : ''}${transparent ? '-alpha' : ''}`)));
mkdirSync(out, { recursive: true });

const chromePaths = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = chromePaths.find((p) => existsSync(p));
const browser = await chromium.launch({
  executablePath,
  headless: true,
  // без флагов отключения вертикальной синхронизации: с ними замер кадра в полоске 33 мс искажается
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
page.on('console', (m) => m.type() === 'error' && console.error('[страница]', m.text()));
page.on('pageerror', (e) => console.error('[страница]', e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'rec=1', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
const gpu = await page.evaluate(() => {
  const gl = window.__app.view.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?';
});
console.log('видеокарта:', gpu);

const layers = layersArg
  ? Object.fromEntries(['world', 'wires', 'board', 'labels', 'grid'].map((k) => [k, String(layersArg).split(',').includes(k)]))
  : undefined;
const info = await page.evaluate(
  (o) => window.__app.recordBegin(o),
  { scene, fps, w, h, scale, transparent, layers, ui, bar },
);
const total = info.frames;
const f0 = Math.round(from * fps);
const f1 = to ? Math.min(total, Math.round(Number(to) * fps)) : total;
const shotAt = stills ? String(stills).split(',').map((s) => Math.round(Number(s) * fps)) : null;
const last = shotAt ? Math.max(...shotAt) : f1 - 1;
console.log(`сцена ${scene}: ${total} кадров при ${fps} к/с; пишу ${shotAt ? 'кадры ' + shotAt.join(', ') : `${f0}…${f1 - 1}`} в ${out}`);
const t0 = Date.now();
let saved = 0;
// кадры, которые сохраняем (и 40 кадров перед ними), идут «как на экране» — с показом через requestAnimationFrame:
// иначе видеокарта не успевает показывать кадры и замер в полоске 33 мс раздувается
const near = (i) => (shotAt ? shotAt.some((s) => i <= s && i > s - 40) : i >= f0 - 40 && i < f1);
for (let i = 0; i <= last; i++) {
  if (near(i)) await page.evaluate((f) => new Promise((r) => requestAnimationFrame(() => { window.__app.recordFrame(f); r(); })), fps);
  else await page.evaluate((f) => window.__app.recordFrame(f), fps);
  const want = shotAt ? shotAt.includes(i) : i >= f0 && i < f1;
  if (!want) continue;
  const name = shotAt ? `still_${(i / fps).toFixed(2).replace('.', '_')}s.${ext}` : `frame_${String(i - f0).padStart(5, '0')}.${ext}`;
  await page.screenshot(ext === 'jpg' ? { path: join(out, name), type: 'jpeg', quality: 92 } : { path: join(out, name), omitBackground: transparent, type: 'png' });
  saved++;
  if (saved % 60 === 0) console.log(`  ${saved} кадров, ${((Date.now() - t0) / 1000).toFixed(0)} с`);
}
await browser.close();
console.log(`готово: ${saved} PNG за ${((Date.now() - t0) / 1000).toFixed(1)} с`);

if (mp4 && !shotAt) {
  const files = readdirSync(out).filter((f) => f.startsWith('frame_'));
  const bytes = files.reduce((s, f) => s + statSync(join(out, f)).size, 0);
  console.log(`PNG на диске: ${(bytes / 1e6).toFixed(0)} МБ`);
  const video = transparent ? `${out}.mov` : `${out}.mp4`;
  const enc = transparent
    ? ['-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le']
    : ['-c:v', 'libx264', '-crf', String(opt('crf', 14)), '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(out, `frame_%05d.${ext}`), ...enc, video], { stdio: 'inherit' });
  console.log(r.status === 0 ? `видео: ${video}` : 'ffmpeg упал');
  if (r.status === 0 && cleanFrames) {
    for (const f of readdirSync(out)) if (f.startsWith('frame_')) rmSync(join(out, f));
    console.log('кадры удалены');
  }
}
