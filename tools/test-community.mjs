// Проверка «Миссий от зрителей» (запущенный npm run dev): каждая миссия из missions/*.txt разбирается без
// ошибок и доигрывается до конца; на первом экране есть раздел, миссия из него открывается в мастерской.
//   node tools/test-community.mjs [--shots]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { rmSync, writeFileSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5190/';
// поддельная миссия от «зрителя» с разметкой в названии, авторе и описании — она должна показаться текстом
const EVIL = 'missions/_test_evil.txt';
writeFileSync(EVIL, ['// название: <img src=x onerror=window.__pwned=1>', '// автор: <script>window.__pwned=2</script>', '// этап: 2', '// описание: <b onmouseover=window.__pwned=3>наведи</b>', 'подожди(1)', ''].join('\n'));
await new Promise((r) => setTimeout(r, 1500));
const browser = await launchChrome(chromium);
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
let bad = 0;
// поддельная миссия: список, мастерская, панель скрипта — нигде не выполняется
await page.evaluate(() => (window.__pwned = 0));
await page.evaluate(() => window.__viewer.debugGoto('community'));
await page.waitForSelector('.vw-cm', { timeout: 10000 });
const evilRow = page.locator('.vw-cm', { hasText: '<img' });
const seen = await evilRow.count();
if (seen) {
  await evilRow.first().hover();
  await evilRow.first().click();
  await page.waitForTimeout(1500);
}
const evil = await page.evaluate(() => ({ pwned: window.__pwned, imgs: document.querySelectorAll('.vw-cm img, .sp-name img, .vw-toast img').length, scripts: document.querySelectorAll('.vw-cm script').length }));
const evilOk = seen === 1 && !evil.pwned && !evil.imgs && !evil.scripts;
if (!evilOk) bad++;
console.log(`${evilOk ? '✓' : '✗'} миссия с разметкой в названии, авторе и описании показана текстом и ничего не выполнила`);
rmSync(EVIL, { force: true });
await new Promise((r) => setTimeout(r, 1500));
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });

const list = await page.evaluate(async () => (await import('/src/viewer/community.ts')).communityMissions().map((m) => ({ file: m.file, name: m.name, stage: m.stage, n: m.cubes.length, errors: m.errors })));
for (const m of list) {
  if (m.errors.length) bad++;
  console.log(`${m.errors.length ? '✗' : '✓'} ${m.file}: «${m.name}», этап ${m.stage}, приказов ${m.n}${m.errors.length ? ' — ' + m.errors.join('; ') : ''}`);
}

// раздел на первом экране → список → мастерская
await page.getByRole('button', { name: /Миссии от зрителей/ }).first().click();
await page.waitForSelector('.vw-cm', { timeout: 10000 });
const rows = await page.locator('.vw-cm').count();
if (process.argv.includes('--shots')) await page.screenshot({ path: 'reports/tg/community-list.png' });
const okList = rows === list.filter((m) => !m.errors.length).length;
if (!okList) bad++;
console.log(`${okList ? '✓' : '✗'} в разделе миссий: ${rows}`);

// каждую миссию — до конца
for (let i = 0; i < rows; i++) {
  await page.evaluate(() => window.__viewer.debugGoto('community'));
  await page.waitForSelector('.vw-cm', { timeout: 10000 });
  const name = (await page.locator('.vw-cm b').nth(i).innerText()).trim();
  await page.locator('.vw-cm').nth(i).click();
  await page.waitForTimeout(1200);
  const toast = await page.locator('.vw-toast').innerText().catch(() => '');
  await page.getByRole('button', { name: '▶ Запустить', exact: true }).first().click();
  const t0 = Date.now();
  let st = '';
  while (Date.now() - t0 < 120000) {
    st = await page.evaluate((n) => window.__app.runner.scripts.find((s) => s.name === n)?.state ?? 'нет', name);
    if (st === 'done') break;
    await page.waitForTimeout(500);
  }
  const fails = await page.evaluate((n) => (window.__app.runner.scripts.find((s) => s.name === n)?.cubes ?? []).filter((c) => c.status === 'fail' || c.status === 'skip').length, name);
  const ok = st === 'done' && !fails && toast.includes(name);
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} «${name}»: ${st === 'done' ? `доиграна за ${((Date.now() - t0) / 1000).toFixed(1)} с` : 'не доиграна'}${fails ? `, сбоев ${fails}` : ''}`);
  if (process.argv.includes('--shots') && i === 0) await page.screenshot({ path: 'reports/tg/community-workshop.png' });
}
await browser.close();
if (errs.length) bad++;
console.log(`${errs.length ? '✗' : '✓'} ошибок на странице: ${errs.length} ${errs.slice(0, 2).join(' | ')}`);
console.log(bad ? `итог: ${bad} проверок не прошли` : 'итог: всё прошло');
process.exit(bad ? 1 : 0);
