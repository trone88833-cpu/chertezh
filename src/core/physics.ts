// Цех «Физика»: тела и столкновения. Считает готовая библиотека Rapier (её можно назвать в видео
// так: «считать столкновения нам помогает готовая библиотека»), а наш цех ведёт список тел, шаг,
// и отдаёт миру положения между тактами для плавной картинки.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { LIGHT, TICK } from '../config';
import type { Engine, TickSystem } from './engine';

export type PhysBody = {
  name: string;
  body: RAPIER.RigidBody;
  prevP: THREE.Vector3;
  curP: THREE.Vector3;
  prevQ: THREE.Quaternion;
  curQ: THREE.Quaternion;
  /** предмет мира, который следует за телом */
  obj?: THREE.Object3D;
};

let ready: Promise<void> | null = null;
export function initPhysics() {
  if (!ready) ready = RAPIER.init();
  return ready;
}
export { RAPIER };

export class Physics implements TickSystem {
  readonly ws = 'physics' as const;
  readonly phase = 'physics' as const;
  world!: RAPIER.World;
  readonly bodies: PhysBody[] = [];
  /** подшагов на такт: на ПК 4, в лёгком режиме 2 */
  substeps = LIGHT ? 2 : 4;
  /** вызывается перед каждым подшагом (удары ракеткой, газ машины) */
  beforeStep: ((dt: number) => void)[] = [];
  afterStep: ((dt: number) => void)[] = [];
  contacts = 0;
  stepNo = 0;
  private eventQueue!: RAPIER.EventQueue;
  onContact: ((a: RAPIER.Collider, b: RAPIER.Collider) => void) | null = null;

  reset() {
    if (this.world) this.world.free();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = TICK / this.substeps;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.bodies.length = 0;
    this.beforeStep = [];
    this.afterStep = [];
    this.contacts = 0;
    this.stepNo = 0;
    this.onContact = null;
  }

  track(name: string, body: RAPIER.RigidBody, obj?: THREE.Object3D): PhysBody {
    const t = body.translation();
    const r = body.rotation();
    const p = new THREE.Vector3(t.x, t.y, t.z);
    const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const pb: PhysBody = { name, body, prevP: p.clone(), curP: p.clone(), prevQ: q.clone(), curQ: q.clone(), obj };
    this.bodies.push(pb);
    return pb;
  }

  tick(_e: Engine) {
    for (const b of this.bodies) {
      b.prevP.copy(b.curP);
      b.prevQ.copy(b.curQ);
    }
    const dt = this.world.timestep;
    for (let i = 0; i < this.substeps; i++) {
      for (const f of this.beforeStep) f(dt);
      this.world.step(this.eventQueue);
      this.stepNo++;
      this.eventQueue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        this.contacts++;
        if (this.onContact) {
          const a = this.world.getCollider(h1);
          const b = this.world.getCollider(h2);
          if (a && b) this.onContact(a, b);
        }
      });
      for (const f of this.afterStep) f(dt);
    }
    for (const b of this.bodies) {
      const t = b.body.translation();
      const r = b.body.rotation();
      b.curP.set(t.x, t.y, t.z);
      b.curQ.set(r.x, r.y, r.z, r.w);
    }
  }

  /** Убрать тело из списка цеха (само тело удаляет его владелец). */
  untrack(pb: PhysBody) {
    const i = this.bodies.indexOf(pb);
    if (i >= 0) this.bodies.splice(i, 1);
  }
  removeStep(fn: (dt: number) => void) {
    this.beforeStep = this.beforeStep.filter((f) => f !== fn);
  }

  /** Перенести положения тел в мир с учётом доли такта (плавно на 60 к/с). */
  sync(alpha: number) {
    for (const b of this.bodies) {
      if (!b.obj) continue;
      b.obj.position.lerpVectors(b.prevP, b.curP, alpha);
      b.obj.quaternion.slerpQuaternions(b.prevQ, b.curQ, alpha);
    }
  }
}
