// Камера для съёмки: именные точки, плавные переезды (разгон и торможение), облёт, слежение
// за импульсом, наезд в цех. Тряска — только на ударах и затухает. Плюс свободная камера мышью/пальцем.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clamp01, easeInOutCubic, smoother } from '../viz/anim';

export type CamPoint = { pos: [number, number, number]; look: [number, number, number]; fov: number };

export const CAM_POINTS: Record<string, CamPoint & { title: string }> = {
  overview: { title: 'Уровень целиком', pos: [9, 6.5, 11], look: [0, 0.6, 0], fov: 45 },
  table: { title: 'Стол для пинг-понга', pos: [0.6, 2.3, 5.4], look: [0, 0.95, 0], fov: 40 },
  tableLow: { title: 'Стол низко, сбоку', pos: [3.4, 1.35, 3.6], look: [-0.3, 1.05, -0.2], fov: 38 },
  tableTop: { title: 'Стол сверху', pos: [0, 6.6, 2.6], look: [0, 0.8, 0], fov: 40 },
  tableFar: { title: 'Стол издалека', pos: [10, 4.5, 12], look: [0, 0.9, 0], fov: 32 },
  street: { title: 'Квартал: дом, дорога, салон', pos: [-2, 13, 26], look: [0, 1.5, -4], fov: 50 },
  house: { title: 'У дома', pos: [-6, 4, 12], look: [-14, 1, 2], fov: 45 },
  showroom: { title: 'Витрина салона', pos: [20, 3.2, 6], look: [14, 1.8, -8], fov: 45 },
  sign: { title: 'Вывеска на ветру', pos: [-5.2, 2.5, -3.6], look: [-9.2, 3.1, -7.7], fov: 38 },
  engine: { title: 'Седан у дома, сбоку', pos: [-7.5, 1.9, 7.5], look: [-14, 0.9, 2.2], fov: 42 },
  park: { title: 'Парк и тротуар', pos: [-12, 2.6, 16], look: [-2, 1.2, 7], fov: 48 },
  yards: { title: 'За домами, дворы', pos: [0, 9, -8], look: [-12, 2, -34], fov: 50 },
  container: { title: 'Контейнер у дороги', pos: [13.5, 2.3, 15.5], look: [23, 1.4, 9], fov: 46 },
  hood: { title: 'Капот седана близко', pos: [-11.0, 1.7, 0.2], look: [-12.6, 0.85, 2.6], fov: 34 },
  dummies: { title: 'Манекены для толчка', pos: [-44.2, 2.0, 0.6], look: [-44.2, 1.0, 5.6], fov: 50 },
  retarget: { title: 'Две машины: низкий и высокий', pos: [-53.5, 3.8, -15.5], look: [-53.5, 0.95, -1.9], fov: 50 },
  retargetShort: { title: 'Низкий за рулём близко', pos: [-56.2, 1.75, -5.2], look: [-57.1, 1.05, -2.3], fov: 42 },
  retargetTall: { title: 'Высокий за рулём близко', pos: [-49.2, 1.85, -5.2], look: [-50.1, 1.15, -2.3], fov: 42 },
  signClose: { title: 'Вывеска в метре', pos: [-8.0, 3.3, -6.8], look: [-9.2, 3.0, -8.2], fov: 44 },
  door: { title: 'Дверь седана', pos: [-14.6, 0.55, 7.0], look: [-14.4, 0.95, 2.2], fov: 42 },
  pond: { title: 'Пруд в парке', pos: [-9.5, 2.4, 15.5], look: [-15, 0.2, 21.5], fov: 48 },
  road0: { title: 'Дорога к тоннелю', pos: [2, 3.2, 1.5], look: [40, 2.5, 0], fov: 50 },
  road1: { title: 'Дорога у тоннеля', pos: [30, 3.2, 1.5], look: [70, 3, 0], fov: 50 },
};

type Move = { from: CamPoint; to: CamPoint; t0: number; dur: number };
type Orbit = { center: THREE.Vector3; radius: number; height: number; a0: number; a1: number; t0: number; dur: number; fov: number; lookY: number };
type Follow = { get: () => THREE.Vector3 | null; offset: THREE.Vector3; fov: number; lag: number };
type Shake = { t0: number; amp: number; len: number };

export class CameraRig {
  readonly cam: THREE.PerspectiveCamera;
  pos = new THREE.Vector3(...CAM_POINTS.overview.pos);
  look = new THREE.Vector3(...CAM_POINTS.overview.look);
  fov = CAM_POINTS.overview.fov;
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
    // уже в нужном режиме — ничего не трогаем (иначе «не свободная» камера затирает только что поставленный план)
    if (on === this.free) {
      this.controls.enabled = on;
      return;
    }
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
    if (this.free) this.setFree(false);
    this.move = this.orbit = this.follow = null;
    this.pos.set(...p.pos);
    this.look.set(...p.look);
    this.fov = p.fov;
  }

  goTo(p: CamPoint, dur: number) {
    if (dur <= 0) return this.cut(p);
    if (this.free) this.setFree(false);
    this.orbit = this.follow = null;
    this.move = { from: this.current(), to: p, t0: this.t, dur };
  }

  orbitAround(center: THREE.Vector3, o: { radius: number; height: number; a0: number; a1: number; dur: number; fov?: number; lookY?: number }) {
    if (this.free) this.setFree(false);
    this.move = this.follow = null;
    this.orbit = { center: center.clone(), radius: o.radius, height: o.height, a0: o.a0, a1: o.a1, t0: this.t, dur: o.dur, fov: o.fov ?? this.fov, lookY: o.lookY ?? center.y };
  }

  followTarget(get: () => THREE.Vector3 | null, offset: THREE.Vector3, fov = 40, lag = 0.12) {
    if (this.free) this.setFree(false);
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
      this.pos.copy(this.cam.position);
      this.look.copy(this.controls.target);
      this.applyShake();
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
    this.applyShake();
    this.cam.updateProjectionMatrix();
  }

  /** тряска: только на ударах, быстро затухает (детерминированный шум от времени) */
  private applyShake() {
    let sx = 0,
      sy = 0;
    // время камеры сбрасывается при загрузке мира — тряска «из будущего» (t0 > t) выбрасывается, иначе она бесконечна
    this.shakes = this.shakes.filter((s) => this.t >= s.t0 && this.t - s.t0 < s.len * 1.5);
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
