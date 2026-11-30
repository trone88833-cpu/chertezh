// Значки источников звука в окне мира (отладочный вид звукового цеха): каждая заявка — точка.
// Цветные и крупные — те сто, что сейчас в колонках; серые мелкие — звучат молча.
import * as THREE from 'three';
import type { SoundSystem } from '../audio/mixer';
import { CAT_COLORS, type Cat } from '../audio/programs';
import { LAYER, setLayer } from './view';

const MAX = 2000;

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.lineWidth = 7;
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SoundPoints {
  readonly group = new THREE.Group();
  private live: THREE.Points;
  private quiet: THREE.Points;
  private col = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const tex = dotTexture();
    const mk = (size: number, opacity: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
      geo.setDrawRange(0, 0);
      const m = new THREE.PointsMaterial({ size, sizeAttenuation: false, map: tex, vertexColors: true, transparent: true, opacity, depthTest: false, depthWrite: false, alphaTest: 0.05, toneMapped: false });
      const p = new THREE.Points(geo, m);
      p.frustumCulled = false;
      p.renderOrder = 990;
      return p;
    };
    this.quiet = mk(5, 0.55);
    this.live = mk(11, 1);
    this.group.add(this.quiet, this.live);
    setLayer(this.group, LAYER.sound);
    scene.add(this.group);
  }

  update(S: SoundSystem | null) {
    const sets = [this.live, this.quiet];
    const counts = [0, 0];
    if (S) {
      for (const v of S.voices) {
        // музыка, радио, дождь вокруг слушателя — без места в мире, значка нет
        if (v.prog.flat) continue;
        const k = v.live ? 0 : 1;
        if (counts[k] >= MAX) continue;
        const geo = sets[k].geometry;
        const pa = geo.attributes.position.array as Float32Array;
        const ca = geo.attributes.color.array as Float32Array;
        const i = counts[k]++;
        pa[i * 3] = v.pos.x;
        pa[i * 3 + 1] = v.pos.y;
        pa[i * 3 + 2] = v.pos.z;
        if (v.live) this.col.set(CAT_COLORS[v.prog.cat as Cat]);
        else this.col.set('#9aa3ad');
        ca[i * 3] = this.col.r;
        ca[i * 3 + 1] = this.col.g;
        ca[i * 3 + 2] = this.col.b;
      }
    }
    sets.forEach((p, k) => {
      p.geometry.setDrawRange(0, counts[k]);
      p.geometry.attributes.position.needsUpdate = true;
      p.geometry.attributes.color.needsUpdate = true;
    });
  }
}
