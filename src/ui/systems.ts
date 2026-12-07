// Окно «Системы» — схема движка как в отладчике: блоки цехов, связи между ними, и по связям бежит
// сигнал, когда исполнитель зовёт цех или скрипт отдаёт приказ. Это и есть изнанка: видно, куда
// идёт каждый приказ. Блок, который ещё не построен, серый пунктирный; приказ в него упирается.
import { FONT_MONO, FONT_UI, UI, WORKSHOPS, type WorkshopId } from '../config';
import type { Engine, EngineEvent, Phase } from '../core/engine';
import { PHASE_WS } from '../core/engine';
import { FitCanvas, h } from './dom';
import { CUSTOM_WORKSHOPS } from '../core/custom';
import { clamp01, easeInOutCubic, easeInOutSine, smooth } from '../viz/anim';

type Pt = { x: number; y: number };
type NodeLayout = { id: WorkshopId; x: number; y: number; row: 'mid' | 'top' | 'bot' };

/** Раскладка в долях окна: слева скрипт и исполнитель, сверху цеха мира, снизу помощники. */
/** места для своих цехов (src/custom/): слева вверху и внизу */
const CUSTOM_SLOTS = [
  { x: 0.235, y: 0.19 },
  { x: 0.235, y: 0.81 },
  { x: 0.075, y: 0.19 },
  { x: 0.075, y: 0.81 },
];

const LAYOUT: NodeLayout[] = [
  { id: 'script', x: 0.075, y: 0.5, row: 'mid' },
  { id: 'exec', x: 0.235, y: 0.5, row: 'mid' },
  { id: 'physics', x: 0.405, y: 0.19, row: 'top' },
  { id: 'anim', x: 0.54, y: 0.19, row: 'top' },
  { id: 'sound', x: 0.675, y: 0.19, row: 'top' },
  { id: 'render', x: 0.81, y: 0.19, row: 'top' },
  { id: 'bodies', x: 0.935, y: 0.19, row: 'top' },
  { id: 'hash', x: 0.405, y: 0.81, row: 'bot' },
  { id: 'tables', x: 0.54, y: 0.81, row: 'bot' },
  { id: 'loader', x: 0.675, y: 0.81, row: 'bot' },
  { id: 'disk', x: 0.81, y: 0.81, row: 'bot' },
  { id: 'memory', x: 0.935, y: 0.81, row: 'bot' },
];

type Wire = { id: string; pts: Pt[]; len: number; cum: number[]; from: WorkshopId; to: WorkshopId };
type PulseKind = 'routine' | 'command' | 'reply' | 'error';
type Pulse = { wire: string; t0: number; dur: number; kind: PulseKind; reverse: boolean; stopAt: number; done: boolean; onArrive?: () => void };

export type NodeInfo = (id: WorkshopId) => string[];

export class SystemsView {
  private c: FitCanvas;
  private nodes = new Map<WorkshopId, { x: number; y: number; w: number; h: number; row: string }>();
  private wires = new Map<string, Wire>();
  private pulses: Pulse[] = [];
  private act = new Map<WorkshopId, number>(); // подсветка работы 0…1
  private err = new Map<WorkshopId, number>(); // вспышка ошибки
  private heat = new Map<string, number>();
  /** проявление блока при постройке на камеру 0…1 */
  build = new Map<WorkshopId, number>();
  private lastVt = 0;
  /** узкий экран: схема шире окна и листается вбок; сюда — за каким цехом едем */
  private scroller: HTMLElement;
  private followId = '';

  constructor(
    parent: HTMLElement,
    private engine: Engine,
    private info: NodeInfo,
  ) {
    // холст лежит во внутреннем слое: на телефоне слой шире окна (стили .sys-wide), окно листается вбок
    const wide = h('div', 'sys-wide');
    parent.appendChild(wide);
    this.scroller = parent;
    this.c = new FitCanvas(wide);
    engine.on((ev) => this.onEvent(ev));
  }

  reset() {
    this.pulses = [];
    this.act.clear();
    this.err.clear();
    this.heat.clear();
    this.build.clear();
  }

  private layout() {
    const { w, h } = this.c;
    const nw = Math.max(110, Math.min(200, w * 0.118));
    const nh = Math.max(54, Math.min(84, nw * 0.42));
    this.nodes.clear();
    for (const n of LAYOUT) this.nodes.set(n.id, { x: n.x * w, y: n.y * h, w: nw, h: nh, row: n.row });
    // свои цеха (src/custom/) — на свободных местах слева, над и под скриптами и исполнителем
    CUSTOM_WORKSHOPS.forEach((cw, i) => {
      const slot = CUSTOM_SLOTS[i];
      if (slot) this.nodes.set(cw.id as WorkshopId, { x: slot.x * w, y: slot.y * h, w: nw, h: nh, row: 'custom' });
    });
    this.wires.clear();
    const N = (id: WorkshopId) => this.nodes.get(id)!;
    const ex = N('exec');
    const add = (id: string, from: WorkshopId, to: WorkshopId, pts: Pt[]) => {
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
      this.wires.set(id, { id, pts, len: cum[cum.length - 1], cum, from, to });
    };
    const rounded = (pts: Pt[], r = 10) => {
      const out: Pt[] = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const a = pts[i - 1],
          b = pts[i],
          c = pts[i + 1];
        const d1 = Math.hypot(b.x - a.x, b.y - a.y),
          d2 = Math.hypot(c.x - b.x, c.y - b.y);
        const rr = Math.min(r, d1 / 2, d2 / 2);
        const p1 = { x: b.x + ((a.x - b.x) / d1) * rr, y: b.y + ((a.y - b.y) / d1) * rr };
        const p2 = { x: b.x + ((c.x - b.x) / d2) * rr, y: b.y + ((c.y - b.y) / d2) * rr };
        for (let k = 0; k <= 6; k++) {
          const t = k / 6;
          const x = (1 - t) * (1 - t) * p1.x + 2 * (1 - t) * t * b.x + t * t * p2.x;
          const y = (1 - t) * (1 - t) * p1.y + 2 * (1 - t) * t * b.y + t * t * p2.y;
          out.push({ x, y });
        }
      }
      out.push(pts[pts.length - 1]);
      return out;
    };
    // скрипт → исполнитель
    const sc = N('script');
    add('script>exec', 'script', 'exec', [{ x: sc.x + sc.w / 2, y: sc.y }, { x: ex.x - ex.w / 2, y: ex.y }]);
    // исполнитель → цеха (общая шина, от неё отводы вверх и вниз)
    for (const n of LAYOUT) {
      if (n.row === 'mid') continue;
      const t = N(n.id);
      const busY = ex.y + (n.row === 'top' ? -8 : 8);
      const start = { x: ex.x + ex.w / 2, y: busY };
      const end = n.row === 'top' ? { x: t.x, y: t.y + t.h / 2 } : { x: t.x, y: t.y - t.h / 2 };
      add(`exec>${n.id}`, 'exec', n.id, rounded([start, { x: t.x, y: busY }, end], 14));
    }
    // исполнитель → свои цеха: вверх или вниз от исполнителя, потом влево
    for (const cw of CUSTOM_WORKSHOPS) {
      const t = this.nodes.get(cw.id as WorkshopId);
      if (!t) continue;
      const up = t.y < ex.y;
      const sx = ex.x - ex.w / 4;
      const start = { x: sx, y: up ? ex.y - ex.h / 2 : ex.y + ex.h / 2 };
      const end = Math.abs(t.x - sx) < t.w / 2 ? { x: sx, y: up ? t.y + t.h / 2 : t.y - t.h / 2 } : { x: t.x + t.w / 2, y: t.y };
      const pts = end.x === sx ? [start, end] : rounded([start, { x: sx, y: t.y }, end], 10);
      add(`exec>${cw.id}`, 'exec', cw.id as WorkshopId, pts);
    }
    // загрузчик ↔ диск, загрузчик → память (под рядом)
    const ld = N('loader'),
      dk = N('disk'),
      mm = N('memory');
    add('loader>disk', 'loader', 'disk', [{ x: ld.x + ld.w / 2, y: ld.y - 8 }, { x: dk.x - dk.w / 2, y: dk.y - 8 }]);
    add('disk>loader', 'disk', 'loader', [{ x: dk.x - dk.w / 2, y: dk.y + 8 }, { x: ld.x + ld.w / 2, y: ld.y + 8 }]);
    const below = ld.y + ld.h / 2 + Math.min(26, (this.c.h - ld.y - ld.h / 2) * 0.6);
    // заявки к звуку от мира: от физики (мяч, вывеска) и от анимации (шаги) — по верху ряда
    const ph = N('physics'),
      an = N('anim'),
      so = N('sound');
    const over = Math.max(4, ph.y - ph.h / 2 - 12);
    add('physics>sound', 'physics', 'sound', rounded([{ x: ph.x + 12, y: ph.y - ph.h / 2 }, { x: ph.x + 12, y: over }, { x: so.x - 12, y: over }, { x: so.x - 12, y: so.y - so.h / 2 }], 8));
    add('anim>sound', 'anim', 'sound', [{ x: an.x + an.w / 2, y: an.y + 6 }, { x: so.x - so.w / 2, y: so.y + 6 }]);
    add('loader>memory', 'loader', 'memory', rounded([{ x: ld.x + 10, y: ld.y + ld.h / 2 }, { x: ld.x + 10, y: below }, { x: mm.x - 10, y: below }, { x: mm.x - 10, y: mm.y + mm.h / 2 }], 10));
  }

  private onEvent(ev: EngineEvent) {
    const e = this.engine;
    if (ev.type === 'phase') {
      const ws = PHASE_WS[ev.phase as Phase];
      if (!e.built(ws) || (this.build.get(ws) ?? 1) < 1) return;
      this.act.set('exec', Math.max(this.act.get('exec') ?? 0, 0.3));
      const explain = e.tempo === 'explain';
      this.fire(`exec>${ws}`, explain ? 'reply' : 'routine', explain ? e.phaseShow * 0.9 : 0.42, 1, false, () => this.act.set(ws, Math.max(this.act.get(ws) ?? 0, 0.45)));
    }
    if (ev.type === 'pulse') {
      const direct = this.wires.has(`${ev.from}>${ev.to}`);
      const id = direct ? `${ev.from}>${ev.to}` : `${ev.to}>${ev.from}`;
      if (!this.wires.has(id)) return;
      const target = ev.to as WorkshopId;
      const blocked = WORKSHOPS[target] && !e.built(target);
      this.fire(id, blocked ? 'error' : ev.kind, ev.dur ?? 0.6, blocked ? 0.86 : 1, !direct, () => {
        if (blocked) this.err.set(target, 1);
        else this.act.set(target, 1);
      });
    }
    if (ev.type === 'blocked') this.err.set(ev.ws, 1);
  }

  private fire(wire: string, kind: PulseKind, dur: number, stopAt: number, reverse: boolean, onArrive?: () => void) {
    this.pulses.push({ wire, t0: this.engine.vt, dur, kind, reverse, stopAt, done: false, onArrive });
  }

  /** отметить цех как работающий (подсветка) — для приказов без провода */
  touch(id: WorkshopId, k = 1) {
    this.act.set(id, Math.max(this.act.get(id) ?? 0, k));
  }

  private pointAt(w: Wire, s: number): Pt {
    const d = clamp01(s) * w.len;
    let i = 1;
    while (i < w.cum.length - 1 && w.cum[i] < d) i++;
    const a = w.pts[i - 1],
      b = w.pts[i];
    const seg = w.cum[i] - w.cum[i - 1] || 1;
    const t = (d - w.cum[i - 1]) / seg;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  draw() {
    const vt = this.engine.vt;
    const dt = Math.max(0, vt - this.lastVt);
    this.lastVt = vt;
    for (const m of [this.act, this.err]) for (const [k, v] of m) m.set(k, Math.max(0, v - dt * 1.6));
    for (const [k, v] of this.heat) this.heat.set(k, Math.max(0, v - dt * 2.5));
    if (!this.c.visible()) return;
    if (this.c.fit() || this.nodes.size === 0) this.layout();
    if (this.c.w < 40 || this.c.h < 40) return;
    const g = this.c.g;
    const { w, h } = this.c;
    g.clearRect(0, 0, w, h);
    g.fillStyle = UI.bg;
    g.fillRect(0, 0, w, h);
    // точечная сетка, как в редакторах схем
    g.fillStyle = '#23272e';
    for (let x = 10; x < w; x += 20) for (let y = 10; y < h; y += 20) g.fillRect(x, y, 1.2, 1.2);
    const e = this.engine;
    const builtNode = (id: WorkshopId) => e.built(id);
    // провода
    for (const wr of this.wires.values()) {
      const ok = builtNode(wr.from) && builtNode(wr.to);
      const k = Math.min(this.build.get(wr.from) ?? 1, this.build.get(wr.to) ?? 1);
      const drawK = smooth(clamp01((k - 0.5) / 0.5));
      if (drawK <= 0) continue;
      const heat = this.heat.get(wr.id) ?? 0;
      g.save();
      g.lineWidth = 2;
      g.strokeStyle = ok ? mix('#47505c', UI.exec, heat * 0.8) : '#3a3f47';
      if (!ok) g.setLineDash([5, 5]);
      g.beginPath();
      const last = drawK >= 1 ? wr.len : wr.len * drawK;
      let acc = 0;
      g.moveTo(wr.pts[0].x, wr.pts[0].y);
      for (let i = 1; i < wr.pts.length; i++) {
        const segLen = wr.cum[i] - wr.cum[i - 1];
        if (acc + segLen > last) {
          const p = this.pointAt(wr, last / wr.len);
          g.lineTo(p.x, p.y);
          break;
        }
        g.lineTo(wr.pts[i].x, wr.pts[i].y);
        acc += segLen;
      }
      g.stroke();
      g.restore();
    }
    // импульсы
    this.pulses = this.pulses.filter((p) => (vt - p.t0) / p.dur < 1.25);
    for (const p of this.pulses) {
      const wr = this.wires.get(p.wire);
      if (!wr) continue;
      const raw = (vt - p.t0) / p.dur;
      if (raw < 0) continue;
      if (raw >= 1 && !p.done) {
        p.done = true;
        p.onArrive?.();
      }
      const ease = p.kind === 'routine' ? easeInOutSine : easeInOutCubic;
      const s = ease(Math.min(1, raw)) * p.stopAt;
      const fade = raw <= 1 ? 1 : Math.max(0, 1 - (raw - 1) * 4);
      if (p.kind !== 'routine') this.heat.set(wr.id, Math.max(this.heat.get(wr.id) ?? 0, 0.9));
      const col = p.kind === 'error' ? UI.err : p.kind === 'routine' ? '#9fb7d0' : p.kind === 'reply' ? '#7fc4ff' : UI.exec;
      const r = p.kind === 'routine' ? 2.4 : 4.6;
      const tail = p.kind === 'routine' ? 3 : 9;
      for (let k = tail; k >= 0; k--) {
        const sk = Math.max(0, s - k * (p.kind === 'routine' ? 0.012 : 0.014) * (260 / Math.max(60, wr.len)));
        const pt = this.pointAt(wr, p.reverse ? 1 - sk : sk);
        g.globalAlpha = fade * (1 - k / (tail + 1)) * (p.kind === 'routine' ? 0.75 : 1);
        g.fillStyle = col;
        g.beginPath();
        g.arc(pt.x, pt.y, r * (1 - (k / (tail + 1)) * 0.5), 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    // блоки
    for (const [id, n] of this.nodes) this.drawNode(id, n);
    this.followActive();
  }

  /** узкий экран: цех, куда сейчас пришёл приказ, сам подъезжает в окно */
  private followActive() {
    const sc = this.scroller;
    if (sc.scrollWidth <= sc.clientWidth + 4) return;
    let best: WorkshopId | null = null;
    let bv = 0.6;
    for (const [id, v] of this.act) if (v > bv) ((bv = v), (best = id));
    if (!best || best === this.followId) return;
    this.followId = best;
    const n = this.nodes.get(best);
    if (!n) return;
    const L = sc.scrollLeft,
      W = sc.clientWidth;
    if (n.x - n.w / 2 < L + 8 || n.x + n.w / 2 > L + W - 8) sc.scrollTo({ left: Math.max(0, n.x - W / 2), behavior: 'smooth' });
  }

  private drawNode(id: WorkshopId, n: { x: number; y: number; w: number; h: number }) {
    const g = this.c.g;
    const e = this.engine;
    const built = e.built(id);
    const k = smooth(this.build.get(id) ?? 1);
    if (k <= 0.001) return;
    const act = smooth(this.act.get(id) ?? 0);
    const err = smooth(this.err.get(id) ?? 0);
    const x = n.x - n.w / 2,
      y = n.y - n.h / 2;
    g.save();
    g.globalAlpha = k;
    g.translate(n.x, n.y);
    g.scale(0.9 + 0.1 * k, 0.9 + 0.1 * k);
    g.translate(-n.x, -n.y);
    const head = Math.round(n.h * 0.38);
    // тело
    roundRect(g, x, y, n.w, n.h, 6);
    g.fillStyle = built ? UI.node : '#1b1e23';
    g.fill();
    // шапка
    g.save();
    roundRect(g, x, y, n.w, n.h, 6);
    g.clip();
    g.fillStyle = built ? mix('#353c47', UI.exec, act * 0.55) : '#22262c';
    if (err > 0) g.fillStyle = mix(g.fillStyle as string, UI.err, err * 0.8);
    g.fillRect(x, y, n.w, head);
    g.restore();
    // рамка
    roundRect(g, x, y, n.w, n.h, 6);
    g.lineWidth = act > 0.05 || err > 0.05 ? 2 : 1;
    g.strokeStyle = err > 0.05 ? UI.err : act > 0.05 ? mix('#4a525e', UI.exec, act) : built ? '#4a525e' : '#3a3f47';
    if (!built) g.setLineDash([4, 4]);
    g.stroke();
    g.setLineDash([]);
    const fs = Math.max(11, Math.round(n.h * 0.2));
    g.font = `600 ${fs}px ${FONT_UI}`;
    g.textBaseline = 'middle';
    g.fillStyle = built ? UI.text : UI.faint;
    g.fillText(WORKSHOPS[id].title, x + 9, y + head / 2 + 1);
    // строка состояния
    g.font = `500 ${Math.max(10, fs - 2)}px ${FONT_MONO}`;
    const lines = built ? this.info(id) : [err > 0.05 ? 'цех не построен' : `появится на этапе ${WORKSHOPS[id].stage}`];
    g.fillStyle = built ? UI.dim : err > 0.05 ? UI.err : UI.faint;
    lines.slice(0, 2).forEach((l, i) => g.fillText(fit(g, l, n.w - 16), x + 9, y + head + (n.h - head) * (lines.length > 1 ? 0.3 + i * 0.42 : 0.5)));
    g.restore();
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function fit(g: CanvasRenderingContext2D, s: string, maxW: number) {
  if (g.measureText(s).width <= maxW) return s;
  while (s.length > 1 && g.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

function mix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16),
    pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const gg = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bb = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return '#' + ((1 << 24) | (r << 16) | (gg << 8) | bb).toString(16).slice(1);
}
