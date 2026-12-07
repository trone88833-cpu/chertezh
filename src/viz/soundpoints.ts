// Значки источников звука в окне мира (отладочный вид звукового цеха): каждая заявка — точка.
// Цветные и крупные — те сто, что сейчас в колонках; серые мелкие — звучат молча.
import * as THREE from 'three';
import type { SoundSystem } from '../audio/mixer';
import { CAT_COLORS, CRICKET_LIFT_DB, type Cat } from '../audio/programs';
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
  // в колонках — три размера по громкости у слушателя (07.12): громкие крупнее, ночью сверчки на 8 дБ громче — точки крупнее,
  // после выстрела притихшие — мельче (или уходят из колонок)
  private liveL: THREE.Points;
  private liveM: THREE.Points;
  private liveS: THREE.Points;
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
    this.liveS = mk(7, 1);
    this.liveM = mk(10, 1);
    this.liveL = mk(14, 1);
    this.group.add(this.quiet, this.liveS, this.liveM, this.liveL);
    setLayer(this.group, LAYER.sound);
    scene.add(this.group);
  }

  /** all: false — только те, что сейчас в колонках (серые «молчащие» не рисуем: в сценах зон они забивали кадр, 07.12) */
  update(S: SoundSystem | null, all = true) {
    const sets = [this.liveL, this.liveM, this.liveS, this.quiet];
    const counts = [0, 0, 0, 0];
    if (S) {
      for (const v of S.voices) {
        // музыка, радио, дождь вокруг слушателя — без места в мире, значка нет
        if (v.prog.flat) continue;
        const lv = v.key === 'сверчок' ? v.level - CRICKET_LIFT_DB : v.level; // сверчки подняты в звуке, значки — по прежней шкале
        const k = !v.live ? 3 : lv > -62 ? 0 : lv > -75 ? 1 : 2;
        if (k === 3 && !all) continue;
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
