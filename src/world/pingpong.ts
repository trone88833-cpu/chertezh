// Стол для пинг-понга, два манекена и мячик с настоящей физикой (сцена первой главы).
// Мячик ведёт цех «Физика» (Rapier): гравитация, отскок от стола с потерей энергии.
// Удар ракеткой — наш расчёт: куда и с какой скоростью отправить мяч, чтобы он перелетел
// сетку и упал на чужую половину. Всё на зерне — розыгрыш повторяется до кадра.
import * as THREE from 'three';
import { RAPIER, type Physics, type PhysBody } from '../core/physics';
import { Rng } from '../core/rng';
import { std } from '../viz/materials';
import { Mannequin } from './mannequin';
import { smooth } from '../viz/anim';
import type { Entity } from './level';

export const TABLE = { L: 2.74, W: 1.525, H: 0.76, T: 0.03, net: 0.1525 };
const R_BALL = 0.02;
const G = 9.81;

export type PingPongStats = { hits: number; bounces: number; rally: number; speed: number; height: number; trail: { t: number; h: number }[] };

export class PingPong {
  readonly group = new THREE.Group();
  readonly players: [Mannequin, Mannequin];
  readonly ball: THREE.Mesh;
  ballBody!: PhysBody;
  private rng: Rng;
  private lastHitter = 1;
  private bouncedOn = -1;
  private missTimer = -1;
  private swing = [-10, -10];
  private bodyZ = [0, 0];
  private bodyZv = [0, 0];
  readonly stats: PingPongStats = { hits: 0, bounces: 0, rally: 0, speed: 0, height: 0, trail: [] };
  /** удар мяча — заявка звуковому цеху (с этапа 4) */
  onSound: ((what: 'стол' | 'ракетка' | 'пол', pos: THREE.Vector3, speed: number) => void) | null = null;
  private simT = 0;
  readonly center: THREE.Vector3;
  readonly entities: Entity[] = [];

  constructor(
    parent: THREE.Object3D,
    private phys: Physics,
    at = new THREE.Vector3(0, 0, 0),
    seed = 'pingpong-1',
  ) {
    this.rng = new Rng(seed);
    this.center = at.clone();
    this.group.position.copy(at);
    this.group.name = 'Стол для пинг-понга';
    this.buildTable();
    const a = new Mannequin({ height: 1.78, label: 'Игрок 1' });
    const b = new Mannequin({ height: 1.84, label: 'Игрок 2', color: '#bfbab3' });
    a.name = 'Игрок 1';
    b.name = 'Игрок 2';
    a.position.set(-TABLE.L / 2 - 0.62, 0, 0);
    a.rotation.y = Math.PI / 2;
    b.position.set(TABLE.L / 2 + 0.62, 0, 0);
    b.rotation.y = -Math.PI / 2;
    this.players = [a, b];
    for (const p of this.players) {
      this.group.add(p);
      p.bone('handR').add(this.makePaddle());
    }
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R_BALL, 20, 14), std('#f4f1ea', 0.35));
    this.ball.castShadow = true;
    this.ball.name = 'Мяч';
    parent.add(this.group);
    parent.add(this.ball); // мяч живёт в координатах мира: его двигает цех физики
    this.buildPhysics();
    for (const p of this.players) this.pose(p, 0, null, 0);
    this.entities.push(
      { name: 'Стол для пинг-понга', type: 'предмет', obj: this.group, info: () => [['размер', '2,74 × 1,525 м'], ['высота', '76 см'], ['сетка', '15,25 см']] },
      { name: 'Игрок 1', type: 'манекен', obj: a, info: () => [['рост', '1,78 м']] },
      { name: 'Игрок 2', type: 'манекен', obj: b, info: () => [['рост', '1,84 м']] },
      {
        name: 'Мяч',
        type: 'тело физики',
        obj: this.ball,
        info: () => [
          ['масса', '2,7 г'],
          ['скорость', `${this.stats.speed.toFixed(1).replace('.', ',')} м/с`],
          ['высота', `${this.stats.height.toFixed(2).replace('.', ',')} м`],
          ['отскоков', String(this.stats.bounces)],
        ],
      },
    );
  }

  private buildTable() {
    const { L, W, H, T } = TABLE;
    const top = new THREE.Mesh(new THREE.BoxGeometry(L, T, W), std('#1f4f86', 0.45));
    top.position.y = H - T / 2;
    top.castShadow = top.receiveShadow = true;
    this.group.add(top);
    // белые линии: края 2 см и средняя линия 3 мм
    const white = std('#f2f2ee', 0.5);
    const y = H + 0.0006;
    const strip = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), white);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.group.add(m);
    };
    strip(L, 0.02, 0, W / 2 - 0.01);
    strip(L, 0.02, 0, -W / 2 + 0.01);
    strip(0.02, W, L / 2 - 0.01, 0);
    strip(0.02, W, -L / 2 + 0.01, 0);
    strip(L, 0.003, 0, 0);
    // ножки и рама
    const metal = std('#2d3036', 0.5, 0.6);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, H - T, 0.05), metal);
        leg.position.set(sx * (L / 2 - 0.25), (H - T) / 2, sz * (W / 2 - 0.12));
        leg.castShadow = true;
        this.group.add(leg);
      }
    // сетка: полупрозрачная ткань в клетку и белая лента сверху
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 32;
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(20,20,20,0.9)';
    g.lineWidth = 1;
    for (let x = 0; x < 256; x += 6) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 32);
      g.stroke();
    }
    for (let yy = 0; yy < 32; yy += 6) {
      g.beginPath();
      g.moveTo(0, yy);
      g.lineTo(256, yy);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const net = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.3, TABLE.net), new THREE.MeshStandardMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, roughness: 0.9, alphaTest: 0.05 }));
    net.rotation.y = Math.PI / 2;
    net.position.set(0, H + TABLE.net / 2, 0);
    this.group.add(net);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, W + 0.3), white);
    band.position.set(0, H + TABLE.net, 0);
    this.group.add(band);
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, TABLE.net + 0.02, 8), metal);
      post.position.set(0, H + TABLE.net / 2, sz * (W / 2 + 0.15));
      this.group.add(post);
    }
  }

  private makePaddle(): THREE.Object3D {
    const g = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 28).rotateZ(Math.PI / 2), std('#b3262c', 0.6));
    blade.scale.set(1, 1.08, 1);
    blade.position.set(0, -0.2, 0);
    blade.castShadow = true;
    g.add(blade);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.1, 0.02), std('#a4793f', 0.7));
    handle.position.set(0, -0.08, 0);
    g.add(handle);
    return g;
  }

  private buildPhysics() {
    const w = this.phys.world;
    const c = this.center;
    const { L, W, H, T } = TABLE;
    w.createCollider(
      RAPIER.ColliderDesc.cuboid(L / 2, T / 2, W / 2)
        .setTranslation(c.x, H - T / 2, c.z)
        .setRestitution(0.86)
        .setFriction(0.1)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average),
    );
    const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x - 1.55, 1.0, c.z).setCcdEnabled(true).setLinearDamping(0).setAngularDamping(0.2);
    const body = w.createRigidBody(bd);
    w.createCollider(
      RAPIER.ColliderDesc.ball(R_BALL)
        .setMass(0.0027)
        .setRestitution(0.86)
        .setFriction(0.1)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average),
      body,
    );
    this.ballBody = this.phys.track('Мяч', body, this.ball);
    this.phys.onContact = () => {
      const p = body.translation();
      const lv = body.linvel();
      const sp = Math.hypot(lv.x, lv.y, lv.z);
      if (p.y < 0.25) this.onSound?.('пол', new THREE.Vector3(p.x, p.y, p.z), sp);
      if (p.y > H - 0.01 && p.y < H + 0.05 && Math.abs(p.x - c.x) < L / 2 + 0.01) {
        this.bouncedOn = p.x - c.x < 0 ? 0 : 1;
        this.stats.bounces++;
        this.onSound?.('стол', new THREE.Vector3(p.x, p.y, p.z), sp);
      }
    };
    this.phys.beforeStep.push((dt) => this.control(dt));
    this.serve(0);
  }

  private local(): THREE.Vector3 {
    const p = this.ballBody.body.translation();
    return new THREE.Vector3(p.x - this.center.x, p.y, p.z - this.center.z);
  }

  /** Удар игрока side: отправить мяч на чужую половину. */
  private hit(side: number, from: THREE.Vector3) {
    const dirX = side === 0 ? 1 : -1;
    const target = new THREE.Vector3(dirX * this.rng.range(0.45, 1.15), TABLE.H + R_BALL, this.rng.range(-0.58, 0.58));
    let T = this.rng.range(0.5, 0.68);
    let v = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      v = target.clone().sub(from).divideScalar(T);
      v.y += 0.5 * G * T;
      const tNet = (0 - from.x) / v.x;
      const yNet = from.y + v.y * tNet - 0.5 * G * tNet * tNet;
      if (yNet > TABLE.H + TABLE.net + 0.06) break;
      T += 0.05;
    }
    const b = this.ballBody.body;
    b.setTranslation({ x: from.x + this.center.x, y: from.y, z: from.z + this.center.z }, true);
    b.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    b.setAngvel({ x: 0, y: 0, z: -dirX * 30 }, true);
    this.lastHitter = side;
    this.bouncedOn = -1;
    this.swing[side] = this.simT;
    this.stats.hits++;
    this.onSound?.('ракетка', new THREE.Vector3(from.x + this.center.x, from.y, from.z + this.center.z), v.length());
    this.stats.rally++;
  }

  /** Подача заново (после «постройки» цеха физики). */
  serveNow() {
    this.ballBody.body.wakeUp();
    this.missTimer = -1;
    this.serve(0);
  }

  private serve(side: number) {
    const x = side === 0 ? -TABLE.L / 2 - 0.2 : TABLE.L / 2 + 0.2;
    this.stats.rally = 0;
    this.hit(side, new THREE.Vector3(x, TABLE.H + 0.24, this.rng.range(-0.3, 0.3)));
  }

  /** Розыгрыш — каждый подшаг физики. */
  private control(dt: number) {
    this.simT += dt;
    const p = this.local();
    const v = this.ballBody.body.linvel();
    this.stats.speed = Math.hypot(v.x, v.y, v.z);
    this.stats.height = p.y;
    if (this.missTimer >= 0) {
      this.missTimer -= dt;
      if (this.missTimer < 0) this.serve(this.lastHitter === 0 ? 1 : 0);
      return;
    }
    const receiver = this.lastHitter === 0 ? 1 : 0;
    const hitX = TABLE.L / 2 + 0.2;
    const crossed = receiver === 1 ? p.x > hitX && v.x > 0 : p.x < -hitX && v.x < 0;
    if (crossed) {
      if (this.bouncedOn === receiver && p.y > TABLE.H + 0.05) this.hit(receiver, p);
      else this.missTimer = 0.8;
    }
    if ((p.y < 0.3 || Math.abs(p.x) > 4) && this.missTimer < 0) this.missTimer = 0.8;
  }

  /** Анимация манекенов — каждый кадр показа (по сглаженному положению мяча). */
  animate(vt: number, dt: number, simNow: number) {
    const ball = this.ball.position.clone().sub(this.center);
    this.stats.trail.push({ t: vt, h: ball.y });
    while (this.stats.trail.length > 0 && vt - this.stats.trail[0].t > 2.2) this.stats.trail.shift();
    this.players.forEach((pl, i) => {
      const dirToMe = i === 0 ? -1 : 1;
      const incoming = this.lastHitter !== i;
      const wantZ = incoming ? THREE.MathUtils.clamp(ball.z * 0.8, -0.55, 0.55) : 0;
      const k = 38,
        c = 2 * Math.sqrt(k);
      const a = k * (wantZ - this.bodyZ[i]) - c * this.bodyZv[i];
      this.bodyZv[i] += a * dt;
      this.bodyZ[i] += this.bodyZv[i] * dt;
      pl.position.z = this.bodyZ[i];
      const distToPlane = Math.abs(ball.x - dirToMe * (TABLE.L / 2 + 0.2));
      const approach = incoming ? smooth(1 - distToPlane / 1.6) : 0;
      this.pose(pl, approach, ball, simNow - this.swing[i]);
    });
  }

  /** Поза: стойка с согнутыми коленями, ракетка тянется к мячу, после удара — проводка. */
  private pose(pl: Mannequin, approach: number, ball: THREE.Vector3 | null, sinceSwing: number) {
    pl.restPose();
    const dir = pl.rotation.y > 0 ? 1 : -1;
    const R = dir; // правая сторона игрока по z
    pl.position.y = -0.1;
    pl.bone('spine').rotation.x = 0.18;
    pl.bone('chest').rotation.x = 0.12;
    pl.bone('neck').rotation.x = -0.25;
    pl.updateWorldMatrix(true, true);
    const parentM = this.group.matrixWorld;
    const toWorld = (lx: number, ly: number, lz: number) => new THREE.Vector3(lx, ly, lz).applyMatrix4(parentM);
    const px = pl.position.x,
      pz = pl.position.z;
    for (const s of ['L', 'R'] as const) {
      const side = s === 'R' ? R : -R;
      pl.reach(s, 'leg', toWorld(px - dir * 0.02, 0.06, pz + side * 0.21), toWorld(px + dir * 0.6, 0.5, pz + side * 0.26));
    }
    pl.reach('L', 'arm', toWorld(px + dir * 0.28, 1.0, pz - R * 0.32), toWorld(px - dir * 0.3, 1.0, pz - R * 0.6));
    const target = new THREE.Vector3(px + dir * 0.42, 1.02, pz + R * 0.3);
    if (ball && approach > 0) {
      const reachTo = new THREE.Vector3(-dir * (TABLE.L / 2 + 0.22), THREE.MathUtils.clamp(ball.y, 0.85, 1.35), THREE.MathUtils.clamp(ball.z, pz - 0.75, pz + 0.75));
      target.lerp(reachTo, approach);
    }
    if (sinceSwing >= 0 && sinceSwing < 0.5) {
      const k = Math.sin((sinceSwing / 0.5) * Math.PI);
      target.add(new THREE.Vector3(dir * 0.25 * k, 0.28 * k, -R * 0.18 * k));
    }
    pl.reach('R', 'arm', toWorld(target.x, target.y, target.z), toWorld(px - dir * 0.1, 0.7, pz + R * 0.7));
  }
}
