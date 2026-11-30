// Профайлер — настоящий замер времени такта по цехам: сверху полоска одного кадра (33,3 мс),
// снизу история последних тактов. Ничего не рисуется «для красоты»: только performance.now()
// вокруг работы каждого цеха и время отрисовки кадра (с ожиданием видеокарты).
import { FONT_MONO, FONT_UI, FRAME_BUDGET_MS, PHASE_COLORS, UI } from '../config';
import type { Engine, Phase } from '../core/engine';
import { PHASES, PHASE_WS } from '../core/engine';
import { FitCanvas, num } from './dom';

const PHASE_RU: Record<Phase, string> = { scripts: 'Скрипты', loader: 'Загрузчик', physics: 'Физика', anim: 'Анимация', sound: 'Звук', render: 'Кадр' };

export class ProfilerView {
  private c: FitCanvas;
  private last = 0;
  constructor(
    parent: HTMLElement,
    private engine: Engine,
  ) {
    this.c = new FitCanvas(parent);
  }

  draw() {
    if (!this.c.visible()) return;
    const now = performance.now();
    if (now - this.last < 66) return; // ~15 раз в секунду: цифры успевают читаться
    this.last = now;
    this.c.fit();
    const g = this.c.g;
    const { w, h } = this.c;
    const e = this.engine;
    g.clearRect(0, 0, w, h);
    g.fillStyle = UI.bg;
    g.fillRect(0, 0, w, h);
    const avg = e.stats.average(15);
    const legendW = Math.min(300, w * 0.28);
    const L = 16,
      R = w - legendW - 24;
    // полоска одного кадра
    g.font = `600 13px ${FONT_UI}`;
    g.fillStyle = UI.text;
    g.textBaseline = 'middle';
    g.fillText(`Кадр ${num(FRAME_BUDGET_MS, 1)} мс — такт № ${e.tickNo}`, L, 16);
    const over = avg.total > FRAME_BUDGET_MS;
    g.textAlign = 'right';
    g.fillStyle = over ? UI.err : UI.dim;
    g.fillText(`занято ${num(avg.total)} мс · свободно ${num(Math.max(0, FRAME_BUDGET_MS - avg.total))} мс · ${Math.round(e.stats.fps())} к/с`, R, 16);
    g.textAlign = 'left';
    const by = 30,
      bh = 22;
    g.fillStyle = UI.panel2;
    g.fillRect(L, by, R - L, bh);
    const scale = (R - L) / Math.max(FRAME_BUDGET_MS, avg.total);
    let x = L;
    for (const ph of PHASES) {
      if (!e.built(PHASE_WS[ph])) continue;
      const pw = avg.ms[ph] * scale;
      g.fillStyle = PHASE_COLORS[ph];
      g.fillRect(x, by, Math.max(1, pw), bh);
      if (pw > 60) {
        g.fillStyle = '#111';
        g.font = `600 11px ${FONT_UI}`;
        g.fillText(PHASE_RU[ph], x + 5, by + bh / 2 + 1);
      }
      x += pw;
    }
    // деления через 1/4 кадра и граница 33,3 мс
    g.font = `500 10px ${FONT_MONO}`;
    g.fillStyle = UI.faint;
    for (let i = 0; i <= 4; i++) {
      const t = (FRAME_BUDGET_MS * i) / 4;
      const tx = L + t * scale;
      g.fillRect(tx, by + bh, 1, 4);
      g.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
      g.fillText(`${num(t, 1)}`, tx, by + bh + 11);
    }
    g.textAlign = 'left';
    const bx = L + FRAME_BUDGET_MS * scale;
    g.fillStyle = UI.err;
    g.fillRect(bx - 1, by - 3, 2, bh + 6);
    // история тактов
    const hy = by + bh + 24,
      hh = h - hy - 10;
    if (hh > 30) {
      const hist = e.stats.history.slice(-Math.floor((R - L) / 3));
      const maxV = Math.max(FRAME_BUDGET_MS * 1.15, ...hist.map((r) => r.total));
      g.fillStyle = UI.panel;
      g.fillRect(L, hy, R - L, hh);
      const yOf = (v: number) => hy + hh - (v / maxV) * hh;
      const colW = (R - L) / Math.max(hist.length, 1);
      hist.forEach((r, i) => {
        let acc = 0;
        for (const ph of PHASES) {
          const v = r.ms[ph];
          if (v <= 0) continue;
          g.fillStyle = PHASE_COLORS[ph];
          g.fillRect(L + i * colW, yOf(acc + v), Math.max(1, colW - 0.5), yOf(acc) - yOf(acc + v));
          acc += v;
        }
      });
      g.fillStyle = UI.err;
      g.fillRect(L, yOf(FRAME_BUDGET_MS), R - L, 1);
      g.font = `500 10px ${FONT_MONO}`;
      g.fillText('33,3 мс — 30 к/с', L + 4, yOf(FRAME_BUDGET_MS) - 7);
      g.fillStyle = UI.faint;
      g.fillRect(L, yOf(FRAME_BUDGET_MS / 2), R - L, 1);
      g.fillText('16,7 мс — 60 к/с', L + 4, yOf(FRAME_BUDGET_MS / 2) - 7);
    }
    // таблица справа
    const lx = w - legendW - 8;
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.dim;
    g.fillText('Цех', lx, 16);
    g.textAlign = 'right';
    g.fillText('мс', w - 60, 16);
    g.fillText('доля', w - 12, 16);
    g.textAlign = 'left';
    PHASES.forEach((ph, i) => {
      const y = 40 + i * 21;
      const built = e.built(PHASE_WS[ph]);
      g.fillStyle = built ? PHASE_COLORS[ph] : UI.faint;
      g.fillRect(lx, y - 5, 10, 10);
      g.font = `500 12px ${FONT_UI}`;
      g.fillStyle = built ? UI.text : UI.faint;
      g.fillText(PHASE_RU[ph], lx + 18, y);
      g.font = `500 12px ${FONT_MONO}`;
      g.textAlign = 'right';
      g.fillText(built ? num(avg.ms[ph]) : '—', w - 60, y);
      g.fillText(built ? `${Math.round((avg.ms[ph] / FRAME_BUDGET_MS) * 100)} %` : 'нет цеха', w - 12, y);
      g.textAlign = 'left';
    });
  }
}
