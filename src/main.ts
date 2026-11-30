import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/jetbrains-mono/800.css';
import '@fontsource/unbounded/500.css';
import '@fontsource/unbounded/600.css';
import '@fontsource/unbounded/700.css';
import './style.css';
import { App } from './app';
import { ENGINE_NAME } from './config';

document.title = `${ENGINE_NAME} — движок изнутри`;

const app = new App(document.getElementById('gl') as HTMLCanvasElement, document.getElementById('ui') as HTMLElement);
// для записи кадров и проверки из браузера
(window as unknown as { __app: App }).__app = app;
app
  .init()
  .then(() => {
    app.start();
    (window as unknown as { __ready: boolean }).__ready = true;
  })
  .catch((e) => {
    console.error(e);
    const d = document.createElement('pre');
    d.style.cssText = 'position:fixed;left:16px;top:16px;color:#ff4458;font:14px monospace;white-space:pre-wrap';
    d.textContent = 'Ошибка запуска: ' + (e?.stack ?? e);
    document.body.appendChild(d);
  });
