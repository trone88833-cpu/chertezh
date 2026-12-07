// Действующие лица «Тарана витрины»: водитель и напарник (манекены с табличками), пистолет и поза
// «напряжённый водитель». Поза — файл анимации на диске (ключевые кадры костей), её грузит загрузчик,
// а цех «Анимация» каждый такт берёт из неё положение костей. Пистолет крепится к кости правой кисти.
import * as THREE from 'three';
import { Mannequin, type BoneName } from './mannequin';
import { BODY_Y, SEATS, STEER, type Car } from './car';
import { std } from '../viz/materials';

/** Клип позы: на каждый кадр — поворот (кватернион) каждой кости. Генерируем один раз при запуске. */
export type Clip = { name: string; fps: number; frames: number; bones: BoneName[]; data: Float32Array; bytes: number };

const CLIP_BONES: BoneName[] = ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

/** «Напряжённый водитель»: корпус подан вперёд, плечи подняты, голова вжата, дыхание частое. */
export function makeTenseClip(): Clip {
  const fps = 30,
    seconds = 4,
    frames = fps * seconds;
  const data = new Float32Array(frames * CLIP_BONES.length * 4);
  const q = new THREE.Quaternion(),
    e = new THREE.Euler();
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    const breath = Math.sin(t * Math.PI * 2 * 0.55); // частое дыхание
    const glance = Math.sin(t * Math.PI * 2 * 0.25); // косится в зеркало
    CLIP_BONES.forEach((b, i) => {
      e.set(0, 0, 0);
      if (b === 'spine') e.set(0.2 + 0.02 * breath, 0, 0);
      if (b === 'chest') e.set(0.16 + 0.025 * breath, 0, 0);
      if (b === 'neck') e.set(-0.32, 0.05 * glance, 0);
      if (b === 'head') e.set(-0.06, 0.12 * glance, 0);
      if (b === 'shoulderL') e.set(0, 0, 0.12 + 0.02 * breath);
      if (b === 'shoulderR') e.set(0, 0, -0.12 - 0.02 * breath);
      q.setFromEuler(e);
      data.set([q.x, q.y, q.z, q.w], (f * CLIP_BONES.length + i) * 4);
    });
  }
  return { name: 'напряжённый водитель', fps, frames, bones: CLIP_BONES, data, bytes: data.byteLength + 256 };
}

/** Пистолет — своя простая модель. */
export function buildPistol(): THREE.Group {
  const g = new THREE.Group();
  const dark = std('#1d1f22', 0.45, 0.6);
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.18), dark);
  slide.position.set(0, 0.02, 0.06);
  g.add(slide);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.1, 0.04), std('#2a2b2e', 0.7));
  grip.position.set(0, -0.03, -0.01);
  grip.rotation.x = 0.25;
  g.add(grip);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  g.name = 'пистолет';
  return g;
}

export class MissionActors {
  readonly driver: Mannequin;
  readonly partner: Mannequin;
  pistol: THREE.Group | null = null;
  car: Car | null = null;
  seated = false;
  tense: Clip | null = null;
  private t = 0;

  constructor(parent: THREE.Object3D, heights: { водитель: number; напарник: number }) {
    this.driver = new Mannequin({ height: heights.водитель, label: 'Водитель', color: '#c9b79f' });
    this.partner = new Mannequin({ height: heights.напарник, label: 'Напарник', color: '#b8bcc4' });
    this.driver.name = 'Водитель';
    this.partner.name = 'Напарник';
    // стоят в метре друг от друга — подпись второго выше на строку, чтобы подписи не налезали
    this.partner.tag?.position.setY(this.partner.tag.position.y + 0.34);
    // стоят на тротуаре у дома, рядом с машиной
    this.driver.position.set(-14.6, 0.14, 4.9);
    this.partner.position.set(-13.4, 0.14, 4.9);
    this.driver.rotation.y = Math.PI;
    this.partner.rotation.y = Math.PI;
    parent.add(this.driver, this.partner);
  }

  /** Посадить в машину: водитель за руль, второй — на заднее сиденье. Мгновенно, как в скриптах больших игр. */
  seat(car: Car) {
    this.car = car;
    this.seated = true;
    const vis = car.root;
    for (const [m, seat] of [
      [this.driver, SEATS.driver],
      [this.partner, SEATS.rear],
    ] as const) {
      vis.add(m);
      m.rotation.set(0, 0, 0);
      const s = m.height / 1.8;
      m.position.set(seat.x, seat.y + 0.02 - BODY_Y - 0.98 * s, seat.z);
    }
  }

  /** Дать предмет в руку: прикрепить к кости правой кисти. */
  attachPistol(to: Mannequin) {
    if (!this.pistol) this.pistol = buildPistol();
    const hand = to.bone('handR');
    hand.add(this.pistol);
    // рукоять в ладони, ствол вперёд вдоль кисти
    this.pistol.position.set(0, -0.12, 0.02);
    this.pistol.rotation.set(Math.PI / 2, 0, 0);
  }

  /** Поза каждый кадр: сидя, ноги к педалям, руки на руль; у напарника рука с пистолетом к голове водителя. */
  pose(dt: number) {
    this.t += dt;
    if (!this.seated || !this.car) {
      for (const m of [this.driver, this.partner]) m.restPose();
      return;
    }
    const car = this.car.root;
    car.updateWorldMatrix(true, true);
    const L = (x: number, y: number, z: number) => new THREE.Vector3(x, y - BODY_Y, z).applyMatrix4(car.matrixWorld);
    for (const m of [this.driver, this.partner]) {
      m.restPose();
      const driver = m === this.driver;
      const seat = driver ? SEATS.driver : SEATS.rear;
      // поза из клипа (если загружен) — у водителя
      if (driver && this.tense) {
        const c = this.tense;
        const f = Math.floor((this.t * c.fps) % c.frames);
        c.bones.forEach((b, i) => {
          const o = (f * c.bones.length + i) * 4;
          m.bone(b).quaternion.set(c.data[o], c.data[o + 1], c.data[o + 2], c.data[o + 3]);
        });
      } else {
        m.bone('spine').rotation.x = -0.08;
        m.bone('neck').rotation.x = -0.05;
      }
      m.updateWorldMatrix(true, true);
      // ноги: бёдра вперёд, стопы на полу у педалей
      for (const side of ['L', 'R'] as const) {
        const sx = side === 'L' ? 0.11 : -0.11;
        m.reach(side, 'leg', L(seat.x + sx, 0.28, seat.z + 0.78), L(seat.x + sx, 1.0, seat.z + 0.55));
      }
      if (driver) {
        // руки на руль «на десять и два»
        const grip = (sx: number) => {
          const c = new THREE.Vector3(STEER.x + sx * 0.16, STEER.y + 0.08, STEER.z - 0.03);
          return L(c.x, c.y, c.z);
        };
        m.reach('L', 'arm', grip(1), L(seat.x + 0.45, 0.6, seat.z + 0.2));
        m.reach('R', 'arm', grip(-1), L(seat.x - 0.45, 0.6, seat.z + 0.2));
      } else {
        m.reach('L', 'arm', L(seat.x + 0.2, 0.62, seat.z + 0.25), L(seat.x + 0.5, 0.6, seat.z));
        if (this.pistol) {
          // рука с пистолетом тянется к голове водителя
          const head = new THREE.Vector3();
          this.driver.bone('head').getWorldPosition(head);
          const toward = head.clone().add(new THREE.Vector3(0, 0.05, 0).applyQuaternion(car.quaternion));
          const shoulder = new THREE.Vector3();
          m.bone('upperArmR').getWorldPosition(shoulder);
          const dir = toward.clone().sub(shoulder);
          const reachTo = shoulder.clone().add(dir.setLength(Math.min(dir.length() - 0.25, 0.56)));
          m.reach('R', 'arm', reachTo, L(seat.x - 0.5, 0.7, seat.z));
        } else m.reach('R', 'arm', L(seat.x - 0.2, 0.62, seat.z + 0.25), L(seat.x - 0.5, 0.6, seat.z));
      }
    }
  }
}
