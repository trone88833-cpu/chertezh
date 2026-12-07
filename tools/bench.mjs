// Бенчмарк из консоли: «сколько людей потянет твой компьютер».
//   npm run bench              (сам поднимает движок, ничего запускать заранее не нужно)
//   npm run bench -- --light   то же в лёгком режиме, как на телефоне
//   npm run bench -- --show    с окном браузера (видно, как в квартал заходят люди)
// Как в главе 8: в квартал по 10 заходят люди, кадр считается кадр за кадром; как только такт + кадр
// перестали помещаться в 33,3 мс (две секунды подряд), — стоп. Результат — сколько уместилось.
// Нужен Google Chrome (или путь к Chrome/Chromium в переменной CHROME_PATH).
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { createServer } from 'vite';

const light = process.argv.includes('--light');
const show = process.argv.includes('--show');
const PORT = 5197;

const server = await createServer({ server: { port: PORT, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? `http://127.0.0.1:${PORT}/`;

let browser;
try {
  browser = await launchChrome(chromium, { headless: !show });
} catch {
  await server.close();
  process.exit(1);
}

console.log(`ЧЕРТЁЖ · бенчмарк${light ? ' (лёгкий режим, как на телефоне)' : ''} — в квартал по 10 заходят люди, пока кадр помещается в 33,3 мс…`);
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.error('[страница]', e.message));
await page.goto(url + '?rec=1' + (light ? '&light=1' : ''), { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
await page.evaluate(() => {
  const a = window.__app;
  a.playScene('s8-crowd');
  a.recording = true;
  a.shell.setTab('limit');
});
const t0 = Date.now();
let last = -1;
for (let i = 0; i < 2700; i++) {
  const st = await page.evaluate(
    () =>
      new Promise((r) =>
        requestAnimationFrame(() => {
          const a = window.__app;
          a.frame(1 / 30);
          r({ done: !a.runner.active && a.director.t > 2, n: a.crowd?.people.length ?? 0 });
        }),
      ),
  );
  if (st.n !== last) {
    last = st.n;
    process.stdout.write(`\r  людей в квартале: ${st.n}   `);
  }
  if (st.done) break;
}
process.stdout.write('\n');
const r = await page.evaluate(() => {
  const a = window.__app;
  a.recording = false;
  const L = a.limitView;
  const S = L.samples;
  const over = L.overflowAt;
  const fitN = over ? Math.max(0, ...S.filter((s) => s.n < over).map((s) => s.n)) : (a.crowd?.people.length ?? 0);
  const fit = S.filter((s) => s.n <= fitN).pop() ?? S[S.length - 1];
  const RU = { scripts: 'скрипты', loader: 'загрузчик', physics: 'физика', anim: 'анимация', sound: 'звук', render: 'кадр' };
  const top = fit ? Object.entries(fit.ms).sort((x, y) => y[1] - x[1])[0] : ['render', 0];
  return { n: fitN, over, total: fit?.total ?? 0, top: RU[top[0]], topMs: top[1], device: L.device.replace(/\s*\(0x[0-9A-Fa-f]+\)?\s*/g, ' ').trim(), samples: S.map((s) => [s.n, +s.total.toFixed(1)]) };
});
await browser.close();
await server.close();

const ua = (await import('node:os')).cpus()[0]?.model?.trim() ?? '';
const f = (x) => x.toFixed(1).replace('.', ',');
console.log('');
console.log(`  Твой компьютер потянул ${r.n} человек.${r.over ? ` При ${r.over} кадр уже не помещается в 33 мс.` : ''}`);
console.log(`  Такт с кадром при ${r.n} людях: ${f(r.total)} мс из 33,3. Больше всего съел цех «${r.top}»: ${f(r.topMs)} мс.`);
console.log(`  Как росло время такта: ${r.samples.map(([n, ms]) => `${n} → ${f(ms)}`).join(' · ')} мс`);
console.log(`  Устройство: ${r.device}${ua ? ` · ${ua}` : ''} · ${((Date.now() - t0) / 1000).toFixed(0)} с`);
console.log('');
console.log('  Поделиться — скопируйте строку в Telegram-канал (ссылка — в начале README):');
console.log(`  ЧЕРТЁЖ bench${light ? ' (лёгкий)' : ''}: ${r.n} человек · такт ${f(r.total)} мс · больше всего «${r.top}» · ${r.device}${ua ? ` · ${ua}` : ''}`);
console.log('  Результат примерный: он зависит от нагрева, питания, браузера и других открытых программ.');
