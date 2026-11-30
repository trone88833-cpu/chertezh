// «Машинное отделение» — плата движка: цеха-блоки с экранами, провода-дорожки и импульсы.
// Общий язык картинки изнанки:
//   • цех — блок с подписью, над ним экран, на экране его работа;
//   • импульс — бусина со шлейфом, бежит по проводу с разгоном и торможением;
//   • приказ (тёплый) крупнее и ярче, рабочий такт исполнителя (холодный) — мелкий поток;
//   • пустой цех — серый пунктир; приказ упирается в него и вспыхивает красным.
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { PAL, WORKSHOPS, type WorkshopId } from '../config';
import { edgesOf, emissiveMat, lineMat, polyline, segments, shellMat, setShellColor } from './materials';
import { TextLabel } from './text';
import { Screen } from './screen';
import { LAYER, setLayer } from './view';
import { clamp01, easeInOutCubic, easeInOutSine, smooth } from './anim';
import type { Engine, EngineEvent, Phase } from '../core/engine';
import { PHASE_WS } from '../core/engine';

/** передний край стола мира (координата z сцены) */
export const WORLD_FRONT_Z = -7;

export type NodeDef = {
  id: WorkshopId;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** ширина экрана в пикселях холста */
  px?: number;
};

/**
 * Раскладка платы. Цех — «стойка»: экран с работой цеха на передней грани, подпись на цоколе.
 * Ближний ряд — исполнитель и его помощники (скрипт, таблицы, загрузчик, диск; перед ними имена→числа
 * и память). Дальний ряд — цеха, которые работают на мир: физика, анимация, кадр, звук, тела. За ними мир.
 */
export const LAYOUT: NodeDef[] = [
  { id: 'script', x: -32, z: 16, w: 9, d: 4, h: 4.2 },
  { id: 'exec', x: -16, z: 16, w: 12, d: 5, h: 4.8, px: 1800 },
  { id: 'hash', x: -16, z: 27, w: 9, d: 3.4, h: 3.0 },
  { id: 'tables', x: 0.5, z: 16, w: 10, d: 4, h: 4.2 },
  { id: 'loader', x: 14.5, z: 16, w: 9, d: 4, h: 4.2 },
  { id: 'disk', x: 27.5, z: 16, w: 7, d: 4, h: 4.2 },
  { id: 'memory', x: 21, z: 27, w: 17, d: 3.4, h: 3.0, px: 2000 },
  { id: 'physics', x: -24, z: 0, w: 10, d: 4, h: 4.2 },
  { id: 'anim', x: -12, z: 0, w: 9.5, d: 4, h: 4.2 },
  { id: 'render', x: 0, z: 0, w: 10, d: 4, h: 4.4 },
  { id: 'sound', x: 12, z: 0, w: 9.5, d: 4, h: 4.2 },
  { id: 'bodies', x: 24, z: 0, w: 9.5, d: 4, h: 4.2 },
];

const Y_TRACE = 0.07;
const PLINTH = 1.0; // высота цоколя с подписью

export class Workshop extends THREE.Group {
  readonly def: NodeDef;
  readonly title: TextLabel;
  readonly sub: TextLabel;
  readonly screen: Screen;
  private shell: THREE.ShaderMaterial;
  private edgeMat: LineMaterial;
  private plateMat: LineMaterial;
  private body = new THREE.Group();
  private errLabel: TextLabel;
  built = true;
  /** активность 0…1 — цех «дышит», когда работает */
  breath = 0;
  /** вспышка ошибки 0…1 */
  err = 0;
  /** проявление цеха (постройка на камеру) 0…1 */
  buildK = 1;
  /** скрыт целиком */
  hiddenWs = false;

  constructor(def: NodeDef) {
    super();
    this.def = def;
    this.name = def.id;
    this.position.set(def.x, 0, def.z);
    const info = WORKSHOPS[def.id];
    const { w, h, d } = def;

    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(0, h / 2, 0);
    this.shell = shellMat(PAL.cold, { base: 0.08, rim: 0.32 });
    const block = new THREE.Mesh(geo, this.shell);
    block.renderOrder = 2;
    this.body.add(block);
    this.edgeMat = lineMat(PAL.cold, 2.0, 1, 1.5);
    this.body.add(edgesOf(geo, this.edgeMat));
    // линия цоколя на передней грани
    const pl = segments([-w / 2, PLINTH, d / 2 + 0.01, w / 2, PLINTH, d / 2 + 0.01], this.edgeMat);
    this.body.add(pl);
    this.add(this.body);

    // плата-основание чуть шире блока, с «ножками» как у микросхемы
    const pos: number[] = [];
    const y = 0.03;
    const pw = w + 1.2,
      pd = d + 1.2;
    pos.push(-pw / 2, y, -pd / 2, pw / 2, y, -pd / 2, pw / 2, y, -pd / 2, pw / 2, y, pd / 2, pw / 2, y, pd / 2, -pw / 2, y, pd / 2, -pw / 2, y, pd / 2, -pw / 2, y, -pd / 2);
    const pins = Math.max(3, Math.round(w / 1.1));
    for (let i = 0; i < pins; i++) {
      const x = -w / 2 + 0.6 + ((w - 1.2) * i) / (pins - 1);
      pos.push(x, y, d / 2, x, y, d / 2 + 0.6);
      pos.push(x, y, -d / 2, x, y, -d / 2 - 0.6);
    }
    this.plateMat = lineMat(PAL.coldDim, 1.2, 0.8, 1.1);
    this.add(segments(pos, this.plateMat));

    // экран — передняя грань над цоколем
    const sw = w - 0.7,
      sh = h - PLINTH - 0.35;
    const s = new Screen(sw, sh, def.px ?? Math.round(1500 * (sw / 9)));
    s.position.set(0, PLINTH + 0.15 + sh / 2, d / 2 + 0.03);
    this.add(s);
    this.screen = s;

    // подпись на цоколе
    this.title = new TextLabel(info.title, { size: 0.62, font: 'head', weight: 700, color: PAL.paper, letterSpacing: 0.08, glow: 0.92 });
    this.title.position.set(0, PLINTH / 2, d / 2 + 0.04);
    this.add(this.title);
    this.sub = new TextLabel(info.sub ?? '', { size: 0.46, color: PAL.hint, weight: 600 });
    this.sub.position.set(0, 0.02, d / 2 + 1.25);
    this.sub.rotation.x = -Math.PI / 2;
    this.add(this.sub);

    this.errLabel = new TextLabel('ЦЕХ НЕ ПОСТРОЕН', { size: 0.55, color: PAL.red, weight: 800, letterSpacing: 0.1, bg: 'rgba(30,4,8,0.85)', border: PAL.red, pad: 0.4, billboard: true });
    this.errLabel.position.set(0, h + 1.1, 0);
    this.add(this.errLabel);

    setLayer(this, LAYER.board);
    this.title.layers.set(LAYER.labels);
    this.sub.layers.set(LAYER.labels);
    this.errLabel.layers.set(LAYER.labels);
  }

  /** точка входа провода на краю платы: сторона и смещение вдоль стороны */
  port(side: 'n' | 's' | 'e' | 'w', offset = 0): THREE.Vector3 {
    const { w, d } = this.def;
    const p = new THREE.Vector3();
    if (side === 's') p.set(offset, Y_TRACE, d / 2 + 0.6);
    if (side === 'n') p.set(offset, Y_TRACE, -d / 2 - 0.6);
    if (side === 'e') p.set(w / 2 + 0.6, Y_TRACE, offset);
    if (side === 'w') p.set(-w / 2 - 0.6, Y_TRACE, offset);
    return p.add(this.position);
  }

  center(yK = 0.5): THREE.Vector3 {
    return new THREE.Vector3(this.def.x, this.def.h * yK, this.def.z);
  }

  /** середина экрана в координатах сцены — для наезда камеры */
  screenCenter(): THREE.Vector3 {
    return this.screen.getWorldPosition(new THREE.Vector3());
  }

  setBuilt(b: boolean) {
    this.built = b;
    this.screen.invalidate();
  }

  update(vt: number, dt: number) {
    this.visible = !this.hiddenWs;
    const k = this.buildK;
    const b = this.built;
    this.breath = Math.max(0, this.breath - dt * 1.8);
    this.err = Math.max(0, this.err - dt * 0.9);
    const breathe = b ? 0.5 + 0.5 * Math.sin(vt * 2.2) : 0;
    const act = smooth(this.breath);
    const col = new THREE.Color(b ? PAL.cold : PAL.grey);
    if (b && act > 0) col.lerp(new THREE.Color(PAL.warm), act * 0.5);
    if (this.err > 0) col.lerp(new THREE.Color(PAL.red), smooth(this.err));
    setShellColor(this.shell, col);
    this.shell.uniforms.uOpacity.value = (b ? 0.85 + 0.3 * act + 0.06 * breathe : 0.45 + this.err * 0.6) * k;
    this.shell.uniforms.uRim.value = b ? 0.32 + 0.4 * act : 0.18;
    this.edgeMat.color.copy(col).multiplyScalar(b ? 1.62 + 1.1 * act + 1.2 * this.err : 0.85 + 1.8 * this.err);
    this.edgeMat.opacity = Math.min(1, k * 1.5);
    this.edgeMat.dashed = !b;
    this.edgeMat.dashSize = 0.45;
    this.edgeMat.gapSize = 0.3;
    this.edgeMat.needsUpdate = true;
    this.plateMat.opacity = 0.8 * k;
    this.plateMat.color.set(b ? PAL.coldDim : PAL.grey).multiplyScalar(b ? 1.1 : 0.7);
    // постройка: стойка вырастает из платы
    this.body.scale.y = Math.max(0.01, smooth(k));
    this.title.setColor(b ? PAL.paper : PAL.grey);
    this.title.setOpacity(smooth(clamp01(k * 1.6 - 0.6)));
    this.sub.setOpacity(b ? 0.95 * k : 0);
    this.errLabel.setOpacity(!b && this.err > 0.02 ? Math.min(1, this.err * 2) : 0);
    this.screen.setOpacity(b ? smooth(clamp01(k * 2 - 1)) : 0);
  }
}

/** Провод-дорожка: путь по плате с закруглёнными углами. Может «прокладываться» на камеру. */
export class Wire {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  points: THREE.Vector3[];
  private cum: number[] = [];
  total = 0;
  readonly line: Line2;
  readonly mat: LineMaterial;
  drawK = 1;
  heat = 0;
  built = true;
  /** для проводов в мир: конечная точка следует за предметом */
  dynamicEnd: (() => THREE.Vector3 | null) | null = null;
  private basePoints: THREE.Vector3[];

  constructor(id: string, from: string, to: string, pts: THREE.Vector3[]) {
    this.id = id;
    this.from = from;
    this.to = to;
    this.basePoints = pts;
    this.points = roundCorners(pts, 1.1);
    this.recalc();
    this.mat = lineMat(PAL.coldDim, 2.0, 0.9, 1.2);
    this.line = polyline(this.points, this.mat);
    this.line.renderOrder = 1;
    setLayer(this.line, LAYER.wires);
  }

  private recalc() {
    this.cum = [0];
    for (let i = 1; i < this.points.length; i++) this.cum.push(this.cum[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    this.total = this.cum[this.cum.length - 1];
  }

  hidden = false;

  setDynamicEnd(get: (() => THREE.Vector3 | null) | null) {
    this.dynamicEnd = get;
    if (!get) {
      this.points = roundCorners(this.basePoints, 1.1);
      this.recalc();
      const arr: number[] = [];
      for (const p of this.points) arr.push(p.x, p.y, p.z);
      this.line.geometry.setPositions(arr);
      this.line.computeLineDistances();
    }
  }

  /** обновить хвост провода к движущемуся предмету */
  refreshDynamic() {
    if (!this.dynamicEnd) return;
    const end = this.dynamicEnd();
    if (!end) return;
    const pts = this.basePoints.slice();
    const last = pts[pts.length - 1];
    const mid = new THREE.Vector3((last.x + end.x) / 2, Math.max(last.y, end.y) + 1.2, (last.z + end.z) / 2);
    const curve = new THREE.QuadraticBezierCurve3(last.clone(), mid, end);
    this.points = roundCorners(pts, 1.1).concat(curve.getPoints(16).slice(1));
    this.recalc();
    const arr: number[] = [];
    for (const p of this.points) arr.push(p.x, p.y, p.z);
    this.line.geometry.setPositions(arr);
    this.line.computeLineDistances();
  }

  pointAt(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const d = clamp01(s) * this.total;
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < d) i++;
    const a = this.points[i - 1];
    const b = this.points[i];
    const seg = this.cum[i] - this.cum[i - 1] || 1;
    return out.copy(a).lerp(b, (d - this.cum[i - 1]) / seg);
  }

  update(dt: number) {
    this.heat = Math.max(0, this.heat - dt * 2.5);
    const c = new THREE.Color(this.built ? PAL.coldDim : PAL.grey).lerp(new THREE.Color(PAL.warm), smooth(this.heat) * 0.6);
    this.mat.color.copy(c).multiplyScalar(this.built ? 1.25 + this.heat * 1.2 : 0.8);
    this.mat.opacity = this.built ? 0.85 : 0.45;
    this.mat.dashed = !this.built;
    this.mat.dashSize = 0.6;
    this.mat.gapSize = 0.5;
    this.mat.needsUpdate = true;
    const segs = this.points.length - 1;
    (this.line.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.max(0, Math.round(segs * clamp01(this.drawK)));
    this.line.visible = !this.hidden && this.drawK > 0.001;
  }
}

function roundCorners(pts: THREE.Vector3[], r: number): THREE.Vector3[] {
  if (pts.length < 3) return pts.map((p) => p.clone());
  const out: THREE.Vector3[] = [pts[0].clone()];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1],
      b = pts[i],
      c = pts[i + 1];
    const ab = b.clone().sub(a);
    const bc = c.clone().sub(b);
    const rr = Math.min(r, ab.length() / 2, bc.length() / 2);
    const p1 = b.clone().sub(ab.normalize().multiplyScalar(rr));
    const p2 = b.clone().add(bc.normalize().multiplyScalar(rr));
    const curve = new THREE.QuadraticBezierCurve3(p1, b.clone(), p2);
    out.push(...curve.getPoints(6));
  }
  out.push(pts[pts.length - 1].clone());
  return out;
}

type PulseKind = 'routine' | 'command' | 'reply' | 'error' | 'tether';
type Pulse = {
  wire: Wire;
  t0: number;
  dur: number;
  kind: PulseKind;
  reverse: boolean;
  stopAt: number; // 1 — до конца; <1 — упирается и гаснет (пустой цех)
  done: boolean;
  onArrive?: () => void;
};

const PULSE_STYLE: Record<PulseKind, { color: string; size: number; trail: number; k: number }> = {
  routine: { color: PAL.cold, size: 0.11, trail: 4, k: 2.4 },
  command: { color: PAL.warm, size: 0.36, trail: 12, k: 4.5 },
  reply: { color: PAL.cold, size: 0.3, trail: 7, k: 3 },
  error: { color: PAL.red, size: 0.36, trail: 12, k: 4.5 },
  tether: { color: PAL.cold, size: 0.045, trail: 3, k: 2.2 },
};

/** Все импульсы рисуются одним набором бусин (дёшево и для телефона). */
export class Pulses {
  readonly mesh: THREE.InstancedMesh;
  private list: Pulse[] = [];
  private tmp = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private c = new THREE.Color();
  constructor(capacity = 3000) {
    const mat = emissiveMat('#ffffff', 1);
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    setLayer(this.mesh, LAYER.wires);
    for (let i = 0; i < capacity; i++) this.mesh.setColorAt(i, this.c.set(0xffffff));
  }

  fire(wire: Wire, vt: number, kind: PulseKind, opts: { dur?: number; reverse?: boolean; stopAt?: number; onArrive?: () => void } = {}) {
    const speed = kind === 'routine' || kind === 'tether' ? 26 : 16; // м/с
    const dur = opts.dur ?? Math.max(0.35, Math.min(1.6, wire.total / speed));
    this.list.push({ wire, t0: vt, dur, kind, reverse: !!opts.reverse, stopAt: opts.stopAt ?? 1, done: false, onArrive: opts.onArrive });
  }

  clear() {
    this.list.length = 0;
    this.mesh.count = 0;
  }

  /** камера — чтобы привязки к предметам мира не лезли в крупный план */
  camPos = new THREE.Vector3();

  update(vt: number) {
    let n = 0;
    const cap = this.mesh.instanceMatrix.count;
    for (const p of this.list) {
      const style = PULSE_STYLE[p.kind];
      const raw = (vt - p.t0) / p.dur;
      if (raw < 0) continue;
      const ease = p.kind === 'routine' || p.kind === 'tether' ? easeInOutSine : easeInOutCubic;
      const s = ease(Math.min(1, raw)) * p.stopAt;
      if (raw >= 1 && !p.done) {
        p.done = true;
        p.onArrive?.();
      }
      // после прихода бусина ещё немного «впитывается» в цех
      const fade = raw <= 1 ? 1 : Math.max(0, 1 - (raw - 1) * 4);
      if (fade <= 0) continue;
      p.wire.heat = Math.max(p.wire.heat, p.kind === 'routine' || p.kind === 'tether' ? 0.15 : 0.9);
      const trail = style.trail;
      for (let k = 0; k < trail && n < cap; k++) {
        const back = k * (p.kind === 'routine' || p.kind === 'tether' ? 0.012 : 0.016) * (p.wire.total > 0 ? 20 / p.wire.total : 1);
        const sk = Math.max(0, s - back);
        if (k > 0 && sk <= 0) break;
        const pos = p.wire.pointAt(p.reverse ? 1 - sk : sk, this.tmp);
        let sz = style.size * (1 - k / trail) * fade * (raw >= 1 ? 1 + (raw - 1) * 2 : 1);
        if (p.kind === 'tether') sz *= smooth(clamp01((pos.distanceTo(this.camPos) - 5) / 7));
        this.m.makeScale(sz, sz, sz).setPosition(pos);
        this.mesh.setMatrixAt(n, this.m);
        this.c.set(style.color).multiplyScalar(style.k * (1 - k / (trail + 1)));
        this.mesh.setColorAt(n, this.c);
        n++;
      }
    }
    this.list = this.list.filter((p) => (vt - p.t0) / p.dur < 1.3);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Board extends THREE.Group {
  readonly ws = new Map<WorkshopId, Workshop>();
  readonly wires = new Map<string, Wire>();
  readonly pulses = new Pulses();
  private engine: Engine | null = null;
  private ring: THREE.Group;
  private ringSegs: THREE.Mesh[] = [];
  /** провод от цеха к его выходу в мир */
  worldEnds = new Map<string, () => THREE.Vector3 | null>();

  constructor() {
    super();
    for (const def of LAYOUT) {
      const w = new Workshop(def);
      this.ws.set(def.id, w);
      this.add(w);
    }
    this.buildWires();
    this.add(this.pulses.mesh);
    this.ring = this.makeRing();
    this.add(this.ring);
  }

  private W(id: WorkshopId) {
    return this.ws.get(id)!;
  }

  private addWire(id: string, from: string, to: string, pts: THREE.Vector3[]) {
    const w = new Wire(id, from, to, pts);
    this.wires.set(id, w);
    this.add(w.line);
    return w;
  }

  private buildWires() {
    const ex = this.W('exec');
    const v = (x: number, z: number) => new THREE.Vector3(x, Y_TRACE, z);
    // исполнитель → цеха дальнего ряда (по очереди каждый такт)
    const back: WorkshopId[] = ['physics', 'anim', 'render', 'sound', 'bodies'];
    back.forEach((id, i) => {
      const t = this.W(id);
      const a = ex.port('n', -4.4 + i * 2.2);
      const b = t.port('s', 0);
      const midZ = 7.8 + (2 - i) * 0.6;
      this.addWire(`exec>${id}`, 'exec', id, [a, v(a.x, midZ), v(b.x, midZ), b]);
    });
    // скрипт → исполнитель
    this.addWire('script>exec', 'script', 'exec', [this.W('script').port('e', 0), ex.port('w', 0)]);
    // исполнитель ↔ имена → числа
    {
      const h = this.W('hash');
      this.addWire('exec>hash', 'exec', 'hash', [ex.port('s', -2), h.port('n', -2)]);
      this.addWire('hash>exec', 'hash', 'exec', [h.port('n', 2), ex.port('s', 2)]);
    }
    // исполнитель ↔ таблицы, исполнитель → загрузчик
    {
      const t = this.W('tables');
      this.addWire('exec>tables', 'exec', 'tables', [ex.port('e', -1), t.port('w', -1)]);
      this.addWire('tables>exec', 'tables', 'exec', [t.port('w', 1), ex.port('e', 1)]);
      const l = this.W('loader');
      const a = ex.port('s', 4.6);
      const b = l.port('s', -3);
      this.addWire('exec>loader', 'exec', 'loader', [a, v(a.x, 21.6), v(b.x, 21.6), b]);
      const b2 = l.port('s', -1.6);
      const a2 = ex.port('s', 3.4);
      this.addWire('loader>exec', 'loader', 'exec', [b2, v(b2.x, 22.6), v(a2.x, 22.6), a2]);
    }
    // загрузчик ↔ диск, загрузчик ↔ память
    {
      const l = this.W('loader');
      const d = this.W('disk');
      this.addWire('loader>disk', 'loader', 'disk', [l.port('e', -1.1), d.port('w', -1.1)]);
      this.addWire('disk>loader', 'disk', 'loader', [d.port('w', 0.3), l.port('e', 0.3)]);
      const m = this.W('memory');
      const a = l.port('s', 1.4);
      const b = m.port('n', -3);
      this.addWire('loader>memory', 'loader', 'memory', [a, v(a.x, 21.2), v(b.x, 21.2), b]);
      const a2 = m.port('n', 5);
      const b2 = l.port('s', 3);
      this.addWire('memory>loader', 'memory', 'loader', [a2, v(a2.x, 20.2), v(b2.x, 20.2), b2]);
    }
    // цеха → мир: выход на передний край стола мира; провод может дотянуться до предмета
    const edgeZ = WORLD_FRONT_Z;
    const toWorld: WorkshopId[] = ['physics', 'anim', 'render', 'sound', 'bodies'];
    toWorld.forEach((id) => {
      const a = this.W(id).port('n', 0);
      this.addWire(`${id}>world`, id, 'world', [a, v(a.x, edgeZ + 0.8), new THREE.Vector3(a.x, 0.62, edgeZ - 0.2)]);
    });
  }

  /** Провод цеха в мир дотягивается до предмета (мяч, машина): функция даёт точку в координатах сцены. */
  setWorldTarget(ws: WorkshopId, get: (() => THREE.Vector3 | null) | null) {
    const w = this.wires.get(`${ws}>world`);
    if (w) w.setDynamicEnd(get);
  }

  /** Кольцо тактов над исполнителем: 30 делений = одна секунда. Горит текущий такт. */
  private makeRing(): THREE.Group {
    const g = new THREE.Group();
    const ex = this.W('exec');
    g.position.set(ex.def.x, ex.def.h + 0.05, ex.def.z);
    const R = 1.75;
    for (let i = 0; i < 30; i++) {
      const a0 = (i / 30) * Math.PI * 2 + 0.02;
      const a1 = ((i + 1) / 30) * Math.PI * 2 - 0.02;
      const geo = new THREE.RingGeometry(R, R + 0.42, 4, 1, a0, a1 - a0);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.MeshBasicMaterial({ color: PAL.coldDim, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
      m.toneMapped = false;
      const mesh = new THREE.Mesh(geo, m);
      g.add(mesh);
      this.ringSegs.push(mesh);
    }
    setLayer(g, LAYER.board);
    return g;
  }

  attachEngine(engine: Engine) {
    this.engine = engine;
    engine.on((ev) => this.onEvent(ev));
  }

  setStage(stage: number, opts: { unbuilt: 'grey' | 'hidden' } = { unbuilt: 'grey' }) {
    for (const [id, w] of this.ws) {
      const b = WORKSHOPS[id].stage <= stage;
      w.setBuilt(b);
      w.hiddenWs = !b && opts.unbuilt === 'hidden';
      w.buildK = 1;
    }
    for (const w of this.wires.values()) {
      const okFrom = w.from === 'world' || this.isBuilt(w.from, stage);
      const okTo = w.to === 'world' || this.isBuilt(w.to, stage);
      w.built = okFrom && okTo;
      w.drawK = 1;
      const hideFrom = w.from !== 'world' && this.ws.get(w.from as WorkshopId)?.hiddenWs;
      const hideTo = w.to !== 'world' && this.ws.get(w.to as WorkshopId)?.hiddenWs;
      w.hidden = !!(hideFrom || hideTo);
    }
  }

  private isBuilt(id: string, stage: number) {
    return WORKSHOPS[id as WorkshopId] ? WORKSHOPS[id as WorkshopId].stage <= stage : true;
  }

  wire(from: string, to: string) {
    return this.wires.get(`${from}>${to}`) ?? null;
  }

  private onEvent(ev: EngineEvent) {
    const e = this.engine!;
    if (ev.type === 'phase') {
      // исполнитель по очереди даёт поработать цеху: мелкий холодный импульс
      const ws = PHASE_WS[ev.phase as Phase];
      const w = this.wire('exec', ws);
      if (w && w.built && w.drawK >= 1 && !w.hidden) {
        const ex = this.W('exec');
        ex.breath = Math.max(ex.breath, 0.25);
        const explain = e.tempo === 'explain';
        this.pulses.fire(w, e.vt, explain ? 'reply' : 'routine', {
          dur: explain ? e.phaseShow * 0.92 : undefined,
          onArrive: () => {
            const t = this.ws.get(ws);
            if (t) t.breath = Math.max(t.breath, 0.35);
            const out = this.wire(ws, 'world');
            if (out && out.built && !out.hidden && out.drawK >= 1 && (ws === 'physics' || ws === 'render')) this.pulses.fire(out, e.vt, 'tether', { dur: 0.45 });
          },
        });
      }
    }
    if (ev.type === 'pulse') {
      const w = this.wires.get(`${ev.from}>${ev.to}`);
      if (!w) return;
      const target = this.ws.get(ev.to as WorkshopId);
      const blocked = target && !target.built;
      this.pulses.fire(w, e.vt, blocked ? 'command' : ev.kind, {
        dur: ev.dur,
        stopAt: blocked ? 0.93 : 1,
        onArrive: () => {
          if (target) {
            if (blocked) target.err = 1;
            else target.breath = 1;
          }
        },
      });
    }
    if (ev.type === 'blocked') {
      const t = this.ws.get(ev.ws);
      if (t) t.err = 1;
    }
  }

  update(vt: number, dt: number, cam: THREE.Camera) {
    for (const w of this.ws.values()) w.update(vt, dt);
    for (const w of this.wires.values()) {
      w.refreshDynamic();
      w.update(dt);
      if (w.dynamicEnd) {
        // привязка к предмету гаснет, когда камера рядом с ним (крупный план мира)
        const end = w.points[w.points.length - 1];
        w.mat.opacity *= smooth(clamp01((end.distanceTo(cam.position) - 5) / 7));
      }
    }
    this.pulses.camPos.copy(cam.position);
    this.pulses.update(vt);
    // кольцо тактов
    const e = this.engine;
    const exBuilt = this.W('exec').built && !this.W('exec').hiddenWs;
    this.ring.visible = exBuilt;
    if (e) {
      const cur = e.tickNo % 30;
      this.ringSegs.forEach((m, i) => {
        const age = (cur - i + 30) % 30; // сколько тактов назад горел
        const k = Math.exp(-age / 3.2);
        const mat = m.material as THREE.MeshBasicMaterial;
        mat.color.set(PAL.coldDim).lerp(new THREE.Color(PAL.warm), k).multiplyScalar(1 + 2.2 * k);
        mat.opacity = 0.35 + 0.65 * k;
      });
    }
  }
}
