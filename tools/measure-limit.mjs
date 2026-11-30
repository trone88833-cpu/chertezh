// Замер предела (этап 8): сцена s8-crowd — людей добавляют по 10, пока такт не перестанет помещаться
// в 33,3 мс. Два прогона: ПК (1920×1080) и телефон в эмуляции Chrome (390×844, плотность 3,
// процессор медленнее в 4 раза, лёгкий режим движка). Кадры идут через requestAnimationFrame —
// как на экране, чтобы замер не раздувался.
//   node tools/measure-limit.mjs [--only pc|phone]
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const url = 'http://127.0.0.1:5190/?rec=1';
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
mkdirSync('reports', { recursive: true });
// прошлые замеры другого устройства сохраняем
const out = existsSync(join('reports', 'stage8-limit.json')) ? JSON.parse(readFileSync(join('reports', 'stage8-limit.json'), 'utf8')) : {};

for (const dev of ['pc', 'phone']) {
  if (only && only !== dev) continue;
  const ctx =
    dev === 'pc'
      ? await browser.newContext({ viewport: { width: 1920, height: 1080 } })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[страница]', e.message));
  if (dev === 'phone') {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await page.evaluate(() => {
    const a = window.__app;
    a.playScene('s8-crowd');
    a.recording = true;
    a.shell.setTab('limit');
  });
  const t0 = Date.now();
  // до 90 с сцены по 1/30 с; останавливаемся, когда скрипт закончил
  for (let i = 0; i < 2700; i++) {
    const done = await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => {
            const a = window.__app;
            a.frame(1 / 30);
            r(!a.runner.active && a.director.t > 2);
          }),
        ),
    );
    if (done) break;
    if (i % 300 === 0) console.log(`  ${dev}: ${i} кадров, ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  }
  const res = await page.evaluate(() => {
    const a = window.__app;
    a.recording = false;
    a.frame(0);
    const L = a.limitView;
    return { device: L.device, overflowAt: L.overflowAt, samples: L.samples.map((s) => ({ n: s.n, total: +s.total.toFixed(2), ms: Object.fromEntries(Object.entries(s.ms).map(([k, v]) => [k, +v.toFixed(2)])) })) };
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join('reports', `stage8-limit-${dev}.png`) });
  out[dev] = res;
  console.log(`${dev}: ${res.device} · переполнение на ${res.overflowAt} людях · точек ${res.samples.length} · ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  await ctx.close();
}
await browser.close();
writeFileSync(join('reports', 'stage8-limit.json'), JSON.stringify(out, null, 1));
console.log('записано: reports/stage8-limit.json');
