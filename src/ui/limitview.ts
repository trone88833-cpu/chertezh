// Окно «Предел» (этап 8): время такта (физика, анимация, звук, кадр…) в зависимости от того, сколько
// в квартале людей. Каждая точка — среднее за последнюю секунду перед тем, как добавили следующих.
// Красная линия — 33,3 мс: выше неё кадр не помещается, и картинка начинает дёргаться.
import { FONT_MONO, FONT_UI, FRAME_BUDGET_MS, PHASE_COLORS, UI } from '../config';
import type { Phase } from '../core/engine';
import { FitCanvas, num } from './dom';

export type LimitSample = { n: number; ms: Record<Phase, number>; total: number; fps: number };
const ORDER: Phase[] = ['render', 'physics', 'anim', 'sound', 'scripts', 'loader'];
const RU: Record<Phase, string> = { scripts: 'скрипты', loader: 'загрузчик', physics: 'физика', anim: 'анимация', sound: 'звук', render: 'кадр' };

export class LimitView {
  private c: FitCanvas;
  private last = 0;
  samples: LimitSample[] = [];
  device = '';
  overflowAt = 0;

  constructor(parent: HTMLElement) {
    parent.innerHTML = '';
    this.c = new FitCanvas(parent);
  }

  draw() {
    if (!this.c.visible()) return;
    const now = performance.now();
    if (now - this.last < 100) return;
    this.last = now;
    this.c.fit();
    const g = this.c.g;
    const { w, h } = this.c;
    g.fillStyle = UI.bg;
    g.fillRect(0, 0, w, h);
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.text;
    g.textBaseline = 'alphabetic';
    const S = this.samples;
    const lastS = S[S.length - 1];
    const narrow = w < 560;
    // уместилось — последнее число людей до перебора; это и есть результат
    const fitN = this.overflowAt ? Math.max(0, ...S.filter((s) => s.n < this.overflowAt).map((s) => s.n)) : 0;
    const status = this.overflowAt
      ? `уместилось ${fitN} · при ${this.overflowAt} людях кадр уже не помещается`
      : lastS
        ? `сейчас людей ${lastS.n} · такт ${num(lastS.total)} мс · ${Math.round(lastS.fps)} к/с`
        : 'людей пока не добавляли — скрипт «Толпа»';
    if (narrow) {
      g.fillText('Предел: время такта от числа людей', 12, 17);
      g.font = `500 10px ${FONT_MONO}`;
      g.fillStyle = UI.faint;
      g.fillText(this.device.split(' · ').slice(0, 2).join(' · '), 12, 31);
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = this.overflowAt ? UI.text : UI.dim;
      g.fillText(status, 12, 46);
    } else {
      g.fillText(`Предел: время такта от числа людей в квартале · ${this.device}`, 14, 18);
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = this.overflowAt ? UI.text : UI.dim;
      g.fillText(status, 14, 34);
    }
    const L = narrow ? 46 : 54,
      T = narrow ? 60 : 50,
      R = w - (narrow ? 118 : 150),
      B = h - 30;
    const maxN = Math.max(100, ...S.map((s) => s.n)) * 1.05;
    const maxMs = Math.max(45, ...S.map((s) => s.total)) * 1.1;
    const X = (n: number) => L + (n / maxN) * (R - L);
    const Y = (ms: number) => B - (ms / maxMs) * (B - T);
    g.strokeStyle = UI.line;
    g.lineWidth = 1;
    g.font = `500 10px ${FONT_MONO}`;
    for (let ms = 0; ms <= maxMs; ms += 10) {
      g.beginPath();
      g.moveTo(L, Math.round(Y(ms)) + 0.5);
      g.lineTo(R, Math.round(Y(ms)) + 0.5);
      g.stroke();
      g.fillStyle = UI.faint;
      g.textAlign = 'right';
      g.fillText(`${ms} мс`, L - 6, Y(ms) + 3);
    }
    g.textAlign = 'center';
    for (let n = 0; n <= maxN; n += maxN > 300 ? 100 : 50) g.fillText(String(n), X(n), B + 14);
    g.textAlign = 'left';
    // слои по цехам
    if (S.length > 1) {
      const base = S.map(() => 0);
      for (const ph of ORDER) {
        g.beginPath();
        S.forEach((s, i) => (i ? g.lineTo(X(s.n), Y(base[i] + s.ms[ph])) : g.moveTo(X(s.n), Y(base[i] + s.ms[ph]))));
        for (let i = S.length - 1; i >= 0; i--) g.lineTo(X(S[i].n), Y(base[i]));
        g.closePath();
        g.fillStyle = PHASE_COLORS[ph];
        g.globalAlpha = 0.85;
        g.fill();
        g.globalAlpha = 1;
        S.forEach((s, i) => (base[i] += s.ms[ph]));
      }
    }
    // 33,3 мс
    g.strokeStyle = UI.err;
    g.setLineDash([6, 4]);
    g.beginPath();
    g.moveTo(L, Y(FRAME_BUDGET_MS));
    g.lineTo(R, Y(FRAME_BUDGET_MS));
    g.stroke();
    g.setLineDash([]);
    g.font = `600 11px ${FONT_UI}`;
    g.fillStyle = UI.err;
    g.fillText('33,3 мс — выше кадр не помещается', L + 6, Y(FRAME_BUDGET_MS) - 6);
    if (this.overflowAt) {
      g.strokeStyle = UI.err;
      g.beginPath();
      g.moveTo(X(this.overflowAt), T);
      g.lineTo(X(this.overflowAt), B);
      g.stroke();
    }
    g.font = `500 11px ${FONT_UI}`;
    let ly = T + 4;
    // на узком экране — четыре главных цеха (скрипты и загрузчик там почти ноль), иначе легенда упирается в ось
    for (const ph of narrow ? ORDER.slice(0, 4) : ORDER) {
      g.fillStyle = PHASE_COLORS[ph];
      g.fillRect(R + (narrow ? 10 : 18), ly, 9, 9);
      g.fillStyle = UI.dim;
      g.fillText(`${RU[ph]}${lastS ? ` ${num(lastS.ms[ph])}` : ''}`, R + (narrow ? 23 : 32), ly + 8);
      ly += narrow ? 15 : 17;
    }
    // подпись оси — справа от графика, под легендой: на числах оси она не лежит
    g.fillStyle = UI.faint;
    // на узком экране подписи оси нет: шапка и так говорит «от числа людей», а места под ней нет
    if (!narrow) g.fillText('люди', R + 18, B + 14);
  }
}
