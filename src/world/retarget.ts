// Одна запись на разные тела (этап 7). Запись «сесть в машину и взяться за руль» сделана один раз —
// для манекена 1,80 м: путь таза и повороты каждого сустава по кадрам. В записи размечено, что чего
// касается (docs/карта/тела.md): ладони — руля, таз — сиденья, голова не выше
// крыши. Без подгонки запись играет как есть: у низкого руки не дотягиваются до руля, высокий упирается
// головой в крышу. С подгонкой запись играет так же, а движок догибает только нужные суставы:
// руки — к точкам касания на руле, спину — чтобы голова прошла под крышей.
import * as THREE from 'three';
import { Mannequin, type BoneName } from './mannequin';
import { SEATS, STEER, WHEEL, buildCarMesh, buildWheelVisual } from './car';
import { LAYER, setLayer } from '../viz/view';

const FPS = 30;
const FRAMES = 120;
const BONES: BoneName[] = ['pelvis', 'spine', 'chest', 'neck', 'head', 'shoulderL', 'upperArmL', 'foreArmL', 'handL', 'shoulderR', 'upperArmR', 'foreArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
/** крыша изнутри (в координатах машины от земли) и точки хвата на руле — «на десять и два» */
const ROOF_IN = 1.38;
const GRIP = (side: 1 | -1) => new THREE.Vector3(STEER.x + side * 0.16, STEER.y + 0.08, STEER.z - 0.03);
/** с какого кадра в записи размечено касание руля */
const GRIP_FROM = 78;
/** дверь водителя: открыта на 60° до кадра 50 (садится — кадры 15–55), закрывается за 30 кадров */
const DOOR_OPEN = (60 * Math.PI) / 180;
const DOOR_SHUT_FROM = 52;
const DOOR_SHUT_LEN = 28;

export type Clip = { pelvis: Float32Array; yaw: Float32Array; rot: Float32Array };

/** «Записать» движение один раз — на эталонного манекена 1,80 м (как актёр в костюме записи). */
export function recordSitClip(): Clip {
  const m = new Mannequin({ height: 1.8 });
  const car = new THREE.Group();
  car.add(m);
  const pelvis = new Float32Array(FRAMES * 3);
  const yaw = new Float32Array(FRAMES);
  const rot = new Float32Array(FRAMES * BONES.length * 4);
  const ease = (x: number) => x * x * (3 - 2 * x);
  const seat = SEATS.driver;
  for (let f = 0; f < FRAMES; f++) {
    const k1 = ease(Math.min(1, Math.max(0, (f - 15) / 40))); // садится
    const k2 = ease(Math.min(1, Math.max(0, (f - 55) / 25))); // берётся за руль
    const out = new THREE.Vector3(seat.x + 0.8, 0.98, seat.z + 0.1);
    const inn = new THREE.Vector3(seat.x, seat.y + 0.02, seat.z);
    const p = out.clone().lerp(inn, k1);
    p.y = THREE.MathUtils.lerp(0.98, inn.y, Math.min(1, k1 * 1.3));
    const y = THREE.MathUtils.lerp(-Math.PI / 2, 0, k1);
    m.restPose();
    m.position.set(p.x, p.y - 0.98, p.z);
    m.rotation.set(0, y, 0);
    m.bone('spine').rotation.x = -0.08 * k1;
    m.bone('neck').rotation.x = -0.05 * k1;
    car.updateWorldMatrix(true, true);
    for (const side of ['L', 'R'] as const) {
      const sx = side === 'L' ? 0.11 : -0.11;
      // стопы: от земли у машины к педалям
      const footOut = new THREE.Vector3(p.x + (side === 'L' ? 0.1 : -0.1) * Math.sin(y + Math.PI / 2), 0.08, p.z + 0.1);
      const footIn = new THREE.Vector3(seat.x + sx, 0.28, seat.z + 0.78);
      const kneeOut = footOut.clone().add(new THREE.Vector3(0, 0.5, 0.3));
      const kneeIn = new THREE.Vector3(seat.x + sx, 1.0, seat.z + 0.55);
      m.reach(side, 'leg', footOut.lerp(footIn, k1), kneeOut.lerp(kneeIn, k1));
      // руки: от бёдер к рулю
      const rest = new THREE.Vector3(seat.x + (side === 'L' ? 0.2 : -0.2), 0.62, seat.z + 0.25);
      const grip = GRIP(side === 'L' ? 1 : -1);
      const pole = new THREE.Vector3(seat.x + (side === 'L' ? 0.45 : -0.45), 0.6, seat.z + 0.2);
      m.reach(side, 'arm', rest.lerp(grip, k2), pole);
    }
    const pb = new THREE.Vector3();
    m.bone('pelvis').getWorldPosition(pb);
    pelvis.set([pb.x, pb.y, pb.z], f * 3);
    yaw[f] = y;
    BONES.forEach((b, i) => {
      const q = m.bone(b).quaternion;
      rot.set([q.x, q.y, q.z, q.w], (f * BONES.length + i) * 4);
    });
  }
  return { pelvis, yaw, rot };
}

type Body = { man: Mannequin; car: THREE.Group; door: THREE.Object3D | undefined; threads: THREE.Line[]; marks: THREE.Mesh[]; roofMark: THREE.Mesh; label: string };

export class RetargetDemo {
  readonly clip = recordSitClip();
  readonly bodies: Body[] = [];
  t = 0;
  playing = false;
  retarget = false;
  /** для окна «Свойства»: расстояния до касаний */
  report: { label: string; handL: number; handR: number; head: number; bent: string }[] = [];
  readonly group = new THREE.Group();

  constructor(parent: THREE.Object3D, at: THREE.Vector3[], heights: number[], labels: string[]) {
    parent.add(this.group);
    at.forEach((p, i) => {
      const car = new THREE.Group();
      const mesh = buildCarMesh('sedan', i === 0 ? '#8a6d4c' : '#4c6a8a');
      car.add(mesh);
      for (const [x, z] of [
        [WHEEL.x, WHEEL.zF],
        [-WHEEL.x, WHEEL.zF],
        [WHEEL.x, WHEEL.zR],
        [-WHEEL.x, WHEEL.zR],
      ]) {
        const w = buildWheelVisual();
        w.position.set(x, WHEEL.r, z);
        car.add(w);
      }
      car.position.copy(p);
      car.rotation.y = Math.PI / 2;
      car.userData.kind = 'машина';
      this.group.add(car);
      const man = new Mannequin({ height: heights[i], label: labels[i], color: i === 0 ? '#d4c2a8' : '#b9c0c8' });
      car.add(man);
      const dbg = new THREE.Group();
      const marks: THREE.Mesh[] = [];
      const threads: THREE.Line[] = [];
      for (const side of [1, -1] as const) {
        const mk = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshBasicMaterial({ color: '#5cc98a', depthTest: false }));
        mk.position.copy(GRIP(side));
        mk.renderOrder = 995;
        dbg.add(mk);
        marks.push(mk);
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#e5534b', depthTest: false }));
        ln.renderOrder = 995;
        ln.frustumCulled = false;
        dbg.add(ln);
        threads.push(ln);
      }
      const roofMark = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e5534b', depthTest: false, side: THREE.DoubleSide }));
      roofMark.renderOrder = 995;
      roofMark.visible = false;
      dbg.add(roofMark);
      setLayer(dbg, LAYER.helpers);
      car.add(dbg);
      this.bodies.push({ man, car, door: mesh.userData.door as THREE.Object3D | undefined, threads, marks, roofMark, label: labels[i] });
    });
    this.apply(0);
  }

  play(retarget: boolean) {
    this.retarget = retarget;
    this.t = 0;
    this.playing = true;
  }

  get frame() {
    return Math.min(FRAMES - 1, Math.floor(this.t * FPS));
  }

  tick(dt: number) {
    if (this.playing) {
      this.t += dt;
      if (this.t * FPS >= FRAMES - 1) this.playing = false;
    }
    this.apply(this.frame);
  }

  private apply(f: number) {
    const C = this.clip;
    this.report = [];
    // 07.12 (садился сквозь закрытую дверь): дверь водителя открыта, пока манекен садится, и закрывается, когда он на сиденье
    const shut = Math.min(1, Math.max(0, (f - DOOR_SHUT_FROM) / DOOR_SHUT_LEN));
    const doorAng = -DOOR_OPEN * (1 - shut * shut * (3 - 2 * shut));
    for (const b of this.bodies) {
      if (b.door) b.door.rotation.y = doorAng;
      const m = b.man;
      const s = m.height / 1.8;
      BONES.forEach((bn, i) => {
        const o = (f * BONES.length + i) * 4;
        m.bone(bn).quaternion.set(C.rot[o], C.rot[o + 1], C.rot[o + 2], C.rot[o + 3]);
      });
      // таз — туда же, куда в записи (касание «таз — сиденье»)
      m.rotation.set(0, C.yaw[f], 0);
      m.position.set(C.pelvis[f * 3], C.pelvis[f * 3 + 1] - 0.98 * s, C.pelvis[f * 3 + 2]);
      b.car.updateWorldMatrix(true, true);
      const toCar = new THREE.Matrix4().copy(b.car.matrixWorld).invert();
      const headTop = () => {
        const h = new THREE.Vector3();
        m.bone('head').localToWorld(h.set(0, 0.22 * s, 0));
        return h.applyMatrix4(toCar).y;
      };
      const parts: string[] = [];
      const contacts = f >= GRIP_FROM;
      if (this.retarget && contacts) {
        // голова под крышей: догибаем спину назад ровно настолько, насколько нужно
        let over = headTop() - (ROOF_IN - 0.02);
        if (over > 0) {
          const torso = 0.75 * s;
          const ang = Math.acos(Math.max(0.5, 1 - over / torso)) + 0.02;
          m.bone('spine').rotation.x -= ang;
          m.bone('neck').rotation.x += ang * 0.6;
          m.updateWorldMatrix(true, true);
          over = headTop() - (ROOF_IN - 0.02);
          parts.push(`спина назад ${Math.round((ang * 180) / Math.PI)}°`);
        }
        // руки не хватает (низкий) — корпус чуть вперёд, ровно настолько, чтобы рука достала
        const armLen = (m.lengths.upperArm + m.lengths.foreArm + 0.08 * s) * 0.985;
        let lean = 0;
        for (let it = 0; it < 12; it++) {
          let far = 0;
          for (const side of [1, -1] as const) {
            const sh = new THREE.Vector3();
            m.bone(side === 1 ? 'upperArmL' : 'upperArmR').getWorldPosition(sh);
            far = Math.max(far, sh.distanceTo(GRIP(side).applyMatrix4(b.car.matrixWorld)) - armLen);
          }
          if (far <= 0) break;
          lean += 0.04;
          m.bone('spine').rotation.x += 0.04;
          m.updateWorldMatrix(true, true);
        }
        if (lean > 0) parts.push(`корпус вперёд ${Math.round((lean * 180) / Math.PI)}°`);
        // руки — к точкам касания на руле (двухзвенная подгонка), остальное — как в записи
        for (const side of [1, -1] as const) {
          const L = side === 1 ? 'L' : 'R';
          const grip = GRIP(side).applyMatrix4(b.car.matrixWorld);
          const pole = new THREE.Vector3(SEATS.driver.x + side * 0.45, 0.6, SEATS.driver.z + 0.2).applyMatrix4(b.car.matrixWorld);
          // ладонь — на точку касания: запястье ставим на длину кисти раньше
          const sh = new THREE.Vector3();
          m.bone(side === 1 ? 'upperArmL' : 'upperArmR').getWorldPosition(sh);
          const wrist = grip.clone().addScaledVector(grip.clone().sub(sh).normalize(), -0.08 * s);
          // три уточнения: ладонь оказалась не точно на руле — сдвигаем цель запястья на эту разницу
          for (let it = 0; it < 4; it++) {
            m.reach(L, 'arm', wrist, pole);
            const palm = new THREE.Vector3();
            m.bone(side === 1 ? 'handL' : 'handR').localToWorld(palm.set(0, -0.08 * s, 0));
            wrist.add(grip.clone().sub(palm));
          }
        }
        parts.push('руки к рулю');
      }
      m.updateWorldMatrix(true, true);
      // нити от ладоней к точкам касания
      const dist: number[] = [];
      [1, -1].forEach((side, i) => {
        const hand = new THREE.Vector3();
        m.bone(side === 1 ? 'handL' : 'handR').localToWorld(hand.set(0, -0.08 * s, 0));
        const handCar = hand.applyMatrix4(toCar);
        const grip = GRIP(side as 1 | -1);
        const d = handCar.distanceTo(grip);
        dist.push(d);
        const ln = b.threads[i];
        (ln.geometry.attributes.position as THREE.BufferAttribute).setXYZ(0, handCar.x, handCar.y, handCar.z);
        (ln.geometry.attributes.position as THREE.BufferAttribute).setXYZ(1, grip.x, grip.y, grip.z);
        ln.geometry.attributes.position.needsUpdate = true;
        ln.visible = contacts;
        (ln.material as THREE.LineBasicMaterial).color.set(d < 0.035 ? '#5cc98a' : '#e5534b');
        b.marks[i].visible = contacts;
        (b.marks[i].material as THREE.MeshBasicMaterial).color.set(d < 0.035 ? '#5cc98a' : '#f0a43a');
      });
      const top = headTop();
      const through = top - ROOF_IN;
      b.roofMark.visible = through > 0.005;
      if (b.roofMark.visible) {
        const hp = new THREE.Vector3();
        m.bone('head').getWorldPosition(hp);
        hp.applyMatrix4(toCar);
        b.roofMark.position.set(hp.x, ROOF_IN + 0.08, hp.z);
      }
      this.report.push({ label: b.label, handL: dist[0], handR: dist[1], head: through, bent: parts.length ? parts.join(', ') : 'ничего' });
    }
  }
}
