// Прохожий: манекен идёт по тротуару, а через парк бежит. Каждый раз, когда нога встаёт на землю,
// он шлёт звуковому цеху заявку «шаг»: где, по чему (бетон или трава) и бежит ли.
// Ходьба процедурная: бедро, голень и руки качаются по фазе шага, корпус слегка покачивается.
import * as THREE from 'three';
import { Mannequin } from './mannequin';

export type StepEvent = { pos: THREE.Vector3; surface: 'бетон' | 'трава'; running: boolean; foot: 'L' | 'R' };

type Leg = { a: THREE.Vector3; b: THREE.Vector3; run: boolean; len: number };

export class Walker {
  readonly man: Mannequin;
  private legs: Leg[] = [];
  private total = 0;
  s = 0;
  phase = 0;
  running = false;
  speed = 0;
  steps = 0;
  onStep: ((e: StepEvent) => void) | null = null;
  private heading = 0;
  /** путь по кругу (как по умолчанию) или один раз: дошёл до конца — стоит */
  loop = true;

  constructor(parent: THREE.Object3D, path: { p: [number, number]; run: boolean }[], label: string | null = 'Прохожий') {
    this.man = new Mannequin({ height: 1.78, label: label ?? undefined, color: '#c2bdb4' });
    parent.add(this.man);
    this.setRoute(path, true);
  }

  /** новый путь (для сцен): идёт с его начала; loop: false — после последней точки останавливается (07.12) */
  setRoute(path: { p: [number, number]; run: boolean }[], loop: boolean) {
    this.legs = [];
    this.total = 0;
    this.loop = loop;
    const n = loop ? path.length : path.length - 1;
    for (let i = 0; i < n; i++) {
      const a = new THREE.Vector3(path[i].p[0], 0, path[i].p[1]);
      const nx = path[(i + 1) % path.length];
      const b = new THREE.Vector3(nx.p[0], 0, nx.p[1]);
      const len = a.distanceTo(b);
      this.legs.push({ a, b, run: path[i].run, len });
      this.total += len;
    }
    this.s = 0;
    this.speed = 0;
    this.heading = this.legs.length ? Math.atan2(this.legs[0].b.x - this.legs[0].a.x, this.legs[0].b.z - this.legs[0].a.z) : 0;
    this.place(0);
  }
  /** дошёл до конца пути (если путь не по кругу) */
  get arrived() {
    return !this.loop && this.s >= this.total - 1e-3;
  }

  get surface(): 'бетон' | 'трава' {
    const z = Math.abs(this.man.position.z);
    return z <= 7.05 ? 'бетон' : 'трава';
  }

  private at(s: number) {
    let d = this.loop ? ((s % this.total) + this.total) % this.total : Math.min(Math.max(0, s), this.total - 1e-6);
    for (const l of this.legs) {
      if (d <= l.len) return { p: l.a.clone().lerp(l.b, d / l.len), dir: l.b.clone().sub(l.a).normalize(), run: l.run };
      d -= l.len;
    }
    const l = this.legs[0];
    return { p: l.a.clone(), dir: l.b.clone().sub(l.a).normalize(), run: l.run };
  }

  private place(dt: number) {
    const q = this.at(this.s);
    this.man.position.set(q.p.x, 0, q.p.z);
    const want = Math.atan2(q.dir.x, q.dir.z);
    let d = want - this.heading;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.heading += dt > 0 ? d * Math.min(1, dt * 7) : d;
    this.man.rotation.y = this.heading;
    return q;
  }

  /** один такт: пройти, поставить кости, отдать шаги */
  update(dt: number) {
    const q = this.at(this.s);
    // путь не по кругу: к концу замедляется и встаёт (за последние ~0,7 м)
    const left = this.loop ? 99 : this.total - this.s;
    const targetSpeed = left <= 0.02 ? 0 : Math.min(q.run ? 3.4 : 1.35, 2.0 * left);
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3);
    this.running = this.speed > 2.4;
    const stride = this.running ? 1.05 : 0.68; // длина шага, м
    this.s = this.loop ? this.s + this.speed * dt : Math.min(this.total, this.s + this.speed * dt);
    this.place(dt);
    const prev = this.phase;
    this.phase = (this.phase + (this.speed * dt) / (2 * stride)) % 1;
    // нога встала на землю: левая на четверти цикла, правая на трёх четвертях
    const crossed = (x: number) => (prev < x && this.phase >= x) || (prev > this.phase && (prev < x || this.phase >= x));
    for (const [x, foot] of [
      [0.25, 'L'],
      [0.75, 'R'],
    ] as const) {
      if (crossed(x)) {
        this.steps++;
        const f = this.man.bone(foot === 'L' ? 'footL' : 'footR');
        const pos = new THREE.Vector3();
        f.getWorldPosition(pos);
        pos.y = 0.05;
        this.onStep?.({ pos, surface: this.surface, running: this.running, foot });
      }
    }
    this.pose();
  }

  private pose() {
    const m = this.man;
    const k = Math.min(1, Math.max(0, (this.speed - 1.3) / 2)); // 0 — идёт, 1 — бежит
    // встал (путь не по кругу кончился) — размах шага уходит в ноль, а не застывает на полушаге (07.12)
    const g = Math.min(1, this.speed / 0.9);
    const A = (0.42 + 0.3 * k) * g;
    const ph = this.phase * Math.PI * 2;
    for (const [side, off] of [
      ['L', 0],
      ['R', Math.PI],
    ] as const) {
      const a = ph + off;
      m.bone(`thigh${side}`).rotation.set(-A * Math.sin(a), 0, 0);
      m.bone(`shin${side}`).rotation.set((0.55 + 0.75 * k) * g * Math.max(0, Math.cos(a)) + 0.08, 0, 0);
      m.bone(`foot${side}`).rotation.set(-0.15 * g * Math.sin(a), 0, 0);
      m.bone(`upperArm${side}`).rotation.set((0.35 + 0.35 * k) * g * Math.sin(a), 0, side === 'L' ? 0.08 : -0.08);
      m.bone(`foreArm${side}`).rotation.set(-0.25 - 1.0 * k, 0, 0);
    }
    m.bone('pelvis').position.y = 0.98 * (m.height / 1.8) - 0.025 * g * Math.abs(Math.cos(ph * 2)) - 0.05 * k;
    m.bone('spine').rotation.set(0.04 + 0.16 * k, 0.06 * g * Math.sin(ph), 0);
    m.bone('head').rotation.set(-0.04 - 0.1 * k, 0, 0);
  }
}

/** Путь прохожего в квартале: по тротуару пешком, обратно через парк бегом. */
export const WALK_PATH: { p: [number, number]; run: boolean }[] = [
  { p: [-30, 5.6], run: false },
  { p: [18, 5.6], run: false },
  { p: [19.5, 7.2], run: true },
  { p: [18, 9.6], run: true },
  { p: [-30, 9.6], run: true },
  { p: [-31.5, 7.5], run: false },
];
