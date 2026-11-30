// Дальние дома: кольцо вокруг квартала. У каждого две версии: подробная (окна, крыша) и простая
// коробка. Ближе 95 м — подробная, дальше — простая. Как в больших играх, смена версии идёт не скачком:
// секунду обе рисуются через точку, шахматкой (одна — в чётные точки, другая — в нечётные),
// а потом отдельный проход кадра эти дырки залечивает. Туман прячет простоту дальних коробок.
import * as THREE from 'three';
import { Rng } from '../core/rng';
import { facade, std } from '../viz/materials';

type House = { pos: THREE.Vector3; w: number; d: number; h: number; lod: [THREE.Group, THREE.Group]; cur: 0 | 1; trans: { from: 0 | 1; to: 0 | 1; t: number } | null };

export const LOD_DIST = 95;

export class FarHouses {
  readonly houses: House[] = [];
  /** сколько домов сейчас в смене версии */
  transitions = 0;
  switches = 0;

  constructor(parent: THREE.Object3D) {
    const rng = new Rng('дальние дома');
    const greys = ['#b9b2a6', '#a7a9ab', '#c4b9a3', '#9fa6a8', '#b3a596'];
    const n = 22;
    const facades = new Map<string, THREE.Material>();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.08, 0.08);
      const r = rng.range(78, 112);
      const pos = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      const w = rng.range(10, 18),
        d = rng.range(10, 16),
        h = rng.range(10, 34);
      const col = rng.pick(greys);
      // подробная: фасад с окнами, крыша, карниз
      const lod0 = new THREE.Group();
      // фасады общие на несколько домов — далеко, разницы не видно, а памяти меньше
      let fm = facades.get(col);
      if (!fm) {
        fm = facade(14, 24, col, '#33404c');
        facades.set(col, fm);
      }
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [fm, fm, std('#6d6a64', 0.9), std('#6d6a64', 0.9), fm, fm] as unknown as THREE.Material);
      body.position.y = h / 2;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.6, d + 0.6), std('#5c5a56', 0.8));
      roof.position.y = h + 0.3;
      const box2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 2.2, d * 0.3), std('#7a7772', 0.8));
      box2.position.set(w * 0.15, h + 1.7, -d * 0.1);
      lod0.add(body, roof, box2);
      // простая: одна коробка
      const lod1 = new THREE.Group();
      const plain = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(col, 0.95));
      plain.position.y = h / 2;
      lod1.add(plain);
      for (const g of [lod0, lod1]) {
        g.position.copy(pos);
        g.rotation.y = -a;
        g.userData.kind = 'дальний дом';
        g.traverse((o) => {
          o.castShadow = true;
          o.receiveShadow = true;
        });
        parent.add(g);
      }
      lod1.visible = false;
      this.houses.push({ pos, w, d, h, lod: [lod0, lod1], cur: 0, trans: null });
    }
  }

  /** коробки для лучей (этап 6) */
  boxes() {
    return this.houses.map((hs) => {
      const s = Math.max(hs.w, hs.d) / 2;
      return { min: new THREE.Vector3(hs.pos.x - s, 0, hs.pos.z - s), max: new THREE.Vector3(hs.pos.x + s, hs.h, hs.pos.z + s), grey: 0.6 };
    });
  }

  /** выбор версии по расстоянию до камеры; checker — плавная смена шахматкой (в кадре по слоям) */
  update(cam: THREE.Vector3, dt: number, checker: boolean, slow: boolean) {
    this.transitions = 0;
    for (const hs of this.houses) {
      const dist = Math.hypot(cam.x - hs.pos.x, cam.z - hs.pos.z);
      const want: 0 | 1 = dist < LOD_DIST - (hs.cur === 1 ? 3 : -3) ? 0 : 1;
      if (!hs.trans && want !== hs.cur) {
        this.switches++;
        if (!checker) {
          hs.lod[hs.cur].visible = false;
          hs.cur = want;
          hs.lod[want].visible = true;
          continue;
        }
        hs.trans = { from: hs.cur, to: want, t: 0 };
        hs.lod[want].visible = true;
        mark(hs.lod[hs.cur], 1);
        mark(hs.lod[want], 2);
      }
      if (hs.trans) {
        this.transitions++;
        hs.trans.t += dt;
        if (hs.trans.t >= (slow ? 5 : 1.2) || !checker) {
          hs.lod[hs.trans.from].visible = false;
          mark(hs.lod[hs.trans.from], 0);
          mark(hs.lod[hs.trans.to], 0);
          hs.cur = hs.trans.to;
          hs.trans = null;
        }
      }
    }
  }
}

function mark(g: THREE.Object3D, v: number) {
  g.traverse((o) => {
    o.userData.checker = v;
  });
}
