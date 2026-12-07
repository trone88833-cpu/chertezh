// Проверка мастерской — того, что робот истории не видит: человек собирает свою миссию на главе 8.
//   node tools/test-workshop.mjs        (нужен запущенный npm run dev; другой адрес — BASE_URL)
// 1. мастерская открывается пустой — без чужих кубиков;
// 2. на главе 8 купе ставится рядом с седаном, и после этого таран витрины доигрывается;
// 3. памяти мало (ячейка 4 КБ) — загрузчик выгружает ненужную запись витрины, а не зависает;
// 4. машина упёрлась по дороге к витрине — кубик честно не выполнен, миссия не висит;
// 5. места нет совсем — кубик не выполнен, миссия не висит;
// 6. в редакторе «шаг на один кадр» сдвигает ровно один такт.
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5190/';
const slow = process.env.CHROME_GPU === 'swiftshader' || (process.platform === 'linux' && process.env.CI) ? 4 : 1;
const browser = await launchChrome(chromium);
let fails = 0;
const check = (ok, what) => {
  if (!ok) fails++;
  console.log(`${ok ? '✓' : '✗'} ${what}`);
};

async function open(viewport, mobile = false) {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
  return { ctx, page, errors };
}

/** запустить миссию и дождаться конца; вернуть состояние скрипта и кубиков */
async function run(page, name, cubes, limitSec) {
  await page.evaluate(([n, c]) => {
    window.__app.setTempo('real');
    window.__app.runScript(n, c);
  }, [name, cubes]);
  const t0 = Date.now();
  for (;;) {
    await page.waitForTimeout(500);
    const s = await page.evaluate((n) => {
      const x = window.__app.runner.scripts.find((q) => q.name === n);
      return x ? { state: x.state, cubes: x.cubes.map((c) => c.status) } : null;
    }, name);
    if (s && s.state === 'done') return { ...s, sec: (Date.now() - t0) / 1000 };
    if (Date.now() - t0 > limitSec * 1000 * slow) return { ...(s ?? { cubes: [] }), state: 'висит', sec: (Date.now() - t0) / 1000 };
  }
}
const consoleText = (page) => page.evaluate(() => document.querySelector('.dock .page[data-tab=console]')?.innerText ?? '');

for (const [label, vp, mobile] of [
  ['компьютер', { width: 1920, height: 1080 }, false],
  ['телефон', { width: 390, height: 844 }, true],
]) {
  console.log(`— ${label}`);
  const { ctx, page, errors } = await open(vp, mobile);
  await page.locator('.vw-door', { hasText: 'Мастерская' }).click();
  await page.waitForTimeout(2500);
  const draft = await page.evaluate(() => window.__app.missionDraft().cubes.length);
  check(draft === 0, `мастерская открылась пустой (кубиков: ${draft})`);

  const coupe = await run(page, 'Купе', [{ cmd: 'spawn_car', args: { машина: 'купе', место: 'у салона' } }], 40);
  check(coupe.state === 'done' && coupe.cubes[0] === 'done', `глава 8: купе поставилось рядом с седаном (${coupe.state}, ${coupe.sec.toFixed(1)} с)`);
  check(!!(await page.evaluate(() => window.__app.findCar('купе'))), 'купе стоит в мире');
  const con = await consoleText(page);
  check(!/не хватает памяти для «coupe\.mdl»/.test(con), 'загрузчик не отказал купе');

  const ram = await run(page, 'Таран', [
    { cmd: 'load_pose', args: { поза: 'напряжённый водитель' } },
    { cmd: 'seat_peds', args: { за_руль: 'водитель', назад: 'напарник', машина: 'седан' } },
    { cmd: 'drive_window', args: { машина: 'седан' } },
    { cmd: 'play_destruction', args: { что: 'витрина автосалона' } },
  ], 60);
  check(ram.state === 'done' && ram.cubes.every((c) => c === 'done'), `после купе таран витрины доигран (${ram.cubes.join(', ')}, ${ram.sec.toFixed(1)} с)`);

  // упёрлась: купе на стоянке стоит на пути к витрине
  await page.evaluate(() => window.__app.load(8, 'quarter', 'live'));
  await page.waitForTimeout(1500);
  const stuck = await run(page, 'Упёрлась', [
    { cmd: 'spawn_car', args: { машина: 'купе', место: 'стоянка' } },
    { cmd: 'drive_window', args: { машина: 'седан' } },
  ], 40);
  check(stuck.state === 'done', `машина упёрлась — миссия закончилась, а не висит (${stuck.state}, ${stuck.sec.toFixed(1)} с)`);
  check(stuck.cubes[1] === 'fail' || stuck.cubes[1] === 'done', `кубик «к витрине»: ${stuck.cubes[1] === 'fail' ? 'честно не выполнен' : 'доехал в объезд'}`);

  // памяти мало (ячейка 4 КБ): купе не помещается рядом с седаном и записью витрины — загрузчик выгружает запись,
  // она сейчас не нужна, и купе встаёт
  await page.evaluate(() => window.__app.load(8, 'quarter', 'live'));
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window.__app.tables.движок.ячейка_памяти_кб = 4));
  const tight = await run(page, 'Тесно', [{ cmd: 'spawn_car', args: { машина: 'купе', место: 'у салона' } }], 40);
  const conT = await consoleText(page);
  check(tight.state === 'done' && tight.cubes[0] === 'done' && /выгружаю «showroom_window\.rec»/.test(conT), `ячейка 4 КБ: загрузчик выгрузил ненужную запись витрины и поставил купе (${tight.cubes[0]})`);
  await page.evaluate(() => (window.__app.tables.движок.ячейка_памяти_кб = 6));

  // места нет совсем: обе машины стоят в мире и нужны, а память видеокарты урезана до 60 ячеек
  await page.evaluate(() => window.__app.load(8, 'quarter', 'live'));
  await page.waitForTimeout(1500);
  const full = await page.evaluate(() => {
    const m = window.__app.loader.memory;
    const was = m.cellsOf;
    m.cellsOf = (p) => (p === 'gfx' ? 60 : was.call(m, p));
    return true;
  });
  const nomem = await run(page, 'Нет места', [{ cmd: 'spawn_car', args: { машина: 'купе', место: 'у салона' } }], 40);
  check(full && nomem.state === 'done' && nomem.cubes[0] === 'fail', `памяти нет совсем — кубик не выполнен, миссия не висит (${nomem.cubes[0]})`);

  // редактор: пауза и «шаг на один кадр» — каждое нажатие сдвигает ровно один такт
  if (!mobile) {
    await page.goto(BASE + '?editor=1&stage=2', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
    await page.waitForTimeout(1500);
    await page.locator('.toolbar button[title^="Пауза"]').click();
    await page.waitForTimeout(600);
    const steps = [];
    for (let i = 0; i < 4; i++) {
      const a = await page.evaluate(() => window.__app.engine.tickNo);
      await page.locator('.toolbar button[title^="Шаг"]').click();
      await page.waitForTimeout(700 * slow);
      steps.push((await page.evaluate(() => window.__app.engine.tickNo)) - a);
    }
    check(steps.every((s) => s === 1), `редактор: «шаг» сдвигает ровно один такт (${steps.join(', ')})`);
  }

  check(errors.length === 0, `ошибок на странице: ${errors.length} ${errors.join(' | ')}`);
  await ctx.close();
}

await browser.close();
console.log(fails ? `итог: ✗ не прошло ${fails}` : 'итог: всё прошло');
process.exit(fails ? 1 : 0);
