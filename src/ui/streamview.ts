// Окно «Загрузка и память»: очередь заявок загрузчика, файлы на диске и ячейки памяти процессора
// и видеокарты. Ячейки заполняются по мере чтения — видно, как модель «въезжает» в память.
import { FONT_MONO, FONT_UI, UI } from '../config';
import { POOL_BASE, POOL_RU, fileBytes, hex, kb, type Loader, type Pool } from '../core/streaming';
import { FitCanvas, h } from './dom';

const FILE_COLORS = ['#4fb3d9', '#e0a64a', '#6fcf8e', '#b98ce0', '#d9739a', '#8fa3c7', '#c9c36a'];

export class StreamView {
  private c: FitCanvas;
  private last = 0;
  constructor(
    parent: HTMLElement,
    private loader: Loader,
  ) {
    // на телефоне три столбца не помещаются: слой шире окна (.sys-wide), окно листается вбок
    const wide = h('div', 'sys-wide');
    parent.appendChild(wide);
    this.c = new FitCanvas(wide);
  }

  private color(name: string) {
    const i = this.loader.disk.files.findIndex((f) => f.name === name);
    return FILE_COLORS[(i < 0 ? 0 : i) % FILE_COLORS.length];
  }

  draw() {
    if (!this.c.visible()) return;
    const now = performance.now();
    if (now - this.last < 33) return;
    this.last = now;
    this.c.fit();
    const g = this.c.g;
    const { w, h } = this.c;
    g.clearRect(0, 0, w, h);
    g.fillStyle = UI.bg;
    g.fillRect(0, 0, w, h);
    const L = this.loader;
    const colW = Math.max(220, w * 0.26);
    // 1. очередь загрузчика
    let x = 14,
      y = 18;
    title(g, 'Загрузчик — очередь', x, y);
    y += 22;
    if (!L.queue.length) {
      g.fillStyle = UI.faint;
      g.font = `500 12px ${FONT_UI}`;
      g.fillText('очередь пуста', x, y);
      y += 20;
    }
    for (const r of L.queue) {
      const total = fileBytes(r.file);
      const k = r.read / total;
      g.font = `600 12px ${FONT_MONO}`;
      g.fillStyle = this.color(r.file.name);
      g.fillText(r.file.name, x, y);
      g.fillStyle = UI.dim;
      g.textAlign = 'right';
      g.fillText(`${kb(r.read)} / ${kb(total)}`, x + colW - 24, y);
      g.textAlign = 'left';
      g.fillStyle = UI.panel2;
      g.fillRect(x, y + 8, colW - 24, 8);
      g.fillStyle = this.color(r.file.name);
      g.fillRect(x, y + 8, (colW - 24) * k, 8);
      y += 34;
    }
    y += 6;
    g.font = `600 11px ${FONT_UI}`;
    g.fillStyle = UI.dim;
    g.fillText('Загружено недавно', x, y);
    y += 18;
    for (const r of L.done.slice(0, 5)) {
      g.font = `500 12px ${FONT_MONO}`;
      g.fillStyle = UI.ok;
      g.fillText(`✓ ${r.file.name}`, x, y);
      g.fillStyle = UI.faint;
      g.textAlign = 'right';
      g.fillText(`${r.doneTick - r.startTick + 1} тактов`, x + colW - 24, y);
      g.textAlign = 'left';
      y += 18;
    }
    // 2. диск
    x = 14 + colW;
    y = 18;
    title(g, 'Диск — файлы игры', x, y);
    y += 22;
    const reading = L.current?.file.name;
    for (const f of L.disk.files) {
      const on = f.name === reading;
      g.fillStyle = on ? '#2b3340' : 'transparent';
      g.fillRect(x - 6, y - 12, colW - 18, 20);
      g.font = `600 12px ${FONT_MONO}`;
      g.fillStyle = this.color(f.name);
      g.fillRect(x, y - 5, 8, 8);
      g.fillStyle = on ? UI.text : UI.dim;
      g.fillText(f.name, x + 14, y);
      g.textAlign = 'right';
      g.fillStyle = UI.faint;
      g.fillText(kb(fileBytes(f)), x + colW - 30, y);
      g.textAlign = 'left';
      y += 21;
    }
    // 3. память: две части — для процессора и для видеокарты
    const mx = 14 + colW * 2;
    const mw = w - mx - 14;
    const cols = 32;
    const cell = Math.max(6, Math.min(16, Math.floor(mw / cols) - 2));
    const pools: Pool[] = ['sys', 'gfx'];
    y = 18;
    for (const pool of pools) {
      const used = L.memory.used(pool);
      title(g, `Память: ${POOL_RU[pool]} · ${hex(POOL_BASE[pool])}`, mx, y);
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = UI.dim;
      g.textAlign = 'right';
      g.fillText(`занято ${used} из ${L.memory.cells} ячеек по ${kb(L.memory.cellBytes)}`, mx + mw, y);
      g.textAlign = 'left';
      y += 12;
      for (let i = 0; i < L.memory.cells; i++) {
        const cx = mx + (i % cols) * (cell + 2);
        const cy = y + Math.floor(i / cols) * (cell + 2);
        g.fillStyle = UI.panel2;
        g.fillRect(cx, cy, cell, cell);
      }
      for (const b of L.memory.blocks.filter((b) => b.pool === pool)) {
        const col = this.color(b.file);
        const filledCells = (b.filled / b.bytes) * b.cells;
        for (let k = 0; k < b.cells; k++) {
          const i = b.start + k;
          const cx = mx + (i % cols) * (cell + 2);
          const cy = y + Math.floor(i / cols) * (cell + 2);
          g.globalAlpha = k < filledCells ? 1 : 0.28;
          g.fillStyle = col;
          g.fillRect(cx, cy, cell, cell);
        }
        g.globalAlpha = 1;
      }
      y += Math.ceil(L.memory.cells / cols) * (cell + 2) + 22;
    }
    function title(gg: CanvasRenderingContext2D, s: string, tx: number, ty: number) {
      gg.font = `600 12px ${FONT_UI}`;
      gg.fillStyle = UI.text;
      gg.fillText(s, tx, ty);
    }
  }
}
