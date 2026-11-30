// Звуковые зоны в окне мира (отладочный вид): коробки, шары и линии. Включённая зона подсвечена,
// у линии видна точка, из которой сейчас звучит её звук (ближайшая к слушателю).
import * as THREE from 'three';
import type { Zone } from '../audio/city';
import { LAYER, setLayer } from './view';

type Item = { zone: Zone; mat: THREE.LineBasicMaterial; dot: THREE.Points | null };

export class SoundZones {
  readonly group = new THREE.Group();
  private items: Item[] = [];

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  build(zones: Zone[]) {
    this.group.clear();
    this.items = [];
    for (const z of zones) {
      const s = z.shape;
      if (s.k === 'коробка' && s.max.x - s.min.x > 150) continue; // дождь над всем кварталом не рисуем
      const mat = new THREE.LineBasicMaterial({ color: '#7d8fb0', transparent: true, opacity: 0.4, depthTest: false });
      let obj: THREE.Object3D;
      let dot: THREE.Points | null = null;
      if (s.k === 'коробка') {
        const size = s.max.clone().sub(s.min);
        obj = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)), mat);
        obj.position.copy(s.min).addScaledVector(size, 0.5);
      } else if (s.k === 'шар') {
        obj = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(s.r, 2)), mat);
        obj.position.copy(s.c);
      } else {
        obj = new THREE.Line(new THREE.BufferGeometry().setFromPoints([s.a, s.b]), mat);
        // точка звука на линии — одного размера на экране, как значки источников
        dot = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)), new THREE.PointsMaterial({ color: '#ffcf5a', size: 12, sizeAttenuation: false, depthTest: false, transparent: true }));
        dot.frustumCulled = false;
        dot.renderOrder = 997;
        this.group.add(dot);
      }
      obj.renderOrder = 996;
      this.group.add(obj);
      this.items.push({ zone: z, mat, dot });
    }
    setLayer(this.group, LAYER.sound);
  }

  update(cam?: THREE.Vector3) {
    for (const it of this.items) {
      const on = it.zone.active;
      it.mat.color.set(on ? '#ffcf5a' : '#7d8fb0');
      it.mat.opacity = on ? 0.9 : 0.35;
      if (it.dot) {
        // точку у самой камеры не рисуем — она закрыла бы полкадра
        it.dot.visible = on && it.zone.loopVoices.length > 0 && (!cam || cam.distanceTo(it.zone.point) > 1);
        it.dot.position.copy(it.zone.point);
      }
    }
  }

  clear() {
    this.group.clear();
    this.items = [];
  }
}
