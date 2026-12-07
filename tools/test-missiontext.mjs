// Проверка миссий текстом в браузере (через запущенный npm run dev):
//   • каждая готовая миссия: кубики → текст → кубики даёт то же самое;
//   • ошибки — понятные, со строкой и местом;
//   • чужой код не выполняется: eval, alert, __proto__, обращения к window — только ошибки разбора.
//   node tools/test-missiontext.mjs
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { existsSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5190/';
const browser = await launchChrome(chromium);
const page = await browser.newPage();
await page.goto(BASE + '?editor=1&stage=8', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });

const res = await page.evaluate(async () => {
  const mt = await import('/src/core/missiontext.ts');
  const { PRESETS } = await import('/src/core/commands.ts');
  const out = { round: [], errors: [], safety: [] };
  for (const p of PRESETS) {
    const text = mt.missionToText(p.cubes, p.name);
    const r = mt.textToMission(text);
    out.round.push({ name: p.name, ok: !r.errors.length && JSON.stringify(r.cubes) === JSON.stringify(p.cubes) && r.name === p.name, errors: r.errors });
  }
  const cases = [
    ['поставь_машину("седан", "у дома")', 0],
    ['поставь_машину("седан" "у дома")', 1],
    ['поставь_машину("сидан", "у дома")', 1],
    ['поставь_машинку("седан", "у дома")', 1],
    ['поставь_машину("седан", "у дома"', 1],
    ['поставь_машину(седан)', 1],
    ['подожди(2)', 0],
    ['подожди(секунд: "3")', 0],
    ['// название: проба\nпосади(за_руль: "водитель")', 0],
    ['поставь_машину("седан", "у дома") подожди("1")', 1],
  ];
  for (const [src, want] of cases) {
    const r = mt.textToMission(src.replace('"водитель"', '"' + (mt.commandList().find((c) => c.name === 'посади')?.args[0].options[0] ?? '') + '"'));
    out.errors.push({ src, want, got: r.errors.length, first: r.errors[0] ? `строка ${r.errors[0].line}, место ${r.errors[0].col}: ${r.errors[0].text}` : '' });
  }
  window.__pwned = 0;
  const evil = ['alert(1)', 'eval("window.__pwned=1")', '__proto__("x")', 'constructor("return this")()', 'window.__pwned = 1', '"); window.__pwned=1; ("', 'поставь_машину("седан", "у дома"); window.__pwned=1', 'import("x")', '<script>window.__pwned=1</script>'];
  for (const src of evil) {
    const r = mt.textToMission(src);
    out.safety.push({ src, cubes: r.cubes.length, errors: r.errors.length });
  }
  out.pwned = window.__pwned;
  return out;
});
// через интерфейс: название миссии с разметкой — после «Текст → Кубики» оно видно как текст и ничего не выполняет
await page.evaluate(() => (window.__pwned = 0));
await page.evaluate(() => window.__app.shell.setTab('script'));
await page.getByRole('button', { name: 'Текст', exact: true }).first().click();
await page.fill('textarea.sp-area', ['миссия "<img src=x onerror=window.__pwned=1>"', 'подожди(1)'].join('\n'));
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Кубики', exact: true }).first().click();
await page.waitForTimeout(800);
const ui = await page.evaluate(() => ({ pwned: window.__pwned, name: document.querySelector('.sp-name b')?.textContent ?? '', imgs: document.querySelectorAll('.sp-name img').length }));
await browser.close();

let bad = 0;
const uiOk = !ui.pwned && !ui.imgs && ui.name.includes('<img');
if (!uiOk) bad++;
console.log(`${uiOk ? '✓' : '✗'} название миссии с разметкой показано как текст: «${ui.name}»`);
for (const r of res.round) {
  if (!r.ok) bad++;
  console.log(`${r.ok ? '✓' : '✗'} туда-обратно: «${r.name}»${r.ok ? '' : ' ' + JSON.stringify(r.errors[0])}`);
}
for (const e of res.errors) {
  const ok = e.want === 0 ? e.got === 0 : e.got > 0;
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} ${JSON.stringify(e.src)} → ${e.got ? e.first : 'без ошибок'}`);
}
for (const s of res.safety) {
  const ok = s.errors > 0 && s.cubes <= 1;
  if (!ok) bad++;
  console.log(`${ok ? '✓' : '✗'} чужой код ${JSON.stringify(s.src)} → ошибок ${s.errors}, приказов ${s.cubes}`);
}
if (res.pwned) bad++;
console.log(res.pwned ? '✗ чужой код выполнился!' : '✓ чужой код не выполнился ни разу');
console.log(bad ? `итог: ${bad} проверок не прошли` : 'итог: всё прошло');
process.exit(bad ? 1 : 0);
