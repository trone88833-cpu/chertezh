// Проверка связки с Telegram без бота и без сети: страница открывается так, как её открывает Telegram
// (#tgWebAppData в адресе), а вместо настоящего telegram-web-app.js подкладывается подделка с той же
// поведением версий: на старой версии методы бросают WebAppMethodUnsupported. Все внешние запросы
// отрезаны — наружу ничего не уходит.
//   node tools/test-telegram.mjs
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

const fake = (V) => `(() => {
  const V = ${JSON.stringify(V)};
  const log = (window.__tglog = []);
  const num = (s) => s.split('.').map(Number);
  const at = (v) => { const a = num(V), b = num(v); for (let i = 0; i < 2; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true; };
  const need = (v, n) => { if (!at(v)) throw new Error('WebAppMethodUnsupported: ' + n); };
  const cloud = (window.__cloud = window.__cloudInit || {});
  window.Telegram = { WebApp: {
    version: V, isVersionAtLeast: at,
    initDataUnsafe: { user: { first_name: 'Тестовый' }, start_param: window.__startParam || '' },
    ready() { log.push('ready'); }, expand() { log.push('expand'); },
    setHeaderColor() { need('6.1', 'header'); log.push('header'); }, setBackgroundColor() { need('6.1', 'bg'); log.push('bg'); },
    disableVerticalSwipes() { need('7.7', 'swipes'); log.push('swipes'); },
    CloudStorage: {
      getItem(k, cb) { need('6.9', 'cloud'); log.push('cloud.get'); setTimeout(() => cb(null, cloud[k] ?? ''), 50); },
      setItem(k, v, cb) { need('6.9', 'cloud'); log.push('cloud.set'); cloud[k] = v; cb && cb(null, true); },
    },
    openTelegramLink(u) { if (!u.startsWith('https://t.me/')) throw new Error('bad link'); log.push('link ' + u); },
    BackButton: { f: null, show() { need('6.1', 'back'); log.push('back.show'); }, hide() { log.push('back.hide'); }, onClick(f) { this.f = f; }, offClick(f) { if (this.f === f) this.f = null; } },
    HapticFeedback: { notificationOccurred(t) { log.push('haptic ' + t); }, impactOccurred(t) { log.push('haptic ' + t); } },
  } };
})();`;

let fails = 0;
const check = (ok, what) => {
  if (!ok) fails++;
  console.log(`${ok ? '✓' : '✗'} ${what}`);
};

async function open(V, { cloudInit = null, startParam = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (u.startsWith('https://telegram.org/js/telegram-web-app.js')) return r.fulfill({ contentType: 'text/javascript', body: fake(V) });
    if (u.startsWith('http://127.0.0.1:5190/')) return r.continue();
    return r.abort();
  });
  await page.addInitScript(([c, s]) => ((window.__cloudInit = c), (window.__startParam = s)), [cloudInit, startParam]);
  await page.goto(`http://127.0.0.1:5190/#tgWebAppData=query_id%3Dtest&tgWebAppVersion=${V}&tgWebAppPlatform=android`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  return { ctx, page, errors };
}

// 1. Новая версия: облако, имя, «назад», «Поделиться»
{
  console.log('— Telegram 8.0');
  const saved = JSON.stringify({ v: 1, started: true, ticket: 'dog', done: ['disk', 'kitten'] });
  const { ctx, page, errors } = await open('8.0', { cloudInit: { 'chertezh-studio-v1': saved } });
  const log = () => page.evaluate(() => window.__tglog);
  check((await page.locator('.vw-door').count()) === 4, 'первый экран с четырьмя дверями');
  check((await page.evaluate(() => window.__viewer.progress.ticket)) === 'dog', 'прогресс прочитан из облака Telegram (тикет «собака»)');
  check((await log()).includes('swipes') && (await log()).includes('header'), 'цвет шапки и запрет смахивания вызваны');
  await page.evaluate(() => window.__viewer.debugGoto('ticket:fog'));
  await page.waitForSelector('.vw-card .vw-ticket', { timeout: 30000 });
  check((await log()).includes('back.show'), 'в истории показана кнопка «назад» Telegram');
  await page.evaluate(() => window.Telegram.WebApp.BackButton.f?.());
  await page.waitForTimeout(500);
  check((await page.locator('.vw-door').count()) === 4, '«назад» Telegram возвращает на первый экран');
  check((await log()).includes('cloud.set'), 'прогресс записан в облако Telegram');
  await page.evaluate(() => window.__viewer.debugGoto('ticket:release'));
  await page.waitForSelector('.vw-card .vw-ticket', { timeout: 30000 });
  await page.getByRole('button', { name: 'Выпустить игру', exact: true }).click();
  await page.waitForSelector('.vw-roll', { timeout: 15000 });
  check((await page.locator('.vw-roll').innerText()).includes('Тестовый'), 'в титрах имя из Telegram');
  await page.getByRole('button', { name: 'Поделиться', exact: true }).first().click();
  const link = (await log()).find((l) => l.startsWith('link '));
  check(!!link && link.includes('https://t.me/share/url?url='), '«Поделиться» открывает окно отправки Telegram');
  console.log('   ' + (link ?? '').slice(5, 160));
  check(errors.length === 0, `ошибок на странице нет${errors.length ? ': ' + errors.slice(0, 2).join(' | ') : ''}`);
  await ctx.close();
}

// 2. Миссия по ссылке startapp
{
  console.log('— миссия в startapp');
  const { ctx, page, errors } = await open('8.0', { startParam: '1EC' });
  check((await page.locator('.vw-toast').innerText().catch(() => '')).includes('прислали миссию'), 'ссылка с миссией открывает мастерскую');
  check(errors.length === 0, 'ошибок на странице нет');
  await ctx.close();
}

// 3. Старая версия: облака и «назад» нет — приложение не падает
{
  console.log('— Telegram 6.0 (старый)');
  const { ctx, page, errors } = await open('6.0');
  check((await page.locator('.vw-door').count()) === 4, 'первый экран открылся');
  const log = await page.evaluate(() => window.__tglog);
  check(!log.includes('cloud.get') && !log.includes('back.show'), 'облако и «назад» не вызывались');
  await page.evaluate(() => window.__viewer.debugGoto('ticket:name'));
  await page.waitForSelector('.vw-in', { timeout: 30000 });
  await page.fill('.vw-in', 'Проверка');
  await page.getByRole('button', { name: 'Узнать число', exact: true }).click();
  await page.waitForTimeout(400);
  check((await page.evaluate(() => localStorage.getItem('chertezh-studio-v1') ?? '')).includes('"ticket":"name"'), 'прогресс сохранён в браузере');
  check(errors.length === 0, `ошибок на странице нет${errors.length ? ': ' + errors.slice(0, 2).join(' | ') : ''}`);
  await ctx.close();
}

await browser.close();
console.log(fails ? `итог: ${fails} проверок не прошли` : 'итог: всё прошло');
