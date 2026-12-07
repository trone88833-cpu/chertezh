// Проверка «свой приказ и свой цех в одном файле»: копирует примеры src/custom/examples/*.ts в src/custom/,
// ждёт, пока запущенный npm run dev подхватит их, запускает миссию текстом с приказом «подпрыгни» и смотрит,
// что машина взлетела, а на схеме есть цех «Радар». Копии потом убирает.
//   node tools/test-custom.mjs [--shots]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5190/';
const copies = ['hop.ts', 'radar.ts'].map((f) => [join('src/custom/examples', f), join('src/custom', `_test_${f}`)]);
for (const [a, b] of copies) copyFileSync(a, b);
let bad = 0;
const browser = await launchChrome(chromium);
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.waitForTimeout(1500); // сервер подхватывает новые файлы
  await page.goto(BASE + '?editor=1&stage=2', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const res = await page.evaluate(async () => {
    const a = window.__app;
    const { textToMission } = await import('/src/core/missiontext.ts');
    const { CUSTOM_WORKSHOPS } = await import('/src/core/custom.ts');
    const m = textToMission('поставь_машину("седан", "у дома")\nподпрыгни("седан")', 2);
    a.setTempo('real');
    a.runScript('Прыжок', m.cubes);
    let maxY = 0;
    const y0 = () => a.findCar('седан')?.root.position.y ?? 0;
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, 25));
      maxY = Math.max(maxY, y0());
    }
    return { errors: m.errors, cubes: m.cubes.map((c) => c.cmd), workshops: CUSTOM_WORKSHOPS.map((w) => w.id), maxY, rest: y0() };
  });
  const ok1 = !res.errors.length && res.cubes.join() === 'spawn_car,hop';
  const ok2 = res.maxY - res.rest > 0.4;
  const ok3 = res.workshops.includes('radar');
  bad += [ok1, ok2, ok3, !errs.length].filter((x) => !x).length;
  console.log(`${ok1 ? '✓' : '✗'} миссия текстом со своим приказом разобрана: ${res.cubes.join(' → ')}`);
  console.log(`${ok2 ? '✓' : '✗'} машина подпрыгнула: выше на ${(res.maxY - res.rest).toFixed(2)} м`);
  console.log(`${ok3 ? '✓' : '✗'} свой цех на месте: ${res.workshops.join(', ')}`);
  console.log(`${errs.length ? '✗' : '✓'} ошибок на странице: ${errs.length} ${errs.slice(0, 2).join(' | ')}`);
  if (process.argv.includes('--shots')) {
    await page.evaluate(() => window.__app.shell.setTab('systems'));
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'reports/tg/custom-radar.png' });
  }
} finally {
  await browser.close();
  for (const [, b] of copies) rmSync(b, { force: true });
}
console.log(bad ? `итог: ${bad} проверок не прошли` : 'итог: всё прошло');
process.exit(bad ? 1 : 0);
