// Материалы мира — обычные физически корректные (PBR): краска, пластик, металл, стекло, резина,
// бетон, асфальт, трава. Текстуры рисуются кодом на холсте — свои, без чужих файлов.
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Rng } from '../core/rng';

export function std(color: THREE.ColorRepresentation, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

/** Автомобильная краска: основной слой + лак сверху. */
export function paint(color: THREE.ColorRepresentation) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
}

export function glass(tint: THREE.ColorRepresentation = '#1d2a33', opacity = 0.55) {
  return new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.05, metalness: 0, transparent: true, opacity, envMapIntensity: 1.4, side: THREE.DoubleSide });
}

export const rubber = () => std('#1b1c1e', 0.9, 0);
export const chrome = () => std('#c9ced4', 0.18, 1);
export const plastic = (c: THREE.ColorRepresentation = '#c7cbd1') => std(c, 0.5, 0);

/** Тонкие линии отладки (тела физики, кости, путь) — видны только в отладочном слое. */
export function debugLines(color: THREE.ColorRepresentation, opacity = 1) {
  const m = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthTest: false });
  return m;
}

// ───────── текстуры, нарисованные кодом ─────────

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = 1, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Пол «пустого уровня»: светло-серый бетон с сеткой через 1 м и толстыми линиями через 5 м — как в черновых уровнях. */
export function prototypeFloor(size: number) {
  const t = canvasTex(
    1024,
    1024,
    (g) => {
      g.fillStyle = '#827f7a';
      g.fillRect(0, 0, 1024, 1024);
      const r = new Rng('floor');
      for (let i = 0; i < 9000; i++) {
        const v = 130 + r.next() * 30;
        g.fillStyle = `rgba(${v},${v + 3},${v + 6},0.25)`;
        g.fillRect(r.next() * 1024, r.next() * 1024, 2, 2);
      }
      // 5 × 5 метров на одну плитку текстуры
      g.strokeStyle = 'rgba(40,44,50,0.35)';
      g.lineWidth = 2;
      for (let i = 0; i <= 5; i++) {
        const p = (i / 5) * 1024;
        g.beginPath();
        g.moveTo(p, 0);
        g.lineTo(p, 1024);
        g.moveTo(0, p);
        g.lineTo(1024, p);
        g.stroke();
      }
      g.strokeStyle = 'rgba(30,34,40,0.6)';
      g.lineWidth = 6;
      g.strokeRect(0, 0, 1024, 1024);
    },
    size / 5,
  );
  return std('#ffffff', 0.85, 0, { map: t });
}

export function asphalt(repeat: number) {
  const t = canvasTex(
    512,
    512,
    (g) => {
      g.fillStyle = '#3b3d40';
      g.fillRect(0, 0, 512, 512);
      const r = new Rng('asphalt');
      for (let i = 0; i < 26000; i++) {
        const v = 40 + r.next() * 50;
        g.fillStyle = `rgba(${v},${v},${v + 2},0.5)`;
        g.fillRect(r.next() * 512, r.next() * 512, 1.5, 1.5);
      }
    },
    repeat,
  );
  return std('#ffffff', 0.92, 0, { map: t });
}

export function grass(repeat: number) {
  const t = canvasTex(
    512,
    512,
    (g) => {
      g.fillStyle = '#4f6a37';
      g.fillRect(0, 0, 512, 512);
      const r = new Rng('grass');
      for (let i = 0; i < 30000; i++) {
        const gr = 80 + r.next() * 60;
        g.fillStyle = `rgba(${50 + r.next() * 30},${gr},${35 + r.next() * 20},0.45)`;
        g.fillRect(r.next() * 512, r.next() * 512, 1.5, 3);
      }
    },
    repeat,
  );
  return std('#ffffff', 0.95, 0, { map: t });
}

export function concrete(repeat: number, base = '#a9a8a3') {
  const t = canvasTex(
    256,
    256,
    (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 256, 256);
      const r = new Rng('concrete' + base);
      for (let i = 0; i < 6000; i++) {
        const v = 140 + r.next() * 60;
        g.fillStyle = `rgba(${v},${v},${v - 4},0.25)`;
        g.fillRect(r.next() * 256, r.next() * 256, 2, 2);
      }
    },
    repeat,
  );
  return std('#ffffff', 0.9, 0, { map: t });
}

/** Фасад с окнами: этажи по 3 м, окна по 2,4 м. Рисуем на ширину стены в метрах. */
export function facade(wM: number, hM: number, base = '#c9c3b8', win = '#35414d') {
  const pxPerM = 32;
  const t = canvasTex(Math.ceil(wM * pxPerM), Math.ceil(hM * pxPerM), (g) => {
    const W = wM * pxPerM,
      H = hM * pxPerM;
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    const floors = Math.floor(hM / 3);
    const cols = Math.floor(wM / 2.4);
    for (let f = 0; f < floors; f++)
      for (let c = 0; c < cols; c++) {
        const x = (c * 2.4 + 0.5) * pxPerM,
          y = H - (f * 3 + 2.6) * pxPerM;
        g.fillStyle = win;
        g.fillRect(x, y, 1.4 * pxPerM, 1.6 * pxPerM);
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(x, y, 1.4 * pxPerM, 0.25 * pxPerM);
      }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.repeat.set(1, 1);
  return std('#ffffff', 0.85, 0, { map: t });
}

// ───────── подписи как в редакторе ─────────

export function nameTag(text: string, cls = 'tag') {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  const o = new CSS2DObject(d);
  o.center.set(0.5, 1);
  return o;
}
