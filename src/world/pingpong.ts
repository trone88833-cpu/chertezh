// Сцена первой главы: стол для пинг-понга, два манекена и мячик с настоящей физикой.
// Мячик ведёт цех «Физика» (Rapier): гравитация, отскок от стола с потерей энергии.
// Удар ракеткой — это наш расчёт: куда и с какой скоростью отправить мяч, чтобы он перелетел
// сетку и упал на чужую половину. Всё на зерне — розыгрыш повторяется до кадра.
import * as THREE from 'three';
import { PAL } from '../config';
import { RAPIER, type Physics, type PhysBody } from '../core/physics';
import { Rng } from '../core/rng';
import { edgesOf, emissiveMat, flatMat, lineMat, segments, shellMat } from '../viz/materials';
import { Mannequin } from './mannequin';
import { addToWorld, type World } from './world';
import { smooth } from '../viz/anim';
import { TextLabel } from '../viz/text';

export const TABLE = { L: 2.74, W: 1.525, H: 0.76, T: 0.03, net: 0.1525 };
const R_BALL = 0.02;
const G = 9.81;

export type PingPongStats = { hits: number; bounces: number; rally: number; speed: number; height: number; trail: { t: number; h: number; x: number }[] };

export class PingPong {
  readonly group = new THREE.Group();
  readonly players: [Mannequin, Mannequin];
  readonly paddles: THREE.Object3D[] = [];
  readonly ball: THREE.Mesh;
  ballBody!: PhysBody;
  private rng: Rng;
  private lastHitter = 1; // кто бил последним (0 — слева, 1 — справа)
  private bouncedOn = -1; // на чьей половине был отскок после удара
  private missTimer = -1;
  private swing = [-10, -10]; // время начала замаха
  private bodyZ = [0, 0];
  private bodyZv = [0, 0];
  readonly stats: PingPongStats = { hits: 0, bounces: 0, rally: 0, speed: 0, height: 0, trail: [] };
  private simT = 0;
  readonly center: THREE.Vector3;

  constructor(
    private world: World,
    private phys: Physics,
    at = new THREE.Vector3(-17, 0, 9),
    seed = 'pingpong-1',
  ) {
    this.rng = new Rng(seed);
    this.center = at.clone();
    this.group.position.copy(at);
    this.buildTable();
    const a = new Mannequin({ height: 1.78, label: 'ИГРОК 1' });
    const b = new Mannequin({ height: 1.84, label: 'ИГРОК 2' });
    a.position.set(-TABLE.L / 2 - 0.62, 0, 0);
    a.rotation.y = Math.PI / 2;
    b.position.set(TABLE.L / 2 + 0.62, 0, 0);
    b.rotation.y = -Math.PI / 2;
    this.players = [a, b];
    for (const p of this.players) {
      this.group.add(p);
      const paddle = this.makePaddle();
      p.bone('handR').add(paddle);
      this.paddles.push(paddle);
    }
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R_BALL * 1.6, 16, 12), emissiveMat(PAL.warm, 3.2));
    addToWorld(world, this.group);
    addToWorld(world, this.ball); // мяч живёт в координатах мира: его двигает цех физики
    this.buildPhysics();
    for (const p of this.players) this.pose(p, 0, null, 0);
  }

  private buildTable() {
    const { L, W, H, T } = TABLE;
    const cold = PAL.cold;
    const top = new THREE.BoxGeometry(L, T, W);
    top.translate(0, H - T / 2, 0);
    const shell = shellMat(cold, { base: 0.04, rim: 0.28 });
    this.group.add(new THREE.Mesh(top, shell));
    this.group.add(edgesOf(top, lineMat(cold, 1.8, 1, 1.65)));
    this.buildDimensions();
    // разметка стола: центральная линия и белые края
    const y = H + 0.002;
    const mark = segments([-L / 2, y, 0, L / 2, y, 0, -L / 2 + 0.02, y, -W / 2 + 0.02, L / 2 - 0.02, y, -W / 2 + 0.02, -L / 2 + 0.02, y, W / 2 - 0.02, L / 2 - 0.02, y, W / 2 - 0.02], lineMat(cold, 1.2, 0.8, 1.2));
    this.group.add(mark);
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(L, W).rotateX(-Math.PI / 2), flatMat(cold, 0.045));
    surf.position.y = y;
    this.group.add(surf);
    // ножки
    const legPos: number[] = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * (L / 2 - 0.25),
          z = sz * (W / 2 - 0.12);
        legPos.push(x, 0, z, x, H - T, z);
      }
    legPos.push(-L / 2 + 0.25, 0.12, -W / 2 + 0.12, -L / 2 + 0.25, 0.12, W / 2 - 0.12, L / 2 - 0.25, 0.12, -W / 2 + 0.12, L / 2 - 0.25, 0.12, W / 2 - 0.12);
    this.group.add(segments(legPos, lineMat(cold, 1.6, 0.9, 1.3)));
    // сетка
    const netH = TABLE.net;
    const netPos: number[] = [];
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const z = -W / 2 - 0.15 + ((W + 0.3) * i) / n;
      netPos.push(0, H, z, 0, H + netH, z);
    }
    netPos.push(0, H + netH, -W / 2 - 0.15, 0, H + netH, W / 2 + 0.15);
    netPos.push(0, H + netH * 0.5, -W / 2 - 0.15, 0, H + netH * 0.5, W / 2 + 0.15);
    this.group.add(segments(netPos, lineMat(PAL.cold, 1.1, 0.85, 1.4)));
  }

  /** Размерные линии чертежа: настоящие размеры стола по правилам настольного тенниса. */
  private buildDimensions() {
    const { L, W, H } = TABLE;
    const m = lineMat(PAL.coldDim, 1.1, 0.9, 1.25);
    const y = H + 0.004;
    const zL = W / 2 + 0.32; // линия длины — перед столом
    const xW = L / 2 + 0.32; // линия ширины — сбоку
    const t = 0.06;
    const pos: number[] = [
      -L / 2, y, zL, L / 2, y, zL,
      -L / 2, y, zL - t, -L / 2, y, zL + t, L / 2, y, zL - t, L / 2, y, zL + t,
      -L / 2, y, W / 2 + 0.02, -L / 2, y, zL + t, L / 2, y, W / 2 + 0.02, L / 2, y, zL + t,
      xW, y, -W / 2, xW, y, W / 2,
      xW - t, y, -W / 2, xW + t, y, -W / 2, xW - t, y, W / 2, xW + t, y, W / 2,
      L / 2 + 0.02, y, -W / 2, xW + t, y, -W / 2, L / 2 + 0.02, y, W / 2, xW + t, y, W / 2,
    ];
    // высота сетки — у стойки сетки
    const zn = -W / 2 - 0.42;
    pos.push(0, H, zn, 0, H + TABLE.net, zn, -t, H, zn, t, H, zn, -t, H + TABLE.net, zn, t, H + TABLE.net, zn);
    this.group.add(segments(pos, m));
    const lbl = (text: string, x: number, yy: number, z: number) => {
      const l = new TextLabel(text, { size: 0.085, color: PAL.hint, weight: 700, billboard: true });
      l.position.set(x, yy, z);
      this.group.add(l);
    };
    lbl('2,74 м', 0, y + 0.08, zL);
    lbl('1,525 м', xW + 0.05, y + 0.08, 0);
    lbl('15,25 см', 0, H + TABLE.net + 0.09, zn);
  }

  private makePaddle(): THREE.Object3D {
    const g = new THREE.Group();
    const blade = new THREE.CylinderGeometry(0.075, 0.075, 0.012, 20);
    blade.rotateZ(Math.PI / 2);
    blade.scale(1, 1.08, 1);
    const sh = shellMat(PAL.cold, { base: 0.06, rim: 0.6 });
    const m = new THREE.Mesh(blade, sh);
    m.position.set(0, -0.2, 0);
    g.add(m);
    const e = edgesOf(blade, lineMat(PAL.cold, 1.4, 1, 1.7), 30);
    e.position.copy(m.position);
    g.add(e);
    const handle = segments([0, -0.02, 0, 0, -0.12, 0], lineMat(PAL.cold, 2.4, 1, 1.5));
    g.add(handle);
    return g;
  }

  private buildPhysics() {
    const w = this.phys.world;
    const c = this.center;
    const { L, W, H, T } = TABLE;
    // пол мира
    w.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.05, 20).setTranslation(c.x, -0.05, c.z).setRestitution(0.6).setFriction(0.5));
    // стол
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
    this.ballBody = this.phys.track('мяч', body, this.ball);
    this.phys.onContact = () => {
      const p = body.translation();
      if (p.y > H - 0.01 && p.y < H + 0.05 && Math.abs(p.x - c.x) < L / 2 + 0.01) {
        this.bouncedOn = p.x - c.x < 0 ? 0 : 1;
        this.stats.bounces++;
      }
    };
    this.phys.beforeStep.push((dt) => this.control(dt));
    this.serve(0);
  }

  private local(): THREE.Vector3 {
    const p = this.ballBody.body.translation();
    return new THREE.Vector3(p.x - this.center.x, p.y, p.z - this.center.z);
  }

  /** Подача/удар игрока side: отправить мяч на чужую половину. */
  private hit(side: number, from: THREE.Vector3) {
    const dirX = side === 0 ? 1 : -1;
    const tx = dirX * this.rng.range(0.45, 1.15);
    const tz = this.rng.range(-0.58, 0.58);
    const target = new THREE.Vector3(tx, TABLE.H + R_BALL, tz);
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
    this.stats.rally++;
  }

  /** Подача заново (после «постройки» цеха физики на камеру). */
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

  /** Контроль розыгрыша — каждый подшаг физики. */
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
    if (p.y < 0.3 || Math.abs(p.x) > 4) {
      if (this.missTimer < 0) this.missTimer = 0.8;
    }
  }

  /** Анимация манекенов: каждый кадр показа (по интерполированному положению мяча). */
  animate(vt: number, dt: number, simNow: number) {
    const ball = this.ball.position.clone(); // уже интерполирован цехом физики (координаты мира)
    ball.sub(this.center);
    this.stats.trail.push({ t: vt, h: ball.y, x: ball.x });
    while (this.stats.trail.length > 0 && vt - this.stats.trail[0].t > 2.2) this.stats.trail.shift();
    this.players.forEach((pl, i) => {
      const dirToMe = i === 0 ? -1 : 1;
      const incoming = this.lastHitter !== i;
      // тело смещается вбок за мячом (пружина без перелёта)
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

  /** Поза игрока: стойка, ракетка тянется к мячу, после удара — проводка. */
  private pose(pl: Mannequin, approach: number, ball: THREE.Vector3 | null, sinceSwing: number) {
    pl.restPose();
    const dir = pl.rotation.y > 0 ? 1 : -1; // куда смотрит (по x)
    // правая сторона игрока: у смотрящего в +x это +z, у смотрящего в −x это −z
    const R = dir;
    pl.position.y = -0.04;
    pl.bone('spine').rotation.x = 0.18;
    pl.bone('chest').rotation.x = 0.12;
    pl.bone('neck').rotation.x = -0.25;
    pl.updateWorldMatrix(true, true);
    // локальные координаты стола → координаты сцены
    const toWorld = (lx: number, ly: number, lz: number) => new THREE.Vector3(lx, ly, lz).add(this.center).add(this.world.position);
    const px = pl.position.x,
      pz = pl.position.z;
    // ноги: полуприсед, стопы на ширине плеч
    for (const s of ['L', 'R'] as const) {
      const side = s === 'R' ? R : -R;
      const foot = toWorld(px - dir * 0.02, 0.06, pz + side * 0.21);
      const knee = toWorld(px + dir * 0.6, 0.5, pz + side * 0.26);
      pl.reach(s, 'leg', foot, knee);
    }
    // левая рука — для равновесия
    pl.reach('L', 'arm', toWorld(px + dir * 0.28, 1.0, pz - R * 0.32), toWorld(px - dir * 0.3, 1.0, pz - R * 0.6));
    // правая с ракеткой: готовность справа-спереди, при подлёте мяча тянется к точке удара
    const ready = new THREE.Vector3(px + dir * 0.42, 1.02, pz + R * 0.3);
    const target = ready.clone();
    if (ball && approach > 0) {
      const reachTo = new THREE.Vector3(-dir * (TABLE.L / 2 + 0.22), THREE.MathUtils.clamp(ball.y, 0.85, 1.35), THREE.MathUtils.clamp(ball.z, pz - 0.75, pz + 0.75));
      target.lerp(reachTo, approach);
    }
    // проводка после удара: рука уходит вперёд-вверх и возвращается
    if (sinceSwing >= 0 && sinceSwing < 0.5) {
      const k = Math.sin((sinceSwing / 0.5) * Math.PI);
      target.add(new THREE.Vector3(dir * 0.25 * k, 0.28 * k, -R * 0.18 * k));
    }
    const hand = toWorld(target.x, target.y, target.z);
    const elbowPole = toWorld(px - dir * 0.1, 0.7, pz + R * 0.7);
    pl.reach('R', 'arm', hand, elbowPole);
  }
}
