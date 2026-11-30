// Разрушение витрины — заранее записанное (docs/карта/физика.md): миссия не считает осколки во время
// игры, а только велит проиграть запись. Запись делаем сами: при запуске движка раскалываем стекло
// на осколки и один раз прогоняем их через ту же физику (отдельный мир), сохраняя положение каждого
// осколка в каждом кадре. Получается файл записи с настоящим размером — его и грузит загрузчик.
import * as THREE from 'three';
import { RAPIER } from '../core/physics';
import { Rng } from '../core/rng';
import { glass } from '../viz/materials';

export type GlassRecording = {
  shards: THREE.BufferGeometry[];
  frames: Float32Array[]; // на кадр: для каждого осколка x y z qx qy qz qw
  fps: number;
  bytes: number;
};

/** Расколоть стекло w×h (в своих координатах: x вдоль, y вверх, z — толщина) и записать полёт осколков. */
export function recordGlassBreak(w: number, h: number, impact: THREE.Vector3, y0 = 0, seed = 'glass'): GlassRecording {
  const rng = new Rng(seed);
  const nx = 12,
    ny = 5;
  // узлы сетки с дрожанием — осколки разного размера
  const pts: THREE.Vector2[][] = [];
  for (let i = 0; i <= nx; i++) {
    pts.push([]);
    for (let j = 0; j <= ny; j++) {
      const edge = i === 0 || i === nx || j === 0 || j === ny;
      const jx = edge ? 0 : rng.range(-0.38, 0.38) * (w / nx);
      const jy = edge ? 0 : rng.range(-0.38, 0.38) * (h / ny);
      pts[i].push(new THREE.Vector2(-w / 2 + (i * w) / nx + jx, y0 + (j * h) / ny + jy));
    }
  }
  const tris: THREE.Vector2[][] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const a = pts[i][j],
        b = pts[i + 1][j],
        c = pts[i + 1][j + 1],
        d = pts[i][j + 1];
      if (rng.next() < 0.5) tris.push([a, b, c], [a, c, d]);
      else tris.push([a, b, d], [b, c, d]);
    }
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  world.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.05, 30).setTranslation(0, -0.05, 0).setFriction(0.7).setRestitution(0.2));
  const shards: THREE.BufferGeometry[] = [];
  const bodies: RAPIER.RigidBody[] = [];
  for (const t of tris) {
    const cx = (t[0].x + t[1].x + t[2].x) / 3,
      cy = (t[0].y + t[1].y + t[2].y) / 3;
    // осколок: тонкая треугольная пластина вокруг своего центра
    const shape = new THREE.Shape(t.map((p) => new THREE.Vector2(p.x - cx, p.y - cy)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false });
    geo.translate(0, 0, -0.006);
    shards.push(geo);
    const r = Math.max(...t.map((p) => Math.hypot(p.x - cx, p.y - cy)));
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(cx, cy, 0).setAngularDamping(0.4).setLinearDamping(0.15));
    world.createCollider(RAPIER.ColliderDesc.cuboid(r * 0.6, r * 0.6, 0.008).setDensity(2500).setFriction(0.6).setRestitution(0.15), body);
    // удар машины: сильнее рядом с точкой удара, внутрь салона (−z), с разлётом в стороны и вверх
    const dx = cx - impact.x,
      dy = cy - impact.y;
    const dist = Math.hypot(dx, dy);
    const k = Math.exp(-dist / 2.6);
    const v = 2.5 + 9 * k;
    body.setLinvel({ x: dx * 0.5 * k + rng.range(-0.6, 0.6), y: 1.2 * k + rng.range(0, 1.4), z: -v + rng.range(-1, 0.5) }, true);
    body.setAngvel({ x: rng.range(-8, 8), y: rng.range(-8, 8), z: rng.range(-8, 8) }, true);
    bodies.push(body);
  }
  const fps = 30,
    seconds = 2.6;
  const frames: Float32Array[] = [];
  for (let f = 0; f < fps * seconds; f++) {
    const a = new Float32Array(bodies.length * 7);
    bodies.forEach((b, i) => {
      const p = b.translation(),
        q = b.rotation();
      a.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], i * 7);
    });
    frames.push(a);
    world.step();
    world.step();
  }
  world.free();
  const bytes = frames.length * bodies.length * 7 * 4 + shards.reduce((s, g) => s + (g.attributes.position.array as Float32Array).byteLength, 0);
  return { shards, frames, fps, bytes };
}

/** Осколки в мире: группа мешей, которую двигает запись. */
export class GlassShards {
  readonly group = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  constructor(rec: GlassRecording) {
    const mat = glass('#a9c1cf', 0.45);
    for (const g of rec.shards) {
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true;
      this.meshes.push(m);
      this.group.add(m);
    }
    this.group.visible = false;
  }
  /** поставить осколки в положение кадра записи (с плавным переходом между кадрами) */
  apply(rec: GlassRecording, frameF: number) {
    const f0 = Math.max(0, Math.min(rec.frames.length - 1, Math.floor(frameF)));
    const f1 = Math.min(rec.frames.length - 1, f0 + 1);
    const t = Math.min(1, Math.max(0, frameF - f0));
    const A = rec.frames[f0],
      B = rec.frames[f1];
    const qa = new THREE.Quaternion(),
      qb = new THREE.Quaternion();
    this.meshes.forEach((m, i) => {
      const o = i * 7;
      m.position.set(A[o] + (B[o] - A[o]) * t, A[o + 1] + (B[o + 1] - A[o + 1]) * t, A[o + 2] + (B[o + 2] - A[o + 2]) * t);
      qa.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]);
      qb.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]);
      m.quaternion.slerpQuaternions(qa, qb, t);
    });
  }
}
