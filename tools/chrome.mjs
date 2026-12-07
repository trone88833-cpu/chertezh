// Запуск Chrome для проверок — одинаково на Windows, Linux и Mac (и на автопроверках GitHub).
// Путь можно задать переменной CHROME_PATH; иначе ищем обычные места установки, потом — channel 'chrome'.
// Видеокарта: на Windows — Direct3D 11 (как у людей), на Linux без видеокарты — программный SwiftShader.
import { existsSync } from 'node:fs';

const PATHS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function chromeArgs(extra = []) {
  // CHROME_GPU=swiftshader — программная видеокарта, как на серверах GitHub (так можно повторить автопроверку дома)
  const soft = process.env.CHROME_GPU === 'swiftshader' || (process.platform === 'linux' && process.env.CI);
  const gpu = soft
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : process.platform === 'win32'
      ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
      : ['--enable-gpu', '--ignore-gpu-blocklist'];
  return [...gpu, ...extra];
}

/** chromium — из playwright-core; opts — как у chromium.launch */
export async function launchChrome(chromium, opts = {}) {
  const executablePath = PATHS.find((p) => p && existsSync(p));
  const base = { headless: true, ...opts, args: chromeArgs(opts.args ?? []) };
  try {
    return await chromium.launch(executablePath ? { ...base, executablePath } : { ...base, channel: 'chrome' });
  } catch (e) {
    console.error('✗ не удалось запустить Google Chrome. Поставьте его или укажите путь: CHROME_PATH=/путь/к/chrome');
    throw e;
  }
}
