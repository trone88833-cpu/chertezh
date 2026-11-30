// Машина: своя модель (кузов из профиля, стёкла, колёса, фары) и тело физики на подвеске
// (контроллер машины Rapier: четыре колеса-луча, пружины, сцепление шин).
// Как в больших играх: вес из таблицы влияет на столкновения, а разгон задан отдельной колонкой —
// сила мотора = разгон × масса, поэтому лёгкая и тяжёлая машина разгоняются одинаково.
import * as THREE from 'three';
import { RAPIER, type Physics, type PhysBody } from '../core/physics';
import { chrome, glass, nameTag, paint, rubber, std } from '../viz/materials';

export type CarModelId = 'sedan' | 'coupe';

export type CarRow = {
  имя: string;
  модель: CarModelId;
  масса: number; // кг
  разгон: number; // м/с²
  сцепление: number; // коэффициент шин
  мотор: string; // звук мотора (появится со звуковым цехом)
  цвет: string;
};

type Dims = { L: number; W: number; roofY: number; wsZ: number; roofF: number; roofB: number; rearZ: number };
const DIMS: Record<CarModelId, Dims> = {
  sedan: { L: 4.7, W: 1.8, roofY: 1.44, wsZ: 0.72, roofF: -0.25, roofB: -1.05, rearZ: -1.75 },
  coupe: { L: 4.4, W: 1.82, roofY: 1.3, wsZ: 0.55, roofF: -0.35, roofB: -0.95, rearZ: -1.6 },
};
export const WHEEL = { r: 0.34, w: 0.24, zF: 1.42, zR: -1.42, x: 0.78 };
export const BODY_Y = 0.62; // высота центра тела физики над землёй в покое

/** Построить модель машины (то, что лежит «на диске» в файле модели). Начало — земля под центром. */
export function buildCarMesh(model: CarModelId, color: string): THREE.Group {
  const d = DIMS[model];
  const g = new THREE.Group();
  const hl = d.L / 2;
  const s = new THREE.Shape();
  const arch = (cx: number) => {
    s.lineTo(cx - 0.42, 0.24);
    s.lineTo(cx - 0.42, 0.34);
    s.absarc(cx, 0.34, 0.42, Math.PI, 0, true);
    s.lineTo(cx + 0.42, 0.24);
  };
  s.moveTo(-hl + 0.05, 0.3);
  arch(WHEEL.zR);
  arch(WHEEL.zF);
  s.lineTo(hl - 0.05, 0.3);
  s.quadraticCurveTo(hl + 0.06, 0.42, hl + 0.02, 0.62);
  s.lineTo(hl - 0.1, 0.76);
  s.quadraticCurveTo(hl - 0.75, 0.86, d.wsZ, 0.93);
  s.lineTo(d.rearZ + 0.15, 0.97);
  s.quadraticCurveTo(-hl + 0.1, 0.97, -hl + 0.02, 0.86);
  s.lineTo(-hl - 0.02, 0.62);
  s.quadraticCurveTo(-hl - 0.04, 0.4, -hl + 0.05, 0.3);
  const bodyGeo = new THREE.ExtrudeGeometry(s, { depth: d.W - 0.1, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 14 });
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.translate((d.W - 0.1) / 2, 0, 0);
  const body = new THREE.Mesh(bodyGeo, paint(color));
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  // стеклянный верх: лобовое, боковые, заднее
  const c = new THREE.Shape();
  c.moveTo(d.wsZ, 0.93);
  c.quadraticCurveTo(d.wsZ - 0.5, d.roofY - 0.12, d.roofF, d.roofY);
  c.lineTo(d.roofB, d.roofY + 0.01);
  c.quadraticCurveTo(d.roofB - 0.42, d.roofY - 0.04, d.rearZ, 0.97);
  c.lineTo(d.wsZ, 0.93);
  const cabGeo = new THREE.ExtrudeGeometry(c, { depth: d.W - 0.34, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 12 });
  cabGeo.rotateY(-Math.PI / 2);
  cabGeo.translate((d.W - 0.34) / 2, 0, 0);
  const cab = new THREE.Mesh(cabGeo, glass('#1a2a35', 0.5));
  cab.castShadow = true;
  g.add(cab);
  // крыша и стойки окраской кузова
  const roof = new THREE.Mesh(new THREE.BoxGeometry(d.W - 0.3, 0.05, d.roofF - d.roofB + 0.1), paint(color));
  roof.position.set(0, d.roofY + 0.03, (d.roofF + d.roofB) / 2);
  roof.castShadow = true;
  g.add(roof);
  const pillar = (z: number, y0: number) => {
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, d.roofY - y0, 0.09), paint(color));
      p.position.set(sx * (d.W / 2 - 0.19), (d.roofY + y0) / 2, z);
      g.add(p);
    }
  };
  pillar((d.roofF + d.roofB) / 2 - 0.05, 0.95);
  // фары и фонари
  const head = std('#f4f1e8', 0.2, 0, { emissive: '#fff6dd', emissiveIntensity: 0.6 });
  const tail = std('#7a0d10', 0.3, 0, { emissive: '#ff2020', emissiveIntensity: 0.35 });
  for (const sx of [-1, 1]) {
    const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), head);
    hlm.position.set(sx * 0.6, 0.7, hl - 0.03);
    g.add(hlm);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), tail);
    tl.position.set(sx * 0.6, 0.78, -hl + 0.02);
    g.add(tl);
  }
  // решётка и бамперы тёмным пластиком
  const dark = std('#18191b', 0.6);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.04), dark);
  grille.position.set(0, 0.55, hl + 0.03);
  g.add(grille);
  // салон: сиденья и руль (на руль ложатся руки водителя)
  const seatMat = std('#2a2c30', 0.85);
  for (const [sx, sz] of [
    [SEATS.driver.x, SEATS.driver.z],
    [-SEATS.driver.x, SEATS.driver.z],
  ]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), seatMat);
    base.position.set(sx, 0.45, sz + 0.05);
    g.add(base);
    const backr = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.62, 0.1), seatMat);
    backr.position.set(sx, 0.78, sz - 0.24);
    backr.rotation.x = -0.18;
    g.add(backr);
  }
  const bench = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.5), seatMat);
  bench.position.set(0, 0.47, SEATS.rear.z + 0.05);
  g.add(bench);
  const benchBack = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.55, 0.1), seatMat);
  benchBack.position.set(0, 0.78, SEATS.rear.z - 0.26);
  benchBack.rotation.x = -0.2;
  g.add(benchBack);
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 28), std('#1c1d20', 0.6));
  wheelRing.position.set(STEER.x, STEER.y, STEER.z);
  wheelRing.rotation.x = STEER.tilt;
  g.add(wheelRing);
  g.name = model;
  return g;
}

/** Места в салоне (координаты модели: земля под центром, вперёд +z, влево +x). */
export const SEATS = { driver: { x: 0.38, y: 0.5, z: 0.0 }, rear: { x: -0.36, y: 0.52, z: -0.95 } };
export const STEER = { x: 0.38, y: 0.92, z: 0.48, tilt: -0.45 };

/** Колесо только для картинки (машины без физики, этап 7). */
export function buildWheelVisual(): THREE.Object3D {
  return buildWheel().pivot;
}

/** Колесо: шина и диск; поворачивается узлом-«рулём», крутится сама шина. */
function buildWheel(): { pivot: THREE.Object3D; spin: THREE.Object3D } {
  const pivot = new THREE.Object3D();
  const spin = new THREE.Object3D();
  pivot.add(spin);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL.r, WHEEL.r, WHEEL.w, 28).rotateZ(Math.PI / 2), rubber());
  tire.castShadow = true;
  spin.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, WHEEL.w + 0.01, 20).rotateZ(Math.PI / 2), chrome());
  spin.add(rim);
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(WHEEL.w + 0.02, 0.035, 0.18), std('#7d828a', 0.35, 0.8));
    sp.rotation.x = (i / 5) * Math.PI * 2;
    spin.add(sp);
  }
  return { pivot, spin };
}

/** Сколько байт займёт модель в памяти видеокарты (вершины и индексы) — настоящий счёт по геометрии. */
export function meshBytes(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((m) => {
    const g = (m as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!g) return;
    for (const a of Object.values(g.attributes)) n += (a as THREE.BufferAttribute).array.byteLength;
    if (g.index) n += g.index.array.byteLength;
  });
  return n;
}

type Drive = { path: THREE.Vector3[]; idx: number; vmax: number; done: boolean; onArrive?: () => void; doneAt: number };

/** Коробка передач: передаточные числа и главная пара. Обороты мотора физика отдаёт звуку. */
const GEARS = [0, 3.5, 2.1, 1.45, 1.1, 0.9];
const FINAL = 3.7;
const RED_RPM = 6500;
/** «Погазовать на месте»: обороты по времени (холостые → предел → холостые), 7 секунд. */
export const REV_PROFILE: [number, number][] = [
  [0, 0.2],
  [0.8, 0.2],
  [3.6, 1.0],
  [4.4, 1.0],
  [7.0, 0.2],
];

export class Car {
  readonly root = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  readonly pb: PhysBody;
  readonly vc: RAPIER.DynamicRayCastVehicleController;
  private wheels: { pivot: THREE.Object3D; spin: THREE.Object3D }[] = [];
  drive: Drive | null = null;
  readonly name: string;
  readonly tag: THREE.Object3D;
  throttle = 0;
  /** обороты мотора: 0,2 — холостые, 1,0 — предел */
  rpm = 0.2;
  gear = 1;
  /** нажатие газа 0…1 */
  load = 0;
  /** газуем на месте (нейтраль): время от начала, с */
  rev: number | null = null;
  constructor(
    readonly row: CarRow,
    mesh: THREE.Group,
    phys: Physics,
    at: THREE.Vector3,
    yaw: number,
  ) {
    this.name = row.имя;
    const visual = new THREE.Group();
    mesh.position.y = -BODY_Y;
    visual.add(mesh);
    for (let i = 0; i < 4; i++) {
      const w = buildWheel();
      visual.add(w.pivot);
      this.wheels.push(w);
    }
    this.root.add(visual);
    this.root.userData.kind = 'машина';
    this.tag = nameTag(`${row.имя} · ${row.масса} кг`);
    this.tag.position.set(0, 1.45, 0);
    this.root.add(this.tag);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const w = phys.world;
    this.body = w.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, BODY_Y + 0.05, at.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setCanSleep(false)
        .setAngularDamping(0.6)
        .setLinearDamping(0.05),
    );
    w.createCollider(RAPIER.ColliderDesc.cuboid(0.88, 0.32, DIMS[row.модель].L / 2 - 0.05).setMass(row.масса).setFriction(0.6).setRestitution(0.15), this.body);
    this.vc = w.createVehicleController(this.body);
    const pts: [number, number][] = [
      [WHEEL.x, WHEEL.zF],
      [-WHEEL.x, WHEEL.zF],
      [WHEEL.x, WHEEL.zR],
      [-WHEEL.x, WHEEL.zR],
    ];
    for (const [x, z] of pts) this.vc.addWheel({ x, y: -0.08, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.2, WHEEL.r);
    for (let i = 0; i < 4; i++) {
      this.vc.setWheelSuspensionStiffness(i, 40);
      this.vc.setWheelSuspensionCompression(i, 4);
      this.vc.setWheelSuspensionRelaxation(i, 5);
      this.vc.setWheelMaxSuspensionForce(i, row.масса * 9.81 * 2.5);
      this.vc.setWheelFrictionSlip(i, row.сцепление);
    }
    this.pb = phys.track(row.имя, this.body, this.root);
    phys.beforeStep.push(this.stepFn);
  }

  private stepFn = (dt: number) => this.control(dt);

  /** Убрать машину из мира и из физики. */
  dispose(phys: Physics) {
    phys.removeStep(this.stepFn);
    phys.untrack(this.pb);
    phys.world.removeVehicleController(this.vc);
    phys.world.removeRigidBody(this.body);
    (this.tag as { element?: Element }).element?.remove();
    this.root.removeFromParent();
  }

  get speed() {
    return Math.abs(this.vc.currentVehicleSpeed());
  }

  /** Поехать по точкам; vmax — м/с. */
  driveTo(path: THREE.Vector3[], vmax: number, onArrive?: () => void) {
    this.drive = { path, idx: 0, vmax, done: false, onArrive, doneAt: 0 };
  }

  /** Водитель-автопилот: руль на следующую точку, газ до нужной скорости, тормоз у цели. */
  private control(dt: number) {
    const m = this.row.масса;
    let steer = 0,
      force = 0,
      brake = m * 0.02;
    const d = this.drive;
    if (d && !d.done) {
      const p = this.body.translation();
      const pos = new THREE.Vector3(p.x, 0, p.z);
      let target = d.path[d.idx];
      while (d.idx < d.path.length - 1 && pos.distanceTo(target) < 3.2) target = d.path[++d.idx];
      const r = this.body.rotation();
      const inv = new THREE.Quaternion(r.x, r.y, r.z, r.w).invert();
      const local = target.clone().sub(pos).applyQuaternion(inv);
      steer = THREE.MathUtils.clamp(Math.atan2(local.x, Math.max(0.5, local.z)) * 1.2, -0.55, 0.55);
      const last = d.idx === d.path.length - 1;
      const dist = pos.distanceTo(target);
      const want = last ? Math.min(d.vmax, Math.max(0, dist - 0.5) * 0.9) : d.vmax;
      const v = this.vc.currentVehicleSpeed();
      if (v < want) force = this.row.разгон * m * Math.min(1, (want - v) * 0.8 + 0.3);
      brake = v > want + 1 ? m * 0.08 : 0;
      if (last && dist < 1.2) {
        d.done = true;
        d.onArrive?.();
      }
    }
    this.throttle = force;
    this.engineRpm(dt, force);
    for (let i = 0; i < 4; i++) {
      this.vc.setWheelSteering(i, i < 2 ? steer : 0);
      this.vc.setWheelEngineForce(i, i >= 2 ? force / 2 : 0);
      this.vc.setWheelBrake(i, brake);
    }
    this.vc.updateVehicle(dt);
  }

  /** Обороты мотора: от скорости колёс и передачи; на нейтрали — от педали газа. */
  private engineRpm(dt: number, force: number) {
    let target: number;
    if (this.rev !== null) {
      this.rev += dt;
      const P = REV_PROFILE;
      const t = this.rev;
      const i = Math.min(P.length - 1, Math.max(1, P.findIndex((q) => q[0] >= t)));
      const [ta, na] = P[i - 1],
        [tb, nb] = P[i];
      target = t >= P[P.length - 1][0] ? 0.2 : na + (nb - na) * Math.min(1, Math.max(0, (t - ta) / (tb - ta)));
      // газ нажат, пока обороты растут и держатся на пределе; отпущен — когда падают
      this.load = t > P[1][0] && t < P[3][0] ? 1 : 0;
      this.gear = 0;
      if (t > P[P.length - 1][0] + 0.5) this.rev = null;
    } else {
      const v = Math.abs(this.vc.currentVehicleSpeed());
      if (this.gear === 0) this.gear = 1;
      const rpmAt = (g: number) => ((v / (2 * Math.PI * WHEEL.r)) * GEARS[g] * FINAL * 60) / RED_RPM;
      if (rpmAt(this.gear) > 0.8 && this.gear < 5) this.gear++;
      else if (this.gear > 1 && rpmAt(this.gear) < 0.32) this.gear--;
      this.load = Math.min(1, force / (this.row.разгон * this.row.масса));
      target = Math.max(0.2 + 0.12 * this.load * (v < 1 ? 1 : 0), rpmAt(this.gear));
    }
    this.rpm += (target - this.rpm) * Math.min(1, dt * (target > this.rpm ? 7 : 3.5));
  }

  /** Колёса: положение подвески, поворот руля, вращение. */
  updateWheels() {
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const cp = this.vc.wheelChassisConnectionPointCs(i)!;
      const len = this.vc.wheelSuspensionLength(i) ?? 0.2;
      w.pivot.position.set(cp.x, cp.y - len, cp.z);
      w.pivot.rotation.y = this.vc.wheelSteering(i) ?? 0;
      w.spin.rotation.x = this.vc.wheelRotation(i) ?? 0;
    }
  }
}
