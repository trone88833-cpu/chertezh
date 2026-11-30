// Что видно на экранах цехов. Только настоящие данные движка: номер такта, замеры, тела, вызовы
// рисования. Экран перерисовывается, когда меняется то, что на нём написано.
// Экран — широкая полоса (примерно 3,3 : 1), поэтому раскладка колонками.
import { FRAME_BUDGET_MS, PAL, WORKSHOPS, type WorkshopId } from '../config';
import type { Engine, Phase } from '../core/engine';
import { PHASES, PHASE_WS } from '../core/engine';
import type { Board } from './board';
import type { ScreenCtx } from './screen';
import type { Physics } from '../core/physics';
import type { PingPong } from '../world/pingpong';

const num = (v: number, d = 2) => v.toFixed(d).replace('.', ',');
const ms = (v: number) => (v < 0.005 ? '0,00' : num(v)) + ' мс';
const PHASE_RU: Record<Phase, string> = { scripts: 'СКРИПТЫ', physics: 'ФИЗИКА', anim: 'АНИМАЦИЯ', sound: 'ЗВУК', render: 'КАДР' };

export type PanelCtx = {
  engine: Engine;
  board: Board;
  physics: Physics;
  pingpong: () => PingPong | null;
  renderInfo: () => { calls: number; triangles: number; fps: number; visible: number };
};

export function installPanels(p: PanelCtx) {
  for (const [id, w] of p.board.ws) w.screen.painter = (g) => paint(id, g, p);
}

/** ключ состояния: экран перерисуется, только если он изменился */
export function panelKey(id: WorkshopId, p: PanelCtx): string {
  const e = p.engine;
  const w = p.board.ws.get(id)!;
  if (!w.built) return `empty${e.stage}`;
  const avg = e.stats.average(15);
  switch (id) {
    case 'exec':
      return `${e.tickNo}|${e.tempo}|${e.stage}|${avg.total.toFixed(2)}|${e.midTick}`;
    case 'render': {
      const r = p.renderInfo();
      return `${Math.round(r.fps)}|${r.calls}|${r.triangles}|${avg.ms.render.toFixed(1)}|${r.visible}`;
    }
    case 'physics':
      return `${e.tickNo}|${p.physics.bodies.length}`;
    default:
      return `${e.stage}`;
  }
}

function paint(id: WorkshopId, g: ScreenCtx, p: PanelCtx) {
  const w = p.board.ws.get(id)!;
  const info = WORKSHOPS[id];
  if (!w.built) {
    g.frame(PAL.grey);
    return;
  }
  if (id === 'exec') return paintExec(g, p.engine);
  if (id === 'render') return paintRender(g, p);
  if (id === 'physics') return paintPhysics(g, p);
  g.frame(PAL.cold, info.title);
  g.mono(30, 600);
  g.text('работает', 30, 130, PAL.hint);
}

/** Колонка «подпись — значение» */
function rows(g: ScreenCtx, x: number, x2: number, y0: number, step: number, list: [string, string, string?][], keyPx = 30, valPx = 46) {
  list.forEach(([k, v, col], i) => {
    const y = y0 + i * step;
    g.mono(keyPx, 600);
    g.text(k, x, y, PAL.hint);
    g.mono(valPx, 800);
    g.text(v, x2, y, col ?? PAL.paper, 'right');
  });
}

function paintExec(g: ScreenCtx, e: Engine) {
  const { W, H } = g;
  g.frame(PAL.cold, 'ИСПОЛНИТЕЛЬ', e.tempo === 'explain' ? 'режим «по шагам»' : '30 тактов в секунду');
  // левая колонка: номер такта
  g.mono(30, 600);
  g.text('ТАКТ №', 34, 130, PAL.hint);
  g.mono(128, 800);
  g.text(String(e.tickNo).padStart(6, '0'), 30, 232, PAL.paper);
  g.mono(30, 600);
  g.text(`секунда игры ${num(e.tickNo / 30, 1)}`, 34, 330, PAL.hint);
  if (e.midTick) {
    g.mono(30, 800);
    g.text('● СТОИТ ВНУТРИ ТАКТА', 34, 390, PAL.warm);
  }
  // средняя колонка: очередь такта
  const x0 = 640,
    x1 = 1220;
  g.line(600, 100, 600, H - 30, PAL.cold + '33', 2);
  g.mono(28, 700);
  g.text('ОЧЕРЕДЬ ТАКТА — ПО ПОРЯДКУ', x0, 124, PAL.hint);
  const avg = e.stats.average(15);
  PHASES.forEach((ph, i) => {
    const y = 182 + i * 72;
    const built = e.built(PHASE_WS[ph]);
    const col = built ? PAL.paper : PAL.grey;
    g.mono(30, 700);
    g.text(String(i + 1), x0, y, built ? PAL.cold : PAL.grey);
    g.mono(40, 800);
    g.text(PHASE_RU[ph], x0 + 46, y, col);
    g.mono(34, 600);
    g.text(built ? ms(avg.ms[ph]) : 'нет цеха', x1, y, built ? PAL.cold : PAL.grey, 'right');
  });
  // правая колонка: сколько занято из 33 мс
  const xr = 1270;
  g.line(xr - 30, 100, xr - 30, H - 30, PAL.cold + '33', 2);
  const used = avg.total;
  const over = used > 33.34;
  g.mono(28, 700);
  g.text('ЗАНЯТО ИЗ 33,3 МС', xr, 124, PAL.hint);
  g.mono(96, 800);
  g.text(num(used), xr, 222, over ? PAL.red : PAL.paper);
  const wv = g.c.measureText(num(used)).width;
  g.mono(36, 700);
  g.text('мс', xr + wv + 18, 236, PAL.hint);
  // шкала такта
  const bx = xr,
    bw = W - xr - 40,
    by = 300,
    bh = 34;
  g.rect(bx, by, bw, bh, 'rgba(94,225,255,0.05)', PAL.cold + '88', 2);
  let x = bx;
  for (const ph of PHASES) {
    if (!e.built(PHASE_WS[ph])) continue;
    const wpx = Math.max(2, (avg.ms[ph] / FRAME_BUDGET_MS) * bw);
    g.rect(x, by, Math.min(wpx, bx + bw - x), bh, over ? PAL.red : PAL.cold);
    x += wpx;
    if (x >= bx + bw) break;
  }
  g.mono(28, 600);
  g.text(`свободно ${ms(Math.max(0, FRAME_BUDGET_MS - used))}`, xr, 392, PAL.hint);
}

function paintRender(g: ScreenCtx, p: PanelCtx) {
  const r = p.renderInfo();
  const e = p.engine;
  g.frame(PAL.cold, 'КАДР', 'рисует то, что видит камера');
  const avg = e.stats.average(15);
  const mid = g.W / 2;
  rows(g, 34, mid - 40, 140, 78, [
    ['кадров в секунду', String(Math.round(r.fps))],
    ['время на кадр', ms(avg.ms.render)],
    ['видимых предметов', String(r.visible)],
  ]);
  g.line(mid, 100, mid, g.H - 30, PAL.cold + '33', 2);
  rows(g, mid + 40, g.W - 34, 140, 78, [
    ['команд рисования', String(r.calls)],
    ['треугольников', r.triangles.toLocaleString('ru-RU')],
  ]);
}

function paintPhysics(g: ScreenCtx, p: PanelCtx) {
  g.frame(PAL.cold, 'ФИЗИКА', `${p.physics.substeps} подшага за такт`);
  const pp = p.pingpong();
  const colW = 560;
  if (!pp) {
    g.mono(32, 600);
    g.text(`тел в мире: ${p.physics.bodies.length}`, 34, 140, PAL.hint);
    return;
  }
  const s = pp.stats;
  rows(g, 34, colW, 138, 74, [
    ['тел в мире', String(p.physics.bodies.length)],
    ['скорость мяча', `${num(s.speed, 1)} м/с`],
    ['высота мяча', `${num(s.height, 2)} м`],
    ['отскоков от стола', String(s.bounces)],
  ]);
  // справа: график высоты мяча над полом за последние 2 секунды
  const gx = colW + 50,
    gy = 104,
    gw = g.W - gx - 34,
    gh = g.H - gy - 30;
  g.rect(gx, gy, gw, gh, 'rgba(94,225,255,0.04)', PAL.coldDim, 2);
  g.mono(24, 600);
  g.text('высота мяча за 2 секунды', gx + 16, gy + 26, PAL.hint);
  const tr = s.trail;
  if (tr.length > 1) {
    const t1 = tr[tr.length - 1].t;
    const c = g.c;
    const yOf = (h: number) => gy + gh - 14 - ((h - 0.55) / 0.95) * (gh - 56);
    g.line(gx, yOf(0.76), gx + gw, yOf(0.76), PAL.coldDim, 2);
    g.mono(22, 600);
    g.text('стол', gx + gw - 14, yOf(0.76) + 18, PAL.coldDim, 'right');
    c.save();
    c.beginPath();
    c.rect(gx, gy, gw, gh);
    c.clip();
    c.strokeStyle = PAL.warm;
    c.lineWidth = 5;
    c.beginPath();
    tr.forEach((pt, i) => {
      const x = gx + gw - ((t1 - pt.t) / 2.2) * gw;
      const y = yOf(pt.h);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
    c.restore();
  }
}
