// Толпа (этап 8): прохожие, которых добавляют десятками, пока кадр не перестанет помещаться в 33 мс.
// Каждый человек — та же нагрузка, что у прохожего в игре: тело в физике (капсула, толкается с другими),
// анимация ходьбы по костям, шаги в звуковом цехе, 30+ деталей в кадре.
import * as THREE from 'three';
import { RAPIER, type Physics } from '../core/physics';
import { Rng } from '../core/rng';
import { Walker, type StepEvent } from './walker';

type Person = { w: Walker; body: RAPIER.RigidBody };

/** маршруты: тротуары и дорожки парка (петли) */
const LOOPS: [number, number][][] = [
  [
    [-60, 5.4],
    [55, 5.4],
    [55, 6.4],
    [-60, 6.4],
  ],
  [
    [-60, -5.6],
    [32, -5.6],
    [32, -6.3],
    [-60, -6.3],
  ],
  [
    [-34, 9],
    [24, 9],
    [24, 28],
    [-34, 28],
  ],
  [
    [-30, 12],
    [20, 12],
    [20, 25],
    [-30, 25],
  ],
];

export class Crowd {
  readonly people: Person[] = [];
  private rng = new Rng('толпа');

  constructor(
    private phys: Physics,
    private parent: THREE.Object3D,
    private onStep: (e: StepEvent) => void,
  ) {
    phys.beforeStep.push(() => this.follow());
  }

  /** добавить n прохожих; вернуть, сколько стало */
  add(n: number, walkers: Walker[]) {
    for (let i = 0; i < n; i++) {
      const loop = LOOPS[this.rng.int(0, LOOPS.length - 1)];
      const off = this.rng.range(-0.4, 0.4);
      const start = this.rng.int(0, loop.length - 1);
      const path = loop.map((_, k) => {
        const p = loop[(start + k) % loop.length];
        return { p: [p[0] + off, p[1] + off * 0.5] as [number, number], run: this.rng.next() < 0.15 };
      });
      const w = new Walker(this.parent, path, null);
      w.s = this.rng.range(0, 120);
      w.update(0);
      w.onStep = this.onStep;
      walkers.push(w);
      const p = w.man.position;
      const body = this.phys.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, 0.95, p.z).lockRotations().setLinearDamping(2).setCanSleep(false));
      this.phys.world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.25).setMass(70).setFriction(0.2), body);
      this.people.push({ w, body });
    }
    return this.people.length;
  }

  /** убрать последних n прохожих (после проверки предела на экране остаются те, кто поместился) */
  remove(n: number, walkers: Walker[]) {
    for (let i = 0; i < n && this.people.length; i++) {
      const p = this.people.pop()!;
      const k = walkers.indexOf(p.w);
      if (k >= 0) walkers.splice(k, 1);
      p.w.man.removeFromParent();
      this.phys.world.removeRigidBody(p.body);
    }
    return this.people.length;
  }

  /** тела в физике идут за анимацией: скорость к месту, где сейчас нога ставит человека */
  private follow() {
    for (const p of this.people) {
      const t = p.body.translation();
      const m = p.w.man.position;
      p.body.setLinvel({ x: (m.x - t.x) * 8, y: 0, z: (m.z - t.z) * 8 }, true);
    }
  }
}
