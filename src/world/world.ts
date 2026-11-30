// Мир — то, что движок показывает. Стоит на «столе» за платой цехов: так в одном кадре видно и
// игру, и машинное отделение под ней. Координаты внутри мира — свои (центр стола — ноль).
import * as THREE from 'three';
import { PAL } from '../config';
import { edgesOf, lineMat, segments } from '../viz/materials';
import { makeGrid } from '../viz/grid';
import { TextLabel } from '../viz/text';
import { LAYER, setLayer } from '../viz/view';

export const WORLD_ORIGIN = new THREE.Vector3(0, 0.6, -22);
export const WORLD_SIZE = { w: 56, d: 30 };

export class World extends THREE.Group {
  /** сюда кладётся всё содержимое мира (координаты мира) */
  readonly content = new THREE.Group();
  readonly title: TextLabel;

  constructor() {
    super();
    this.position.copy(WORLD_ORIGIN);
    const { w, d } = WORLD_SIZE;
    // тёмная столешница: пол мира темнее фона, на нём своя сетка; борта — тонкий контур
    const top = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#020509', transparent: true, opacity: 0.92, depthWrite: true }));
    top.position.y = 0;
    top.renderOrder = -5;
    this.add(top);
    const slab = new THREE.BoxGeometry(w, 0.6, d);
    slab.translate(0, -0.3, 0);
    // заливку бортов не делаем: в линейном цвете даже 3 % непрозрачности дают голубой туман на весь пол
    this.add(edgesOf(slab, lineMat(PAL.cold, 1.6, 0.85, 1.15)));
    const grid = makeGrid(Math.max(w, d), { minor: 1, major: 5, fade: 80, y: 0.012, strength: 1.1 });
    grid.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    this.add(grid);
    // уголки-скобки по краям стола мира — как у чертежа
    const c: number[] = [];
    const L = 1.6,
      y = 0.03;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = (sx * w) / 2,
          z = (sz * d) / 2;
        c.push(x, y, z, x - sx * L, y, z, x, y, z, x, y, z - sz * L);
      }
    this.add(segments(c, lineMat(PAL.cold, 3, 1, 1.8)));
    this.title = new TextLabel('МИР', { size: 0.42, font: 'head', weight: 600, color: PAL.hint, letterSpacing: 0.4 });
    this.title.position.set(0, -0.3, d / 2 + 0.02);
    this.add(this.title);
    setLayer(this, LAYER.world);
    this.title.layers.set(LAYER.labels);
    this.add(this.content);
  }

  /** мировая точка → координаты всей сцены */
  toScene(p: THREE.Vector3): THREE.Vector3 {
    return p.clone().add(WORLD_ORIGIN);
  }
}

/** Добавить предмет в мир со слоем «мир». */
export function addToWorld(world: World, obj: THREE.Object3D) {
  setLayer(obj, LAYER.world);
  obj.traverse((o) => {
    if (o instanceof TextLabel) o.layers.set(LAYER.labels);
  });
  world.content.add(obj);
  return obj;
}
