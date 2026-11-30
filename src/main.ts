import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import './style.css';
import './core/commands3';
import { App } from './app';
import { ENGINE_NAME } from './config';

document.title = `${ENGINE_NAME} — редактор`;

const app = new App(document.getElementById('app') as HTMLElement);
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
    d.style.cssText = 'position:fixed;left:16px;top:56px;color:#e5534b;font:14px monospace;white-space:pre-wrap;z-index:9';
    d.textContent = 'Ошибка запуска: ' + (e?.stack ?? e);
    document.body.appendChild(d);
  });
