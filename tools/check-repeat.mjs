// Проверка повторяемости: дважды играет сцену с нуля и сравнивает положение тел в одни и те же кадры.
//   node tools/check-repeat.mjs s1-pingpong
import { chromium } from 'playwright-core';

const scene = process.argv[2] ?? 's1-pingpong';
const fps = 60;
const checkFrames = [30, 300, 600, 900, 1200];
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11'] });

async function take() {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto('http://127.0.0.1:5190/?rec=1');
  await page.waitForFunction(() => window.__ready === true);
  const { frames } = await page.evaluate((s) => window.__app.recordBegin({ scene: s, fps: 60, w: 960, h: 540, scale: 1 }), scene);
  const out = [];
  for (let i = 0; i < Math.min(frames, Math.max(...checkFrames) + 1); i++) {
    await page.evaluate(() => window.__app.recordFrame(60));
    if (checkFrames.includes(i)) {
      out.push(
        await page.evaluate(() => {
          const a = window.__app;
          const bodies = a.physics.bodies.map((b) => `${b.name}:${b.curP.x.toFixed(6)},${b.curP.y.toFixed(6)},${b.curP.z.toFixed(6)}`);
          return `такт ${a.engine.tickNo} · ${bodies.join(' · ')} · камера ${a.view.camera.position.toArray().map((v) => v.toFixed(4)).join(',')}`;
        }),
      );
    }
  }
  await page.close();
  return out;
}

const a = await take();
const b = await take();
let same = true;
a.forEach((line, i) => {
  const ok = line === b[i];
  same &&= ok;
  console.log(`кадр ${checkFrames[i]}: ${ok ? 'совпало' : 'РАЗНОЕ'}\n  1) ${line}${ok ? '' : `\n  2) ${b[i]}`}`);
});
console.log(same ? 'ИТОГ: дубль повторяется до кадра' : 'ИТОГ: есть расхождения');
await browser.close();
