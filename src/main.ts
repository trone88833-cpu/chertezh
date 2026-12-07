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
import { Viewer } from './viewer/viewer';

// свои приказы и цеха: каждый файл src/custom/*.ts подхватывается сам (docs/как-добавить-приказ.md)
import.meta.glob('./custom/*.ts', { eager: true });

// по умолчанию человек попадает в слой для зрителя; редактор и запись — по ?editor, ?stage, ?scene, ?rec
const q = new URLSearchParams(location.search);
const viewer = !['editor', 'stage', 'scene', 'rec'].some((k) => q.has(k));
document.title = viewer ? ENGINE_NAME : `${ENGINE_NAME} — редактор`;

const app = new App(document.getElementById('app') as HTMLElement);
// для записи кадров и проверки из браузера
(window as unknown as { __app: App }).__app = app;
app
  .init(viewer ? 5 : undefined)
  .then(async () => {
    app.start();
    if (viewer) {
      const v = new Viewer(app);
      (window as unknown as { __viewer: Viewer }).__viewer = v;
      await v.start();
    }
    document.getElementById('boot')?.remove();
    (window as unknown as { __ready: boolean }).__ready = true;
  })
  .catch((e) => {
    console.error(e);
    document.getElementById('boot')?.remove();
    const d = document.createElement('pre');
    d.style.cssText = 'position:fixed;left:16px;top:56px;color:#e5534b;font:14px monospace;white-space:pre-wrap;z-index:9';
    d.textContent = 'Ошибка запуска: ' + (e?.stack ?? e);
    document.body.appendChild(d);
  });
