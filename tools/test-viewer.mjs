// Проверка слоя для зрителя в фоновом Chrome: робот проходит «Первую неделю на студии» — нажимает те же
// кнопки, что человек, ждёт, пока движок сам засчитает тикет, — и снимает экраны.
//   node tools/test-viewer.mjs [--phone] [--slow] [--only id,id] [--shots]
// --slow — процессор в 4 раза медленнее (слабый телефон; видеокарта всё равно ПК)
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';

/** адрес движка; другой — переменной BASE_URL (например, открытая копия на другом порту) */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5190/';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const phone = process.argv.includes('--phone');
const shots = process.argv.includes('--shots');
const slow = process.argv.includes('--slow');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const outDir = join('reports', 'tg');
mkdirSync(outDir, { recursive: true });
const browser = await launchChrome(chromium);
const ctx = phone ? await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }) : await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
if (slow) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && errors.push(m.text()));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
const dev = (phone ? 'phone' : 'pc') + (slow ? '-slow' : '');
const shot = async (name) => {
  if (!shots) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(outDir, `${dev}-${name}.png`) });
};
const click = async (name) => page.getByRole('button', { name, exact: true }).first().click({ timeout: 15000 });
const waitDone = async (ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const c = await page.evaluate(() => window.__viewer.current.completed);
    if (c) return (Date.now() - t0) / 1000;
    await page.waitForTimeout(250);
  }
  return null;
};
const cardReady = async () => page.waitForSelector('.vw-card .vw-ticket', { timeout: 30000 });

await shot('01-home');
const steps = {
  ball: async () => click('Подать мяч'),
  car: async () => click('Поставь машину'),
  disk: async () => (await page.locator('.vw-chip', { hasText: /^20$/ }).click(), click('Поставь купе')),
  kitten: async () => (await page.locator('.vw-chip', { hasText: '4 кг' }).click(), click('Седан — в купе')),
  name: async () => (await page.fill('.vw-in', 'Аня'), click('Узнать число')),
  mission: async () => {
    await shot('03-mission-shuffled');
    await page.evaluate(() => {
      const f = window.__viewer.current.f;
      const order = ['load_pose', 'seat_peds', 'engine_sound', 'give_item', 'audio_scene', 'drive_window', 'play_destruction', 'portal_broken', 'shake'];
      f.cubes.sort((a, b) => order.indexOf(a.cmd) - order.indexOf(b.cmd));
    });
    await click('Запустить миссию');
  },
  angry: async () => click('Погазовать злым мотором'),
  noangry: async () => {
    await page.evaluate(() => {
      const f = window.__viewer.current.f;
      f.cubes = f.cubes.filter((c) => c.cmd !== 'engine_sound');
    });
    await click('Запустить миссию');
  },
  dog: async () => (await shot('04-dog-cut'), page.getByRole('button', { name: '+ собаки' }).click()),
  silent: async () => page.evaluate(() => window.__app.engine.emit({ type: 'custom', name: 'soundPick', data: { live: false } })),
  sign: async () => click('Камеру к вывеске'),
  radio: async () => click('Позвонить напарнику'),
  reflect: async () => (phone ? click('Понятно') : click('Включить лучи')),
  fog: async () => page.locator('.vw-chip', { hasText: /^выкл$/ }).click(),
  owl: async () => page.locator('.vw-chip', { hasText: /^ночь$/ }).click(),
  push: async () => click('Толкнуть слабо'),
  tall: async () => click('Сесть без подгонки'),
  phone: async () => click(phone ? 'Проверить телефон' : 'Проверить компьютер'),
  release: async () => click('Выпустить игру'),
};
const limits = { ball: 25, car: 40, disk: 40, kitten: 40, name: 8, mission: 90, angry: 40, noangry: 90, dog: 60, silent: 8, sign: 90, radio: 60, reflect: 10, fog: 10, owl: 60, push: 15, tall: 15, phone: 120, release: 8 };
const results = [];
for (const id of Object.keys(steps)) {
  if (only && !only.includes(id)) continue;
  await page.evaluate((t) => window.__viewer.debugGoto('ticket:' + t), id);
  try {
    await cardReady();
    if (id === 'dog' || id === 'sign' || id === 'phone' || id === 'push') await page.waitForTimeout(600);
    await steps[id]();
    // на программной видеокарте (автопроверка GitHub) кадров мало и игровое время идёт медленнее — ждём дольше
    const slowGpu = process.env.CHROME_GPU === 'swiftshader' || (process.platform === 'linux' && process.env.CI);
    const t = await waitDone(limits[id] * 1000 * (slowGpu ? 4 : 1));
    results.push({ id, ok: t !== null, sec: t });
    console.log(`${t !== null ? '✓' : '✗'} ${id}${t !== null ? ` за ${t.toFixed(1)} с` : ` — не засчитан за ${limits[id]} с`}`);
    if (id === 'dog') await shot('05-dog-done');
    if (id === 'phone') await shot('06-phone-in-story');
    if (id === 'sign') await shot('07-sign');
    if (id === 'reflect') await shot('08-reflect');
  } catch (e) {
    results.push({ id, ok: false, err: String(e).slice(0, 200) });
    console.log(`✗ ${id}: ${String(e).slice(0, 200)}`);
  }
}
if (shots) {
  await page.waitForTimeout(3500);
  await shot('09-release');
  await page.evaluate(() => window.__viewer.debugGoto('tickets'));
  await shot('10-tickets');
  await page.evaluate(() => window.__viewer.debugGoto('workshop'));
  await page.waitForTimeout(1500);
  await shot('11-workshop');
  await page.evaluate(() => window.__viewer.debugGoto('phone'));
  await page.waitForTimeout(800);
  await click('Начать проверку');
  await page.waitForSelector('.vw-result', { timeout: 120000 });
  await shot('02-phone-result');
  await page.evaluate(() => window.__viewer.debugGoto('credits'));
  await shot('12-credits');
}
const prog = await page.evaluate(() => window.__viewer.progress);
await browser.close();
writeFileSync(join(outDir, `test-${dev}.json`), JSON.stringify({ results, errors, progress: prog }, null, 1));
console.log(`итог ${dev}: ${results.filter((r) => r.ok).length} из ${results.length}; ошибок на странице: ${errors.length}`);
if (errors.length) console.log(errors.slice(0, 8).join('\n'));
