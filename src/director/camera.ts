// Камера для съёмки: именные точки, плавные переезды (разгон и торможение), облёт, слежение
// за импульсом, наезд в цех. Тряска — только на ударах и затухает. Плюс свободная камера мышью/пальцем.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clamp01, easeInOutCubic, smoother } from '../viz/anim';

export type CamPoint = { pos: [number, number, number]; look: [number, number, number]; fov: number };

export const CAM_POINTS: Record<string, CamPoint & { title: string }> = {
  wide: { title: 'Общий план: мир и цеха', pos: [0, 36, 70], look: [0, -2, -2], fov: 42 },
  board: { title: 'Плата цехов сверху', pos: [0, 48, 46], look: [0, 0, 12], fov: 40 },
  exec: { title: 'Исполнитель крупно', pos: [-16, 6.2, 31], look: [-16, 3.0, 18.5], fov: 38 },
  execTop: { title: 'Кольцо тактов', pos: [-16, 14, 25], look: [-16, 4.8, 16], fov: 40 },
  render: { title: 'Цех «Кадр»', pos: [0, 5.6, 14], look: [0, 2.9, 2], fov: 40 },
  physics: { title: 'Цех «Физика»', pos: [-24, 5.6, 14], look: [-24, 2.9, 2], fov: 40 },
  world: { title: 'Мир целиком', pos: [0, 30, 12], look: [0, 0, -22], fov: 42 },
  table: { title: 'Стол для пинг-понга', pos: [-17, 3.1, -6.6], look: [-17, 1.05, -13], fov: 40 },
  tableLow: { title: 'Стол низко, сбоку', pos: [-13.4, 1.5, -9.4], look: [-17.3, 1.15, -13.2], fov: 38 },
  tableTop: { title: 'Стол сверху', pos: [-17, 7.6, -9.4], look: [-17, 0.8, -13], fov: 40 },
  tableBoard: { title: 'Стол и цех физики', pos: [-38, 8.5, 12], look: [-19.5, 1.2, -6.5], fov: 40 },
};

type Move = { from: CamPoint; to: CamPoint; t0: number; dur: number };
type Orbit = { center: THREE.Vector3; radius: number; height: number; a0: number; a1: number; t0: number; dur: number; fov: number; lookY: number };
type Follow = { get: () => THREE.Vector3 | null; offset: THREE.Vector3; fov: number; lag: number };
type Shake = { t0: number; amp: number; len: number };

export class CameraRig {
  readonly cam: THREE.PerspectiveCamera;
  pos = new THREE.Vector3(...CAM_POINTS.wide.pos);
  look = new THREE.Vector3(...CAM_POINTS.wide.look);
  fov = CAM_POINTS.wide.fov;
  private move: Move | null = null;
  private orbit: Orbit | null = null;
  private follow: Follow | null = null;
  private shakes: Shake[] = [];
  private controls: OrbitControls;
  free = false;
  /** время режиссёра */
  t = 0;

  constructor(cam: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.cam = cam;
    this.controls = new OrbitControls(cam, dom);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomSpeed = 0.6;
    this.apply();
  }

  current(): CamPoint {
    return { pos: [this.pos.x, this.pos.y, this.pos.z], look: [this.look.x, this.look.y, this.look.z], fov: this.fov };
  }

  setFree(on: boolean) {
    this.free = on;
    this.controls.enabled = on;
    if (on) {
      this.move = this.orbit = this.follow = null;
      this.controls.target.copy(this.look);
      this.controls.update();
    } else {
      this.pos.copy(this.cam.position);
      this.look.copy(this.controls.target);
    }
  }

  cut(p: CamPoint) {
    this.move = this.orbit = this.follow = null;
    this.pos.set(...p.pos);
    this.look.set(...p.look);
    this.fov = p.fov;
  }

  goTo(p: CamPoint, dur: number) {
    if (dur <= 0) return this.cut(p);
    this.orbit = this.follow = null;
    this.move = { from: this.current(), to: p, t0: this.t, dur };
  }

  orbitAround(center: THREE.Vector3, o: { radius: number; height: number; a0: number; a1: number; dur: number; fov?: number; lookY?: number }) {
    this.move = this.follow = null;
    this.orbit = { center: center.clone(), radius: o.radius, height: o.height, a0: o.a0, a1: o.a1, t0: this.t, dur: o.dur, fov: o.fov ?? this.fov, lookY: o.lookY ?? center.y };
  }

  followTarget(get: () => THREE.Vector3 | null, offset: THREE.Vector3, fov = 40, lag = 0.12) {
    this.move = this.orbit = null;
    this.follow = { get, offset, fov, lag };
  }

  shake(amp: number, len = 0.5) {
    this.shakes.push({ t0: this.t, amp, len });
  }

  update(dt: number) {
    this.t += dt;
    if (this.free) {
      this.controls.update();
      return;
    }
    if (this.move) {
      const m = this.move;
      const k = smoother(clamp01((this.t - m.t0) / m.dur));
      this.pos.set(...m.from.pos).lerp(new THREE.Vector3(...m.to.pos), k);
      this.look.set(...m.from.look).lerp(new THREE.Vector3(...m.to.look), k);
      this.fov = m.from.fov + (m.to.fov - m.from.fov) * k;
      if (k >= 1) this.move = null;
    } else if (this.orbit) {
      const o = this.orbit;
      const k = easeInOutCubic(clamp01((this.t - o.t0) / o.dur));
      const a = o.a0 + (o.a1 - o.a0) * k;
      this.pos.set(o.center.x + Math.sin(a) * o.radius, o.center.y + o.height, o.center.z + Math.cos(a) * o.radius);
      this.look.set(o.center.x, o.lookY, o.center.z);
      this.fov = o.fov;
    } else if (this.follow) {
      const f = this.follow;
      const p = f.get();
      if (p) {
        const want = p.clone().add(f.offset);
        const k = 1 - Math.exp(-dt / Math.max(0.01, f.lag));
        this.pos.lerp(want, k);
        this.look.lerp(p, k);
        this.fov += (f.fov - this.fov) * k;
      }
    }
    this.apply();
  }

  private apply() {
    this.cam.position.copy(this.pos);
    this.cam.fov = this.fov;
    this.cam.lookAt(this.look);
    // тряска: только на ударах, быстро затухает (детерминированный шум от времени)
    let sx = 0,
      sy = 0;
    this.shakes = this.shakes.filter((s) => this.t - s.t0 < s.len * 1.5);
    for (const s of this.shakes) {
      const u = (this.t - s.t0) / s.len;
      const env = Math.exp(-u * 4);
      sx += Math.sin(this.t * 61.0 + s.t0 * 13) * s.amp * env;
      sy += Math.sin(this.t * 47.0 + s.t0 * 7 + 1.3) * s.amp * env;
    }
    if (sx || sy) {
      this.cam.rotateX(sy * 0.02);
      this.cam.rotateY(sx * 0.02);
    }
    this.cam.updateProjectionMatrix();
  }
}
