// Тело манекена из кусков (этап 7): таз, живот, грудь, голова, плечи, предплечья, бёдра, голени, стопы.
// Куски соединены суставами многозвенного тела (Rapier, приведённые координаты — тот же подход, что
// метод Фезерстоуна, docs/карта/тела.md): тело считается целиком, суставы не могут разъехаться.
// Мышцы — наши: в каждом суставе равные и противоположные моменты силы на два соседних куска,
// которые тянут сустав к цели (поза «стоя»). Без мышц — безвольная кукла.
// Равновесие: щиколотки держат тело над стопами; если толчок сильный и точка, где тело может
// остановиться, ушла за стопы, — тело делает шаг туда.
import * as THREE from 'three';
import { RAPIER, type Physics } from '../core/physics';
import { Mannequin, type BoneName } from './mannequin';
import { LAYER, setLayer } from '../viz/view';
import { TICK } from '../config';

/** лёгкие куски утяжеляем по инерции — иначе жёсткая мышца на шаге 1/120 с «разносит» их (обычный приём в играх) */
const MIN_INERTIA = 0.08;

type Part = { name: BoneName; mass: number; r: number; len: number; dir: THREE.Vector3; body?: RAPIER.RigidBody; rest: THREE.Vector3 };
type Joint = { name: string; parent: number; child: number; k: number; d: number; max: number; target: THREE.Quaternion; torque: THREE.Vector3; arrow: THREE.ArrowHelper; anchor: THREE.Vector3 };

const PARTS: [BoneName, number, BoneName | null][] = [
  // кость, масса кг, родитель
  ['pelvis', 11, null],
  ['spine', 8, 'pelvis'],
  ['chest', 15, 'spine'],
  ['neck', 5.5, 'chest'],
  ['upperArmL', 2.2, 'chest'],
  ['foreArmL', 1.8, 'upperArmL'],
  ['upperArmR', 2.2, 'chest'],
  ['foreArmR', 1.8, 'upperArmR'],
  ['thighL', 8, 'pelvis'],
  ['shinL', 3.5, 'thighL'],
  ['footL', 1.2, 'shinL'],
  ['thighR', 8, 'pelvis'],
  ['shinR', 3.5, 'thighR'],
  ['footR', 1.2, 'shinR'],
];

/** сила мышц в суставах: жёсткость Н·м/рад, предел Н·м */
const STRENGTH: Record<string, [number, number]> = {
  spine: [420, 300],
  chest: [380, 260],
  neck: [45, 40],
  upperArmL: [55, 50],
  upperArmR: [55, 50],
  foreArmL: [25, 30],
  foreArmR: [25, 30],
  thighL: [520, 320],
  thighR: [520, 320],
  shinL: [420, 300],
  shinR: [420, 300],
  footL: [480, 160],
  footR: [480, 160],
};

export type DummyMode = 'кукла' | 'мышцы';

export class PhysDummy {
  readonly man: Mannequin;
  readonly parts: Part[] = [];
  readonly joints: Joint[] = [];
  mode: DummyMode = 'мышцы';
  /** стоит на мышцах, а от толчка обмякает — как прохожий в старых играх, который становится куклой */
  limpOnPush = false;
  steps = 0;
  fallen = false;
  /** что сейчас делает тело — для окна «Свойства» */
  state = 'стоит';
  private swing: { leg: 'L' | 'R'; t: number; from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  private home = new THREE.Vector3();
  private arrowsGroup = new THREE.Group();
  readonly com = new THREE.Vector3();
  readonly comVel = new THREE.Vector3();
  pushArrow: THREE.ArrowHelper;
  private pushT = -1;

  constructor(
    phys: Physics,
    parent: THREE.Object3D,
    at: THREE.Vector3,
    yaw: number,
    label: string,
  ) {
    this.man = new Mannequin({ height: 1.8, label, color: '#c9c4bc' });
    this.man.position.copy(at);
    this.man.rotation.y = yaw;
    parent.add(this.man);
    this.man.updateWorldMatrix(true, true);
    this.home.copy(at);
    const W = phys.world;
    const segs = this.man;
    const q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    // куски тела: от сустава вдоль кости
    const inertia: number[] = [];
    for (const [name, mass] of PARTS) {
      const b = segs.bone(name);
      const p = new THREE.Vector3();
      b.getWorldPosition(p);
      const dir = name === 'pelvis' ? new THREE.Vector3(0, 1, 0) : name === 'spine' || name === 'chest' || name === 'neck' ? new THREE.Vector3(0, 1, 0) : name.startsWith('foot') ? new THREE.Vector3(0, -0.15, 1).normalize() : new THREE.Vector3(0, -1, 0);
      const len = name === 'pelvis' ? 0.12 : name === 'spine' ? 0.2 : name === 'chest' ? 0.27 : name === 'neck' ? 0.32 : name.startsWith('upperArm') ? 0.3 : name.startsWith('foreArm') ? 0.42 : name.startsWith('thigh') ? 0.44 : name.startsWith('shin') ? 0.43 : 0.22;
      const r = name === 'pelvis' ? 0.15 : name === 'spine' ? 0.13 : name === 'chest' ? 0.16 : name === 'neck' ? 0.1 : name.startsWith('upperArm') ? 0.05 : name.startsWith('foreArm') ? 0.042 : name.startsWith('thigh') ? 0.075 : name.startsWith('shin') ? 0.055 : 0.05;
      const body = W.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setRotation({ x: q0.x, y: q0.y, z: q0.z, w: q0.w })
          .setLinearDamping(0.05)
          .setAngularDamping(0.4)
          .setCanSleep(false),
      );
      let cd: RAPIER.ColliderDesc;
      if (name.startsWith('foot')) cd = RAPIER.ColliderDesc.cuboid(0.05, 0.035, 0.12).setTranslation(0, -0.04, 0.07);
      else {
        const half = Math.max(0.01, len / 2 - r);
        const mid = dir.clone().multiplyScalar(len / 2);
        const qa = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        cd = RAPIER.ColliderDesc.capsule(half, r).setTranslation(mid.x, mid.y, mid.z).setRotation({ x: qa.x, y: qa.y, z: qa.z, w: qa.w });
      }
      // свои куски друг с другом не сталкиваются (группа 2), с миром — да
      const Ip = Math.max(MIN_INERTIA, mass * ((len * len) / 12 + (r * r) / 4));
      const Ia = Math.max(MIN_INERTIA, (mass * r * r) / 2);
      const axisQ = name.startsWith('foot') ? { x: 0, y: 0, z: 0, w: 1 } : (() => { const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); return { x: q.x, y: q.y, z: q.z, w: q.w }; })();
      inertia.push(Ip);
      cd.setMassProperties(mass, { x: 0, y: 0, z: 0 }, { x: Ip, y: Ia, z: Ip }, axisQ).setFriction(name.startsWith('foot') ? 1.2 : 0.6).setRestitution(0.05).setCollisionGroups((0x0002 << 16) | 0xfffd);
      W.createCollider(cd, body);
      this.parts.push({ name, mass, r, len, dir, body, rest: p.clone() });
    }
    // суставы многозвенного тела
    const idx = (n: BoneName) => this.parts.findIndex((p) => p.name === n);
    for (const [name, , par] of PARTS) {
      if (!par) continue;
      const ci = idx(name),
        pi = idx(par);
      const pb = this.parts[pi].body!,
        cb = this.parts[ci].body!;
      const a1 = this.parts[ci].rest.clone().sub(this.parts[pi].rest).applyQuaternion(q0.clone().invert());
      const jd = RAPIER.JointData.spherical({ x: a1.x, y: a1.y, z: a1.z }, { x: 0, y: 0, z: 0 });
      const j = W.createMultibodyJoint(jd, pb, cb, true);
      j.setContactsEnabled(false);
      const [k, max] = STRENGTH[name] ?? [100, 100];
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.1, 0xf0a43a, 0.06, 0.04);
      this.arrowsGroup.add(arrow);
      // жёсткость и затухание — не больше, чем выдерживает шаг физики для более лёгкого из двух кусков
      const dt = TICK / phys.substeps;
      const I = Math.min(inertia[pi], inertia[ci]);
      const kk = Math.min(k, (0.35 * I) / (dt * dt));
      const dd = Math.min((0.6 * I) / dt, 2 * Math.sqrt(kk * I));
      this.joints.push({ name, parent: pi, child: ci, k: kk, d: dd, max, target: new THREE.Quaternion(), torque: new THREE.Vector3(), arrow, anchor: new THREE.Vector3() });
    }
    // лёгкий изгиб колен — так стоят живые люди
    this.setTarget('shinL', new THREE.Euler(0.12, 0, 0));
    this.setTarget('shinR', new THREE.Euler(0.12, 0, 0));
    this.setTarget('thighL', new THREE.Euler(-0.06, 0, 0));
    this.setTarget('thighR', new THREE.Euler(-0.06, 0, 0));
    this.setTarget('footL', new THREE.Euler(-0.06, 0, 0));
    this.setTarget('footR', new THREE.Euler(-0.06, 0, 0));
    setLayer(this.arrowsGroup, LAYER.helpers);
    parent.add(this.arrowsGroup);
    this.pushArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.8, 0xe5534b, 0.18, 0.12);
    this.pushArrow.visible = false;
    parent.add(this.pushArrow);
    phys.beforeStep.push((dt) => this.muscles(dt));
  }

  private jointOf(name: string) {
    return this.joints.find((j) => j.name === name)!;
  }
  /** цель сустава = как он стоит сейчас */
  freeze(name: string) {
    const j = this.jointOf(name);
    const a = this.parts[j.parent].body!.rotation(),
      b = this.parts[j.child].body!.rotation();
    j.target.set(a.x, a.y, a.z, a.w).invert().multiply(new THREE.Quaternion(b.x, b.y, b.z, b.w));
  }
  setTarget(name: string, e: THREE.Euler) {
    this.jointOf(name).target.setFromEuler(e);
  }

  /** мышцы: каждый подшаг физики — моменты силы в суставах */
  /** толчок, который ещё не отдан физике: сила на один подшаг */
  private pendingPush: { f: THREE.Vector3; at: THREE.Vector3 } | null = null;

  private muscles(dt: number) {
    // у кусков многозвенного тела скорость считает само тело — поэтому мышцы и толчок — силами
    for (const p of this.parts) {
      p.body!.resetForces(true);
      p.body!.resetTorques(true);
    }
    if (this.pendingPush) {
      const chest = this.parts.find((p) => p.name === 'chest')!.body!;
      const f = this.pendingPush.f.clone().divideScalar(dt);
      chest.addForceAtPoint({ x: f.x, y: f.y, z: f.z }, { x: this.pendingPush.at.x, y: this.pendingPush.at.y, z: this.pendingPush.at.z }, true);
      this.pendingPush = null;
    }
    const ragdoll = this.mode === 'кукла';
    const qp = new THREE.Quaternion(),
      qc = new THREE.Quaternion(),
      qrel = new THREE.Quaternion(),
      qerr = new THREE.Quaternion();
    const wp = new THREE.Vector3(),
      wc = new THREE.Vector3(),
      tau = new THREE.Vector3();
    for (const j of this.joints) {
      const pb = this.parts[j.parent].body!,
        cb = this.parts[j.child].body!;
      const a = pb.rotation(),
        b = cb.rotation();
      qp.set(a.x, a.y, a.z, a.w);
      qc.set(b.x, b.y, b.z, b.w);
      qrel.copy(qp).invert().multiply(qc);
      qerr.copy(j.target).multiply(qrel.invert());
      if (qerr.w < 0) qerr.set(-qerr.x, -qerr.y, -qerr.z, -qerr.w);
      const angle = 2 * Math.acos(Math.min(1, qerr.w));
      const s = Math.sqrt(Math.max(1e-9, 1 - qerr.w * qerr.w));
      tau.set(qerr.x / s, qerr.y / s, qerr.z / s).multiplyScalar(angle);
      tau.applyQuaternion(qp);
      const av = pb.angvel(),
        bv = cb.angvel();
      wp.set(av.x, av.y, av.z);
      wc.set(bv.x, bv.y, bv.z);
      const k = ragdoll ? j.k * 0.03 : j.k;
      const d = ragdoll ? j.d * 0.25 : j.d;
      tau.multiplyScalar(k).addScaledVector(wc.sub(wp), -d);
      const lim = ragdoll ? j.max * 0.05 : j.max;
      if (tau.length() > lim) tau.setLength(lim);
      j.torque.copy(tau);
      cb.addTorque({ x: tau.x, y: tau.y, z: tau.z }, true);
      pb.addTorque({ x: -tau.x, y: -tau.y, z: -tau.z }, true);
    }
  }

  /** толкнуть в грудь: импульс Н·с по горизонтали */
  push(dir: THREE.Vector3, impulse: number) {
    if (this.limpOnPush) this.mode = 'кукла';
    const chest = this.parts.find((p) => p.name === 'chest')!.body!;
    const t = chest.translation();
    const at = { x: t.x, y: t.y + 0.12, z: t.z };
    const i = dir.clone().setY(0).normalize().multiplyScalar(impulse);
    this.pendingPush = { f: i, at: new THREE.Vector3(at.x, at.y, at.z) };
    this.pushArrow.position.set(at.x, at.y, at.z).addScaledVector(dir.clone().normalize(), -0.9);
    this.pushArrow.setDirection(dir.clone().normalize());
    this.pushArrow.visible = true;
    this.pushT = 0;
    this.state = impulse > 50 ? 'сильный толчок' : 'толчок';
  }

  /** каждый такт: центр масс, решение «устоять или шагнуть», картинка */
  tick(dt: number) {
    let m = 0;
    this.com.set(0, 0, 0);
    this.comVel.set(0, 0, 0);
    for (const p of this.parts) {
      const t = p.body!.translation(),
        v = p.body!.linvel();
      this.com.x += t.x * p.mass;
      this.com.y += t.y * p.mass;
      this.com.z += t.z * p.mass;
      this.comVel.x += v.x * p.mass;
      this.comVel.y += v.y * p.mass;
      this.comVel.z += v.z * p.mass;
      m += p.mass;
    }
    this.com.divideScalar(m);
    this.comVel.divideScalar(m);
    if (this.pushT >= 0) {
      this.pushT += dt;
      if (this.pushT > 0.6) {
        this.pushArrow.visible = false;
        this.pushT = -1;
      }
    }
    const head = this.parts.find((p) => p.name === 'neck')!.body!.translation();
    if (head.y < 0.9) {
      this.fallen = true;
      this.state = this.mode === 'кукла' ? 'упал: мышц нет' : 'упал';
    }
    if (this.mode === 'мышцы' && !this.fallen) this.balance(dt);
  }

  private foot(leg: 'L' | 'R') {
    const t = this.parts.find((p) => p.name === `foot${leg}`)!.body!.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  /** равновесие: точка, где тело может остановиться; ушла за стопы — шаг */
  private balance(dt: number) {
    const g = 9.81;
    const h = Math.max(0.5, this.com.y);
    const cp = new THREE.Vector3(this.com.x + this.comVel.x * Math.sqrt(h / g), 0, this.com.z + this.comVel.z * Math.sqrt(h / g));
    const fl = this.foot('L'),
      fr = this.foot('R');
    const mid = fl.clone().add(fr).multiplyScalar(0.5).setY(0);
    const out = cp.distanceTo(mid);
    // корпус и бёдра наклоняются против отклонения (стратегия бедра)
    const pelvis = this.parts[0].body!.rotation();
    const qPel = new THREE.Quaternion(pelvis.x, pelvis.y, pelvis.z, pelvis.w);
    const off = cp.clone().sub(mid).applyQuaternion(qPel.clone().invert());
    const lean = Math.max(-0.35, Math.min(0.35, -off.z * 0.9));
    const side = Math.max(-0.25, Math.min(0.25, off.x * 0.9));
    // стратегия щиколоток: центр масс ушёл вперёд — носки давят в землю и возвращают тело
    const cm = this.com.clone().sub(mid).setY(0).applyQuaternion(qPel.clone().invert());
    const cv = this.comVel.clone().setY(0).applyQuaternion(qPel.clone().invert());
    const ankleP = Math.max(-0.35, Math.min(0.35, cm.z * 1.6 + cv.z * 0.45));
    const ankleR = Math.max(-0.25, Math.min(0.25, -(cm.x * 1.4 + cv.x * 0.4)));
    if (!this.swing) {
      this.setTarget('spine', new THREE.Euler(lean * 0.5, 0, -side * 0.5));
      for (const L of ['L', 'R']) this.setTarget(`foot${L}`, new THREE.Euler(-0.06 + ankleP, 0, ankleR));
      if (out > 0.24 && this.comVel.length() > 0.45 && this.steps < 3) {
        // шагаем той ногой, что дальше от точки остановки
        const leg: 'L' | 'R' = fl.distanceTo(cp) > fr.distanceTo(cp) ? 'L' : 'R';
        const stance = leg === 'L' ? fr : fl;
        // куда тело придёт к концу шага: точка остановки сдвинется ещё на скорость × время шага
        const ahead = new THREE.Vector3(this.comVel.x, 0, this.comVel.z).multiplyScalar(0.26 * 0.8);
        const to = cp.clone().add(ahead).add(cp.clone().sub(stance).setY(0).multiplyScalar(0.1));
        this.swing = { leg, t: 0, from: (leg === 'L' ? fl : fr).clone(), to };
        this.steps++;
        this.state = `шаг ${this.steps}`;
      } else if (out < 0.08 && this.comVel.length() < 0.1) this.state = 'стоит';
    }
    if (this.swing) {
      const s = this.swing;
      s.t += dt;
      const k = Math.min(1, s.t / 0.26);
      // нога: двухзвенная подгонка бедро—колено к точке над землёй, которая движется к цели шага
      const hipB = this.parts.find((p) => p.name === `thigh${s.leg}`)!.body!.translation();
      const hip = new THREE.Vector3(hipB.x, hipB.y, hipB.z);
      const lift = Math.sin(Math.PI * k);
      const tgt = s.from.clone().lerp(s.to, k).setY(0.1 + 0.16 * lift);
      const vL = tgt.sub(hip).applyQuaternion(qPel.clone().invert());
      const A = 0.44,
        Bl = 0.43;
      const c = Math.min(A + Bl - 0.01, Math.max(0.3, vL.length()));
      const knee = Math.PI - Math.acos((A * A + Bl * Bl - c * c) / (2 * A * Bl));
      const tilt = Math.acos((A * A + c * c - Bl * Bl) / (2 * A * c));
      const qThigh = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), vL.normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tilt));
      this.jointOf(`thigh${s.leg}`).target.copy(qThigh);
      this.setTarget(`shin${s.leg}`, new THREE.Euler(knee, 0, 0));
      // стопа держится ровно относительно земли
      const thighAng = new THREE.Euler().setFromQuaternion(qThigh).x;
      this.setTarget(`foot${s.leg}`, new THREE.Euler(-(thighAng + knee) - 0.06, 0, 0));
      // корпус на время шага чуть назад
      this.setTarget('spine', new THREE.Euler(lean * 0.8, 0, -side * 0.5));
      if (k >= 1) {
        this.swing = null;
        // нога встала: держим её там, куда шагнули (цель = как сейчас), равновесие — щиколотками
        this.freeze(`thigh${s.leg}`);
        this.freeze(`shin${s.leg}`);
      }
    }
  }

  /** картинка: кости манекена из кусков физики, стрелки силы в суставах */
  updateVisual(showArrows: boolean) {
    const man = this.man;
    const pel = this.parts[0].body!;
    const t = pel.translation(),
      r = pel.rotation();
    // корень манекена так, чтобы таз встал куда надо
    man.rotation.set(0, 0, 0);
    man.position.set(0, 0, 0);
    man.updateWorldMatrix(true, false);
    const parentInv = new THREE.Matrix4().copy(man.parent!.matrixWorld).invert();
    const rootWorld = new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion(r.x, r.y, r.z, r.w), new THREE.Vector3(1, 1, 1));
    const pelvisBone = man.bone('pelvis');
    // таз: кость лежит в корне со сдвигом вверх — ставим корень на этот сдвиг ниже
    const off = pelvisBone.position.clone();
    const local = rootWorld.clone().multiply(new THREE.Matrix4().makeTranslation(-off.x, -off.y, -off.z));
    local.premultiply(parentInv).decompose(man.position, man.quaternion, man.scale);
    man.updateWorldMatrix(true, false);
    for (const p of this.parts) {
      const bone = man.bone(p.name);
      const br = p.body!.rotation();
      const qw = new THREE.Quaternion(br.x, br.y, br.z, br.w);
      const pq = new THREE.Quaternion();
      bone.parent!.updateWorldMatrix(true, false);
      bone.parent!.getWorldQuaternion(pq);
      bone.quaternion.copy(pq.invert().multiply(qw));
      bone.updateWorldMatrix(false, false);
    }
    man.updateWorldMatrix(true, true);
    this.arrowsGroup.visible = showArrows;
    for (const j of this.joints) {
      const c = this.parts[j.child].body!.translation();
      j.anchor.set(c.x, c.y, c.z);
      const len = j.torque.length();
      j.arrow.visible = showArrows && len > 2;
      if (!j.arrow.visible) continue;
      j.arrow.position.copy(j.anchor).applyMatrix4(parentInv);
      j.arrow.setDirection(j.torque.clone().normalize());
      j.arrow.setLength(Math.min(0.7, 0.14 + len * 0.005), 0.08, 0.05);
    }
  }
}
