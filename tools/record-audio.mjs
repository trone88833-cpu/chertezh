// Звук сцены в файл: движок играет сцену такт за тактом, звуковой цех пишет в «офлайновый» звук
// браузера (быстрее реального времени, без пропусков), на выходе — WAV 48 кГц стерео и сжатая копия.
//   node tools/record-audio.mjs --scene s4-engine [--sec 20] [--out _records/s4-engine.wav]
// Нужен запущенный движок (npm run dev → http://127.0.0.1:5190).
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
const sec = Number(opt('sec', 600));
// --solo мир|машины|шаги|удары — только одна шина (проверка сведения)
const solo = opt('solo', null);
const url = opt('url', 'http://127.0.0.1:5190/');
const out = resolve(opt('out', join('_records', `${scene}-sound${opt('solo', null) ? '-' + opt('solo') : ''}.wav`)));
mkdirSync(dirname(out), { recursive: true });

const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => m.type() === 'error' && console.error('[страница]', m.text()));
page.on('pageerror', (e) => console.error('[страница]', e.message));
await page.goto(url + (url.includes('?') ? '&' : '?') + 'rec=1', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
const t0 = Date.now();
const r = await page.evaluate(([s, n, so]) => window.__app.renderAudio(s, n, 48000, so), [scene, sec, solo]);
await browser.close();

const pcm = Buffer.from(r.b64, 'base64');
const head = Buffer.alloc(44);
head.write('RIFF', 0);
head.writeUInt32LE(36 + pcm.length, 4);
head.write('WAVE', 8);
head.write('fmt ', 12);
head.writeUInt32LE(16, 16);
head.writeUInt16LE(1, 20);
head.writeUInt16LE(2, 22);
head.writeUInt32LE(r.sr, 24);
head.writeUInt32LE(r.sr * 4, 28);
head.writeUInt16LE(4, 32);
head.writeUInt16LE(16, 34);
head.write('data', 36);
head.writeUInt32LE(pcm.length, 40);
writeFileSync(out, Buffer.concat([head, pcm]));
const seconds = pcm.length / 4 / r.sr;
console.log(`звук сцены ${scene}: ${seconds.toFixed(1)} с за ${((Date.now() - t0) / 1000).toFixed(1)} с · пик ${r.peakDb.toFixed(1)} дБ · средняя громкость ${r.rmsDb.toFixed(1)} дБ`);
console.log('файл:', out);
const m4a = out.replace(/\.wav$/, '.m4a');
const enc = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-c:a', 'aac', '-b:a', '192k', m4a], { stdio: 'inherit' });
if (enc.status === 0) console.log('сжатая копия:', m4a);
