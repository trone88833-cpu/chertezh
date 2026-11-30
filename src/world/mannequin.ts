// Манекен — серая фигура человека, как манекен-заготовка в редакторах движков. Свой, процедурный:
// настоящий скелет (иерархия костей), кости обтянуты капсулами, суставы — шарами.
// Позы задаются углами и «дотягиванием» руки/ноги до цели (двухзвенная подгонка).
import * as THREE from 'three';
import { nameTag, plastic, std } from '../viz/materials';

export type BoneName =
  | 'pelvis'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'shoulderL'
  | 'upperArmL'
  | 'foreArmL'
  | 'handL'
  | 'shoulderR'
  | 'upperArmR'
  | 'foreArmR'
  | 'handR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR';

type Seg = { name: BoneName; parent: BoneName | null; offset: [number, number, number]; len: number; r: number; dir?: [number, number, number]; joint?: number };

export class Mannequin extends THREE.Group {
  readonly bones = new Map<BoneName, THREE.Object3D>();
  readonly height: number;
  readonly lengths: Record<'upperArm' | 'foreArm' | 'thigh' | 'shin', number>;
  readonly tag: THREE.Object3D | null;

  constructor(opts: { height?: number; label?: string; color?: string; build?: number } = {}) {
    super();
    this.userData.kind = 'человек';
    const H = opts.height ?? 1.8;
    this.height = H;
    const s = H / 1.8;
    const w = (opts.build ?? 1) * s;
    const skin = plastic(opts.color ?? '#cdc8c1');
    const jointMat = std('#7d828a', 0.45, 0.1);
    this.lengths = { upperArm: 0.3 * s, foreArm: 0.27 * s, thigh: 0.44 * s, shin: 0.43 * s };
    const segs: Seg[] = [
      { name: 'pelvis', parent: null, offset: [0, 0.98 * s, 0], len: 0.14 * s, r: 0.15 * w },
      { name: 'spine', parent: 'pelvis', offset: [0, 0.1 * s, 0], len: 0.2 * s, r: 0.135 * w },
      { name: 'chest', parent: 'spine', offset: [0, 0.2 * s, 0], len: 0.25 * s, r: 0.17 * w },
      { name: 'neck', parent: 'chest', offset: [0, 0.27 * s, 0], len: 0.08 * s, r: 0.05 * w },
      { name: 'head', parent: 'neck', offset: [0, 0.08 * s, 0], len: 0.22 * s, r: 0.1 * s },
      { name: 'shoulderL', parent: 'chest', offset: [0.19 * w, 0.2 * s, 0], len: 0, r: 0.05 * w, joint: 0.06 * w },
      { name: 'upperArmL', parent: 'shoulderL', offset: [0, 0, 0], len: this.lengths.upperArm, r: 0.048 * w, dir: [0, -1, 0] },
      { name: 'foreArmL', parent: 'upperArmL', offset: [0, -this.lengths.upperArm, 0], len: this.lengths.foreArm, r: 0.04 * w, dir: [0, -1, 0], joint: 0.042 * w },
      { name: 'handL', parent: 'foreArmL', offset: [0, -this.lengths.foreArm, 0], len: 0.15 * s, r: 0.035 * w, dir: [0, -1, 0], joint: 0.035 * w },
      { name: 'shoulderR', parent: 'chest', offset: [-0.19 * w, 0.2 * s, 0], len: 0, r: 0.05 * w, joint: 0.06 * w },
      { name: 'upperArmR', parent: 'shoulderR', offset: [0, 0, 0], len: this.lengths.upperArm, r: 0.048 * w, dir: [0, -1, 0] },
      { name: 'foreArmR', parent: 'upperArmR', offset: [0, -this.lengths.upperArm, 0], len: this.lengths.foreArm, r: 0.04 * w, dir: [0, -1, 0], joint: 0.042 * w },
      { name: 'handR', parent: 'foreArmR', offset: [0, -this.lengths.foreArm, 0], len: 0.15 * s, r: 0.035 * w, dir: [0, -1, 0], joint: 0.035 * w },
      { name: 'thighL', parent: 'pelvis', offset: [0.1 * w, -0.02 * s, 0], len: this.lengths.thigh, r: 0.075 * w, dir: [0, -1, 0], joint: 0.07 * w },
      { name: 'shinL', parent: 'thighL', offset: [0, -this.lengths.thigh, 0], len: this.lengths.shin, r: 0.055 * w, dir: [0, -1, 0], joint: 0.058 * w },
      { name: 'footL', parent: 'shinL', offset: [0, -this.lengths.shin, 0], len: 0.24 * s, r: 0.045 * w, dir: [0, -0.15, 1], joint: 0.045 * w },
      { name: 'thighR', parent: 'pelvis', offset: [-0.1 * w, -0.02 * s, 0], len: this.lengths.thigh, r: 0.075 * w, dir: [0, -1, 0], joint: 0.07 * w },
      { name: 'shinR', parent: 'thighR', offset: [0, -this.lengths.thigh, 0], len: this.lengths.shin, r: 0.055 * w, dir: [0, -1, 0], joint: 0.058 * w },
      { name: 'footR', parent: 'shinR', offset: [0, -this.lengths.shin, 0], len: 0.24 * s, r: 0.045 * w, dir: [0, -0.15, 1], joint: 0.045 * w },
    ];
    for (const sg of segs) {
      const b = new THREE.Object3D();
      b.name = sg.name;
      b.position.set(...sg.offset);
      (sg.parent ? this.bones.get(sg.parent)! : this).add(b);
      this.bones.set(sg.name, b);
      if (sg.len > 0.001) {
        let geo: THREE.BufferGeometry;
        // капсула для лучей (этап 6): отрезок и толщина в координатах кости
        let cap: { a: THREE.Vector3; b: THREE.Vector3; r: number };
        if (sg.name === 'head') {
          geo = new THREE.SphereGeometry(sg.r, 24, 18);
          geo.scale(0.9, 1.15, 1);
          geo.translate(0, sg.r * 1.1, 0.01);
          cap = { a: new THREE.Vector3(0, sg.r * 0.9, 0.01), b: new THREE.Vector3(0, sg.r * 1.3, 0.01), r: sg.r * 0.95 };
        } else {
          geo = new THREE.CapsuleGeometry(sg.r, Math.max(0.001, sg.len - sg.r * 2), 6, 14);
          const dir = new THREE.Vector3(...(sg.dir ?? [0, 1, 0])).normalize();
          geo.translate(0, sg.len / 2, 0);
          geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
          cap = { a: dir.clone().multiplyScalar(Math.min(sg.r, sg.len / 2)), b: dir.clone().multiplyScalar(Math.max(sg.len - sg.r, sg.len / 2)), r: sg.r };
        }
        const m = new THREE.Mesh(geo, skin);
        m.userData.cap = cap;
        m.castShadow = true;
        m.receiveShadow = true;
        b.add(m);
      }
      if (sg.joint) {
        const j = new THREE.Mesh(new THREE.SphereGeometry(sg.joint, 14, 10), jointMat);
        j.castShadow = true;
        b.add(j);
      }
    }
    if (opts.label) {
      this.tag = nameTag(opts.label);
      this.tag.position.set(0, H + 0.18, 0);
      this.add(this.tag);
    } else this.tag = null;
  }

  bone(n: BoneName) {
    return this.bones.get(n)!;
  }

  /** Повернуть кость так, чтобы её ось (вниз по умолчанию) смотрела в мировую точку. */
  aimBone(n: BoneName, worldTarget: THREE.Vector3, rest = new THREE.Vector3(0, -1, 0)) {
    const b = this.bone(n);
    const parent = b.parent!;
    parent.updateWorldMatrix(true, false);
    const bp = new THREE.Vector3();
    b.getWorldPosition(bp);
    const dirW = worldTarget.clone().sub(bp).normalize();
    const pq = new THREE.Quaternion();
    parent.getWorldQuaternion(pq);
    const dirL = dirW.applyQuaternion(pq.invert());
    b.quaternion.setFromUnitVectors(rest, dirL);
    b.updateWorldMatrix(false, true);
  }

  /** Двухзвенная подгонка руки/ноги к цели; pole — куда смотрит локоть/колено. */
  reach(side: 'L' | 'R', limb: 'arm' | 'leg', target: THREE.Vector3, pole: THREE.Vector3) {
    const a = limb === 'arm' ? (`upperArm${side}` as BoneName) : (`thigh${side}` as BoneName);
    const bN = limb === 'arm' ? (`foreArm${side}` as BoneName) : (`shin${side}` as BoneName);
    const l1 = limb === 'arm' ? this.lengths.upperArm : this.lengths.thigh;
    const l2 = limb === 'arm' ? this.lengths.foreArm : this.lengths.shin;
    this.updateWorldMatrix(true, true);
    const root = new THREE.Vector3();
    this.bone(a).getWorldPosition(root);
    const toT = target.clone().sub(root);
    const d = Math.min(toT.length(), (l1 + l2) * 0.999);
    const dir = toT.clone().normalize();
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const poleDir = pole.clone().sub(root);
    const side2 = poleDir.sub(dir.clone().multiplyScalar(poleDir.dot(dir))).normalize();
    const elbow = root.clone().add(dir.clone().multiplyScalar(cosA * l1)).add(side2.multiplyScalar(sinA * l1));
    const end = root.clone().add(dir.clone().multiplyScalar(d));
    this.aimBone(a, elbow);
    this.aimBone(bN, end);
  }

  restPose() {
    for (const b of this.bones.values()) b.quaternion.identity();
  }
}
