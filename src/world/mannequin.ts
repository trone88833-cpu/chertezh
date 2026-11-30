// Манекен — светящийся каркас человека с табличкой. Свой, процедурный: суставы-кольца,
// кости-капсулы с контуром. Скелет настоящий (иерархия костей), позы задаются углами и
// «дотягиванием» руки до цели (двухзвенная подгонка). Пригодится для посадки в машину и тел.
import * as THREE from 'three';
import { PAL } from '../config';
import { edgesOf, lineMat, segments, shellMat } from '../viz/materials';
import { TextLabel } from '../viz/text';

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

type Seg = { name: BoneName; parent: BoneName | null; offset: [number, number, number]; len: number; r: number; dir?: [number, number, number] };

export class Mannequin extends THREE.Group {
  readonly bones = new Map<BoneName, THREE.Object3D>();
  readonly label: TextLabel | null;
  readonly height: number;
  private mats: { shell: THREE.ShaderMaterial; edge: ReturnType<typeof lineMat>; joint: ReturnType<typeof lineMat> };
  readonly lengths: Record<'upperArm' | 'foreArm' | 'thigh' | 'shin', number>;

  constructor(opts: { height?: number; label?: string; color?: string; build?: number } = {}) {
    super();
    const H = opts.height ?? 1.8;
    this.height = H;
    const s = H / 1.8;
    const w = (opts.build ?? 1) * s * 0.86;
    const color = opts.color ?? PAL.cold;
    this.mats = {
      shell: shellMat(color, { base: 0.035, rim: 0.5 }),
      edge: lineMat(color, 1.25, 0.95, 1.4),
      joint: lineMat(color, 1.1, 0.9, 1.9),
    };
    this.lengths = { upperArm: 0.3 * s, foreArm: 0.27 * s, thigh: 0.44 * s, shin: 0.43 * s };
    const segs: Seg[] = [
      { name: 'pelvis', parent: null, offset: [0, 0.98 * s, 0], len: 0.12 * s, r: 0.15 * w },
      { name: 'spine', parent: 'pelvis', offset: [0, 0.1 * s, 0], len: 0.2 * s, r: 0.14 * w },
      { name: 'chest', parent: 'spine', offset: [0, 0.2 * s, 0], len: 0.24 * s, r: 0.17 * w },
      { name: 'neck', parent: 'chest', offset: [0, 0.26 * s, 0], len: 0.08 * s, r: 0.05 * w },
      { name: 'head', parent: 'neck', offset: [0, 0.08 * s, 0], len: 0.2 * s, r: 0.1 * s },
      { name: 'shoulderL', parent: 'chest', offset: [0.19 * w, 0.2 * s, 0], len: 0.0, r: 0.05 * w },
      { name: 'upperArmL', parent: 'shoulderL', offset: [0, 0, 0], len: this.lengths.upperArm, r: 0.05 * w, dir: [0, -1, 0] },
      { name: 'foreArmL', parent: 'upperArmL', offset: [0, -this.lengths.upperArm, 0], len: this.lengths.foreArm, r: 0.042 * w, dir: [0, -1, 0] },
      { name: 'handL', parent: 'foreArmL', offset: [0, -this.lengths.foreArm, 0], len: 0.16 * s, r: 0.04 * w, dir: [0, -1, 0] },
      { name: 'shoulderR', parent: 'chest', offset: [-0.19 * w, 0.2 * s, 0], len: 0.0, r: 0.05 * w },
      { name: 'upperArmR', parent: 'shoulderR', offset: [0, 0, 0], len: this.lengths.upperArm, r: 0.05 * w, dir: [0, -1, 0] },
      { name: 'foreArmR', parent: 'upperArmR', offset: [0, -this.lengths.upperArm, 0], len: this.lengths.foreArm, r: 0.042 * w, dir: [0, -1, 0] },
      { name: 'handR', parent: 'foreArmR', offset: [0, -this.lengths.foreArm, 0], len: 0.16 * s, r: 0.04 * w, dir: [0, -1, 0] },
      { name: 'thighL', parent: 'pelvis', offset: [0.1 * w, -0.02 * s, 0], len: this.lengths.thigh, r: 0.075 * w, dir: [0, -1, 0] },
      { name: 'shinL', parent: 'thighL', offset: [0, -this.lengths.thigh, 0], len: this.lengths.shin, r: 0.055 * w, dir: [0, -1, 0] },
      { name: 'footL', parent: 'shinL', offset: [0, -this.lengths.shin, 0], len: 0.22 * s, r: 0.045 * w, dir: [0, 0, 1] },
      { name: 'thighR', parent: 'pelvis', offset: [-0.1 * w, -0.02 * s, 0], len: this.lengths.thigh, r: 0.075 * w, dir: [0, -1, 0] },
      { name: 'shinR', parent: 'thighR', offset: [0, -this.lengths.thigh, 0], len: this.lengths.shin, r: 0.055 * w, dir: [0, -1, 0] },
      { name: 'footR', parent: 'shinR', offset: [0, -this.lengths.shin, 0], len: 0.22 * s, r: 0.045 * w, dir: [0, 0, 1] },
    ];
    for (const sg of segs) {
      const b = new THREE.Object3D();
      b.name = sg.name;
      b.position.set(...sg.offset);
      (sg.parent ? this.bones.get(sg.parent)! : this).add(b);
      this.bones.set(sg.name, b);
      this.addVisual(b, sg);
    }
    if (opts.label) {
      this.label = new TextLabel(opts.label, { size: 0.105, weight: 700, color: PAL.paper, bg: 'rgba(3,10,20,0.8)', border: color, pad: 0.5, billboard: true, letterSpacing: 0.08 });
      this.label.position.set(0, H + 0.22, 0);
      this.add(this.label);
    } else this.label = null;
  }

  private addVisual(b: THREE.Object3D, sg: Seg) {
    const isHead = sg.name === 'head';
    if (sg.len <= 0.001) {
      this.addJoint(b, sg.r * 0.9);
      return;
    }
    let geo: THREE.BufferGeometry;
    if (isHead) {
      geo = new THREE.SphereGeometry(sg.r, 14, 10);
      geo.scale(0.92, 1.12, 1);
      geo.translate(0, sg.r * 1.05, 0.0);
    } else {
      geo = new THREE.CapsuleGeometry(sg.r, Math.max(0.001, sg.len - sg.r * 2), 2, 6);
      const dir = new THREE.Vector3(...(sg.dir ?? [0, 1, 0]));
      geo.translate(0, sg.len / 2, 0);
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    }
    const mesh = new THREE.Mesh(geo, this.mats.shell);
    b.add(mesh);
    // контур: продольные рёбра капсулы (порог угла режет лишнюю сетку)
    if (!isHead) b.add(edgesOf(geo, this.mats.edge, 50));
    else {
      // у головы — обруч на уровне глаз и метка носа: видно, куда смотрит манекен
      const ring = new THREE.EllipseCurve(0, 0, sg.r * 0.94, sg.r * 0.94, 0, Math.PI * 2).getPoints(24);
      const pts: number[] = [];
      for (let i = 0; i < ring.length - 1; i++) pts.push(ring[i].x, sg.r * 1.1, ring[i].y, ring[i + 1].x, sg.r * 1.1, ring[i + 1].y);
      pts.push(0, sg.r * 1.1, sg.r * 0.94, 0, sg.r * 1.1, sg.r * 1.25);
      b.add(segments(pts, this.mats.joint));
    }
    if (!isHead) this.addJoint(b, sg.r * 1.05);
  }

  /** сустав — тонкое кольцо */
  private addJoint(b: THREE.Object3D, r: number) {
    const pts: number[] = [];
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2,
        a1 = ((i + 1) / n) * Math.PI * 2;
      pts.push(Math.cos(a0) * r, 0, Math.sin(a0) * r, Math.cos(a1) * r, 0, Math.sin(a1) * r);
    }
    b.add(segments(pts, this.mats.joint));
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

  /** Двухзвенная подгонка руки/ноги к цели: plane — куда смотрит локоть/колено. */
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
    // локоть: по закону косинусов, в плоскости к «полюсу»
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const poleDir = pole.clone().sub(root);
    const side2 = poleDir.sub(dir.clone().multiplyScalar(poleDir.dot(dir))).normalize();
    const elbow = root.clone().add(dir.clone().multiplyScalar(cosA * l1)).add(side2.multiplyScalar(sinA * l1));
    const end = root.clone().add(dir.clone().multiplyScalar(d));
    this.aimBone(a, elbow);
    this.aimBone(bN, end);
  }

  /** Обнулить позу (стоя). */
  restPose() {
    for (const b of this.bones.values()) b.quaternion.identity();
  }

  setOpacity(k: number) {
    this.mats.shell.uniforms.uOpacity.value = k;
    this.mats.edge.opacity = 0.95 * k;
    this.mats.joint.opacity = 0.9 * k;
    if (this.label) this.label.setOpacity(k);
    this.visible = k > 0.003;
  }
}
