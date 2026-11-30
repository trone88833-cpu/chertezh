// Окно «Кадр» (этап 6): из каких шагов собирается кадр и сколько каждый стоит. Сверху — полоска
// 33 мс, разрезанная по шагам; ниже — шаги списком: время, команды рисования. Переключатели
// включают и выключают шаги прямо на ходу, «Вид» показывает отдельный слой.
import { FONT_MONO, FONT_UI, FRAME_BUDGET_MS, UI } from '../config';
import { PASS_NAMES, TAGS, TAG_COLORS, VIEWS, type FramePipeline, type PassId } from '../viz/frame/pipeline';
import { FitCanvas, button, h, num, select } from './dom';

const PASS_COLORS: Record<PassId, string> = {
  cube: '#4fb3d9',
  shadow: '#6b7a99',
  pond: '#3cc6e8',
  gbuf: '#e0a64a',
  sky: '#8fa3c7',
  light: '#f0d36a',
  heal: '#d8a0ff',
  trans: '#b8f0ff',
  adapt: '#6fcf8e',
  final: '#d9739a',
  fxaa: '#a3968a',
};

type Toggle = { key: keyof FramePipeline['opts']; label: string; title: string };
const TOGGLES: Toggle[] = [
  { key: 'adapt', label: 'Глаз', title: 'Привыкание глаза к яркости' },
  { key: 'shadows', label: 'Тени', title: 'Тени от солнца' },
  { key: 'env', label: 'Отражения', title: 'Снимок в 6 сторон для отражений' },
  { key: 'pond', label: 'Пруд', title: 'Отражение в пруду 240×120' },
  { key: 'heal', label: 'Залечивать шахматку', title: 'Проход, который заполняет дырки шахматки' },
  { key: 'slowLod', label: 'Медленная смена', title: 'Смена версии дальних домов 5 с вместо 1,2 с — чтобы шахматку было видно' },
  { key: 'fog', label: 'Туман', title: 'Туман по расстоянию' },
  { key: 'flare', label: 'Блики', title: 'Блики солнца в линзе' },
  { key: 'ca', label: 'Линза', title: 'Искажение по краям и затемнение углов' },
  { key: 'fxaa', label: 'FXAA', title: 'Сглаживание лесенок' },
  { key: 'rays', label: 'Лучи (ПК)', title: 'Отражения лучами, как в новых играх — в них видны люди, даже за кадром' },
];

export class FrameView {
  private c: FitCanvas;
  private last = 0;
  private chips = new Map<string, HTMLButtonElement>();
  readonly tone: HTMLSelectElement;
  readonly viewSel: HTMLSelectElement;
  private avg = new Map<PassId, number>();

  constructor(
    parent: HTMLElement,
    private P: FramePipeline,
    phone: boolean,
  ) {
    parent.innerHTML = '';
    const wrap = h('div', 'snd-wrap');
    const bar = h('div', 'snd-bar');
    bar.appendChild(h('span', 'lbl', 'Вид:'));
    this.viewSel = select(VIEWS.map((v, i) => [String(i), v] as [string, string]));
    this.viewSel.onchange = () => (P.view = Number(this.viewSel.value));
    bar.appendChild(this.viewSel);
    bar.appendChild(h('span', 'lbl', ' Формула цвета:'));
    this.tone = select([
      ['0', 'Хейбл (Uncharted 2)'],
      ['1', 'ACES'],
      ['2', 'без формулы'],
    ]);
    this.tone.onchange = () => (P.opts.tone = Number(this.tone.value) as 0 | 1 | 2);
    bar.appendChild(this.tone);
    for (const t of TOGGLES) {
      if (t.key === 'rays' && phone) continue;
      const b = button(t.label, t.title, 'chip' + (P.opts[t.key] ? ' on' : ''));
      b.onclick = () => {
        (P.opts as Record<string, unknown>)[t.key] = !P.opts[t.key];
        this.sync();
      };
      this.chips.set(t.key, b);
      bar.appendChild(b);
    }
    const area = h('div', 'snd-canvas');
    wrap.append(bar, area);
    parent.appendChild(wrap);
    this.c = new FitCanvas(area);
  }

  sync() {
    for (const [k, b] of this.chips) b.classList.toggle('on', !!this.P.opts[k as keyof FramePipeline['opts']]);
    this.tone.value = String(this.P.opts.tone);
    this.viewSel.value = String(this.P.view);
  }

  draw() {
    if (!this.c.visible()) return;
    const now = performance.now();
    if (now - this.last < 66) return;
    this.last = now;
    this.c.fit();
    const g = this.c.g;
    const { w, h: H } = this.c;
    g.fillStyle = UI.bg;
    g.fillRect(0, 0, w, H);
    const P = this.P;
    for (const s of P.stats) this.avg.set(s.id, (this.avg.get(s.id) ?? s.ms) * 0.8 + s.ms * 0.2);
    const x = 14;
    let y = 18;
    g.font = `600 12px ${FONT_UI}`;
    g.fillStyle = UI.text;
    g.textBaseline = 'alphabetic';
    const total = P.stats.reduce((a, s) => a + (this.avg.get(s.id) ?? s.ms), 0);
    g.fillText(`Кадр по слоям: ${P.stats.length} шагов · ${num(total)} мс из ${num(FRAME_BUDGET_MS, 1)}`, x, y);
    g.font = `500 11px ${FONT_MONO}`;
    g.fillStyle = UI.dim;
    const calls = P.stats.reduce((a, s) => a + s.calls, 0);
    g.textAlign = 'right';
    g.fillText(`команд рисования ${calls} · текстур ${P.textures} · своих целей рисования ${P.targets} · средняя яркость для глаза ${P.adaptedLum.toFixed(3).replace('.', ',')}`, w - 14, y);
    g.textAlign = 'left';
    // полоска 33 мс
    y += 12;
    const bw = w - 28;
    g.fillStyle = UI.panel2;
    g.fillRect(x, y, bw, 16);
    let bx = x;
    for (const s of P.stats) {
      const ms = this.avg.get(s.id) ?? s.ms;
      const ww = (ms / FRAME_BUDGET_MS) * bw;
      g.fillStyle = PASS_COLORS[s.id];
      g.fillRect(bx, y, Math.max(1, ww - 1), 16);
      bx += ww;
    }
    g.strokeStyle = UI.err;
    g.beginPath();
    g.moveTo(x + bw - 0.5, y - 3);
    g.lineTo(x + bw - 0.5, y + 19);
    g.stroke();
    y += 34;
    // шаги списком в две колонки
    const colW = Math.min(520, (w - 28) / 2 - 10);
    const rows = Math.ceil(P.stats.length / 2);
    P.stats.forEach((s, i) => {
      const cx = x + (i >= rows ? colW + 30 : 0);
      const cy = y + (i % rows) * 19;
      const ms = this.avg.get(s.id) ?? s.ms;
      g.fillStyle = PASS_COLORS[s.id];
      g.fillRect(cx, cy - 9, 9, 9);
      g.font = `500 12px ${FONT_UI}`;
      g.fillStyle = UI.text;
      g.fillText(`${i + 1}. ${PASS_NAMES[s.id]}`, cx + 15, cy);
      g.font = `500 11px ${FONT_MONO}`;
      g.fillStyle = UI.dim;
      g.textAlign = 'right';
      g.fillText(s.note ? s.note : `${num(ms)} мс · ${s.calls} ком.`, cx + colW, cy);
      g.textAlign = 'left';
    });
    // пометки «чья точка» — легенда для вида «пометки»
    if (P.view === 4) {
      let lx = x;
      const ly = H - 10;
      g.font = `500 11px ${FONT_UI}`;
      TAGS.forEach((t, i) => {
        if (i === 0) return;
        g.fillStyle = TAG_COLORS[i];
        g.fillRect(lx, ly - 8, 8, 8);
        g.fillStyle = UI.dim;
        g.fillText(t, lx + 12, ly);
        lx += g.measureText(t).width + 26;
      });
    }
  }
}
