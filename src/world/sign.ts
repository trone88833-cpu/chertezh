// Вывеска «КАФЕ» на кронштейне у дома. Её качает ветер (порывы), а дальше она живёт сама: физика
// маятника с трением. Звуковой цех смотрит, как быстро она качается, и сам решает скрипнуть —
// кубика для этого в миссии нет ни одного (это «звук от движения» — docs/карта/звук.md).
import * as THREE from 'three';
import { std } from '../viz/materials';
import { Rng } from '../core/rng';

export class HangingSign {
  readonly group = new THREE.Group();
  readonly pivot = new THREE.Group();
  /** угол, рад и скорость качания, рад/с */
  angle = 0;
  omega = 0;
  private t = 0;
  private ph: number[];
  readonly hinge = new THREE.Vector3();

  constructor(parent: THREE.Object3D, at: THREE.Vector3, seed: string) {
    const rng = new Rng(seed + ':вывеска');
    this.ph = [rng.range(0, 6), rng.range(0, 6), rng.range(0, 6), rng.range(0, 6)];
    const metal = std('#2f3338', 0.45, 0.8);
    // кронштейн торчит из стены (вдоль +z)
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.05), metal);
    rod.position.set(0, 0, 0.52);
    rod.castShadow = true;
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.75), metal);
    brace.position.set(0, -0.26, 0.3);
    brace.rotation.x = -0.72;
    this.group.add(rod, brace);
    // сама вывеска висит на двух кольцах под кронштейном и качается вокруг него
    this.pivot.position.set(0, -0.03, 0.55);
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = '#6b2f24';
    g.fillRect(0, 0, 256, 160);
    g.strokeStyle = '#d8c39a';
    g.lineWidth = 8;
    g.strokeRect(10, 10, 236, 140);
    g.fillStyle = '#f0e3c4';
    g.font = '700 64px Inter, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('КАФЕ', 128, 84);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    // доска лежит в плоскости кронштейна: широкие стороны с надписью смотрят вдоль улицы (±x)
    const face = std('#ffffff', 0.6, 0, { map: tex });
    const edge = std('#4a2219', 0.7);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.78), [face, face, edge, edge, edge, edge]);
    board.position.y = -0.33;
    board.castShadow = true;
    for (const z of [-0.28, 0.28]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12), metal);
      ring.position.set(0, -0.04, z);
      this.pivot.add(ring);
    }
    this.pivot.add(board);
    this.group.add(this.pivot);
    this.group.position.copy(at);
    parent.add(this.group);
    this.hinge.copy(at).add(new THREE.Vector3(0, -0.2, 0.55));
  }

  /** ветер: порывы из нескольких медленных волн, днём сильнее */
  wind(t: number) {
    const p = this.ph;
    // порывы почти всё время, иногда затихает
    const gust = Math.max(0, 0.55 + Math.sin(0.23 * t + p[0]) * 0.6 + Math.sin(0.61 * t + p[1]) * 0.4);
    return gust * (Math.sin(1.9 * t + p[2]) * 1.0 + Math.sin(3.3 * t + p[3]) * 0.55 + 0.35);
  }

  /** шаг физики маятника: длина 0,33 м, трение в кольцах */
  step(dt: number) {
    this.t += dt;
    const g = 9.81 / 0.33;
    const acc = -g * Math.sin(this.angle) - 0.55 * this.omega + 4.5 * this.wind(this.t);
    this.omega += acc * dt;
    this.angle += this.omega * dt;
    this.pivot.rotation.z = this.angle;
  }
}
