// Звуковые зоны в окне мира (отладочный вид): коробки, шары и линии. Включённая зона подсвечена,
// у линии видна точка, из которой сейчас звучит её звук (ближайшая к слушателю).
// 07.12: рёбра — толстые линии постоянной толщины на экране (тонкие линии
// в 1 точку при съёмке ×2 и пересчёте в 1920 почти исчезали), объём зоны залит прозрачным цветом, шар — тремя
// окружностями (вместо густой сетки). Короткий звук зоны в случайной точке — вспышка-кольцо цвета звука в этой
// точке; заявка, отсечённая таблицей мира, — красное кольцо с крестом.
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Zone } from '../audio/city';
import type { SoundSystem } from '../audio/mixer';
import { CAT_COLORS, type Cat } from '../audio/programs';
import { LAYER, setLayer } from './view';

type Item = { zone: Zone; line: LineMaterial; fill: THREE.MeshBasicMaterial | null; dot: THREE.Sprite | null };

const OFF = '#7cbcff'; // выключенная зона — голубая: светлая сливалась со светлой стеной дома (труба)
const ON = '#ffcf5a';

function ringTexture(cross: boolean) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.lineWidth = 22;
  g.beginPath();
  g.arc(64, 64, 48, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 14;
  g.beginPath();
  g.arc(64, 64, 48, 0, Math.PI * 2);
  g.stroke();
  if (cross) {
    g.lineWidth = 10;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(42, 42);
    g.lineTo(86, 86);
    g.moveTo(86, 42);
    g.lineTo(42, 86);
    g.stroke();
  } else {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(64, 64, 13, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(32, 32, 24, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.8)';
  g.lineWidth = 7;
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const POOL = 40;
const WHITE = new THREE.Color('#ffffff');

export class SoundZones {
  readonly group = new THREE.Group();
  private items: Item[] = [];
  private pings: THREE.Sprite[] = [];
  private ringTex = ringTexture(false);
  private cutTex = ringTexture(true);
  private dotTex = dotTexture();
  private res = new THREE.Vector2(1920, 1080);
  /** показывать отсечённые заявки (красный крест в точке зоны) — включают там, где про таблицу мира и рассказывают */
  showCut = false;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  /** толстые отрезки: пары точек → линии постоянной толщины на экране */
  private fat(pts: THREE.Vector3[], width: number) {
    const g = new LineSegmentsGeometry();
    g.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
    const m = new LineMaterial({ color: OFF, linewidth: width, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false });
    m.resolution.copy(this.res);
    const l = new LineSegments2(g, m);
    l.computeLineDistances();
    l.renderOrder = 996;
    l.frustumCulled = false;
    return { l, m };
  }

  build(zones: Zone[]) {
    this.group.clear();
    this.items = [];
    this.pings = [];
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (const z of zones) {
      const s = z.shape;
      if (s.k === 'коробка' && s.max.x - s.min.x > 150) continue; // дождь над всем кварталом не рисуем
      let fill: THREE.MeshBasicMaterial | null = null;
      let dot: THREE.Sprite | null = null;
      let pts: THREE.Vector3[] = [];
      let width = 3.5;
      if (s.k === 'коробка') {
        const a = s.min, b = s.max;
        const c = [V(a.x, a.y, a.z), V(b.x, a.y, a.z), V(b.x, a.y, b.z), V(a.x, a.y, b.z), V(a.x, b.y, a.z), V(b.x, b.y, a.z), V(b.x, b.y, b.z), V(a.x, b.y, b.z)];
        for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) pts.push(c[i], c[j]);
        const size = b.clone().sub(a);
        fill = new THREE.MeshBasicMaterial({ color: OFF, transparent: true, opacity: 0.05, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
        const m = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), fill);
        m.position.copy(a).addScaledVector(size, 0.5);
        m.renderOrder = 995;
        this.group.add(m);
      } else if (s.k === 'шар') {
        // три окружности: по земле (экватор) и две вертикальные
        const N = 96;
        for (let k = 0; k < N; k++) {
          const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
          pts.push(V(Math.cos(a0) * s.r, 0, Math.sin(a0) * s.r).add(s.c), V(Math.cos(a1) * s.r, 0, Math.sin(a1) * s.r).add(s.c));
          pts.push(V(Math.cos(a0) * s.r, Math.sin(a0) * s.r, 0).add(s.c), V(Math.cos(a1) * s.r, Math.sin(a1) * s.r, 0).add(s.c));
          pts.push(V(0, Math.sin(a0) * s.r, Math.cos(a0) * s.r).add(s.c), V(0, Math.sin(a1) * s.r, Math.cos(a1) * s.r).add(s.c));
        }
        fill = new THREE.MeshBasicMaterial({ color: OFF, transparent: true, opacity: 0.05, depthTest: false, depthWrite: false });
        const m = new THREE.Mesh(new THREE.SphereGeometry(s.r, 48, 24), fill);
        m.position.copy(s.c);
        m.renderOrder = 995;
        this.group.add(m);
      } else {
        pts = [s.a.clone(), s.b.clone()];
        width = 5;
        // точка звука на линии — одного размера на экране, как значки источников
        dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color: ON, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true }));
        dot.scale.setScalar(0.028);
        dot.renderOrder = 998;
        this.group.add(dot);
      }
      const { l, m } = this.fat(pts, width);
      this.group.add(l);
      this.items.push({ zone: z, line: m, fill, dot });
    }
    for (let i = 0; i < POOL; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.ringTex, depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true }));
      sp.visible = false;
      sp.renderOrder = 999;
      this.group.add(sp);
      this.pings.push(sp);
    }
    setLayer(this.group, LAYER.sound);
  }

  /** S — звуковой цех (зоны и вспышки берутся из его города), cam — камера, w/h — размер окна мира в точках */
  update(S: SoundSystem | null, cam?: THREE.Vector3, w?: number, h?: number) {
    if (w && h && (w !== this.res.x || h !== this.res.y)) {
      this.res.set(w, h);
      for (const it of this.items) it.line.resolution.copy(this.res);
    }
    for (const it of this.items) {
      const on = it.zone.active;
      it.line.color.set(on ? ON : OFF);
      it.line.opacity = on ? 1 : 0.9;
      if (it.fill) {
        it.fill.color.set(on ? ON : OFF);
        it.fill.opacity = on ? 0.13 : 0.05;
      }
      if (it.dot) {
        // точку у самой камеры не рисуем — она закрыла бы полкадра
        it.dot.visible = on && it.zone.loopVoices.length > 0 && (!cam || cam.distanceTo(it.zone.point) > 1);
        it.dot.position.copy(it.zone.point);
        // размер точки — по собственной громкости её звука (без расстояния): в дождь вода в трубе на 9 дБ громче — точка
        // в 1,7 раза крупнее (07.12)
        const g = it.zone.loopVoices[0]?.gainDb ?? 0;
        it.dot.scale.setScalar(0.026 * Math.pow(10, g / 40));
      }
    }
    // вспышки коротких звуков зон: кольцо растёт и гаснет за секунду
    const city = S?.city;
    let n = 0;
    if (city && S) {
      for (const p of city.pings) {
        if (p.cut && !this.showCut) continue;
        const age = S.time - p.t;
        if (age < 0 || age >= 1 || n >= this.pings.length) continue;
        const sp = this.pings[n++];
        const m = sp.material as THREE.SpriteMaterial;
        m.map = p.cut ? this.cutTex : this.ringTex;
        // цвет звука, разбавленный белым: чистый зелёный «птиц» терялся на траве (07.12)
        m.color.set(p.cut ? '#ff5a52' : CAT_COLORS[p.cat as Cat] ?? '#ffffff');
        if (!p.cut) m.color.lerp(WHITE, 0.45);
        m.opacity = p.cut ? Math.min(1, 1.6 * (1 - age)) : Math.min(1, 1.4 * (1 - age));
        sp.scale.setScalar((p.big ? 0.06 : 0.04) + (p.big ? 0.1 : 0.05) * Math.sqrt(age));
        sp.position.copy(p.pos);
        sp.visible = true;
      }
    }
    for (; n < this.pings.length; n++) this.pings[n].visible = false;
  }

  clear() {
    this.group.clear();
    this.items = [];
    this.pings = [];
  }
}
