// Подписи в 3D: текст рисуется на холсте (шрифт JetBrains Mono / Unbounded, кириллица, OFL)
// и кладётся на плоскость. Чтобы буквы были чёткими и в 4K, холст рисуется с запасом по плотности.
import * as THREE from 'three';
import { FONT_HEAD, FONT_MONO, PAL } from '../config';

export type TextOpts = {
  size?: number; // высота строки в метрах
  color?: string;
  font?: 'mono' | 'head';
  weight?: number;
  align?: 'left' | 'center' | 'right';
  bg?: string | null; // подложка
  border?: string | null;
  pad?: number; // в долях высоты строки
  billboard?: boolean;
  opacity?: number;
  glow?: number; // яркость (>1 — подхватит свечение)
  letterSpacing?: number; // в долях кегля
  maxWidthPx?: number;
};

const PX = 96; // пикселей на строку на холсте

export class TextLabel extends THREE.Mesh {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private opts: Required<Omit<TextOpts, 'bg' | 'border' | 'maxWidthPx'>> & { bg: string | null; border: string | null; maxWidthPx?: number };
  private text = '';
  billboard: boolean;

  constructor(text: string, opts: TextOpts = {}) {
    const canvas = document.createElement('canvas');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.toneMapped = false;
    super(new THREE.PlaneGeometry(1, 1), mat);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.tex = tex;
    this.opts = {
      size: 0.6,
      color: PAL.paper,
      font: 'mono',
      weight: 700,
      align: 'center',
      bg: null,
      border: null,
      pad: 0.35,
      billboard: false,
      opacity: 1,
      glow: 1,
      letterSpacing: 0.04,
      ...opts,
    } as TextLabel['opts'];
    this.billboard = this.opts.billboard;
    this.renderOrder = 20;
    this.setText(text);
    this.setOpacity(this.opts.opacity);
  }

  setOpacity(a: number) {
    (this.material as THREE.MeshBasicMaterial).opacity = a;
    this.visible = a > 0.003;
  }

  setColor(hex: string) {
    if (hex === this.opts.color) return;
    this.opts.color = hex;
    this.redraw();
  }

  setText(text: string) {
    if (text === this.text && this.canvas.width > 0) return;
    this.text = text;
    this.redraw();
  }

  private fontCss(px: number) {
    const fam = this.opts.font === 'head' ? FONT_HEAD : FONT_MONO;
    return `${this.opts.weight} ${px}px ${fam}`;
  }

  private redraw() {
    const { size, pad, align, bg, border, letterSpacing } = this.opts;
    const lines = this.text.split('\n');
    const ctx = this.ctx;
    const px = PX;
    ctx.font = this.fontCss(px);
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${letterSpacing * px}px`;
    let w = 1;
    for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    const padPx = pad * px;
    const lineH = px * 1.18;
    const cw = Math.ceil(w + padPx * 2);
    const ch = Math.ceil(lineH * lines.length + padPx * 1.2);
    this.canvas.width = cw;
    this.canvas.height = ch;
    ctx.font = this.fontCss(px);
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${letterSpacing * px}px`;
    ctx.clearRect(0, 0, cw, ch);
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cw, ch);
    }
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = px * 0.06;
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, cw - ctx.lineWidth, ch - ctx.lineWidth);
    }
    ctx.fillStyle = this.opts.color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    const x = align === 'left' ? padPx : align === 'right' ? cw - padPx : cw / 2;
    lines.forEach((l, i) => ctx.fillText(l, x, padPx * 0.6 + lineH * (i + 0.5)));
    // пересоздаём текстуру целиком: при обычном обновлении уменьшенные копии (мип-уровни)
    // оставались старыми — вдали была видна прежняя надпись
    this.tex.dispose();
    this.tex.needsUpdate = true;
    const hM = (size * ch) / px;
    const wM = (hM * cw) / ch;
    this.scale.set(wM, hM, 1);
    const mat = this.material as THREE.MeshBasicMaterial;
    mat.color.setScalar(this.opts.glow);
    // якорь: для left/right сдвигаем плоскость, чтобы позиция была краем
    this.geometry.dispose();
    const g = new THREE.PlaneGeometry(1, 1);
    if (align === 'left') g.translate(0.5, 0, 0);
    if (align === 'right') g.translate(-0.5, 0, 0);
    this.geometry = g;
  }

  /** ширина в метрах */
  get widthM() {
    return this.scale.x;
  }
}

/** Ждём шрифты с кириллицей, иначе первый кадр нарисует подписи запасным шрифтом. */
export async function loadFonts() {
  const probes = [
    `700 64px "JetBrains Mono"`,
    `500 64px "JetBrains Mono"`,
    `800 64px "JetBrains Mono"`,
    `700 64px "Unbounded"`,
    `500 64px "Unbounded"`,
  ];
  await Promise.all(probes.flatMap((p) => [document.fonts.load(p, 'Аа Яя 09'), document.fonts.load(p, 'Aa 09')]));
  await document.fonts.ready;
}

/** Повернуть все подписи-«билборды» к камере. */
export function faceCamera(root: THREE.Object3D, cam: THREE.Camera) {
  root.traverse((o) => {
    if (o instanceof TextLabel && o.billboard && o.visible) {
      o.quaternion.copy(cam.quaternion);
      if (o.parent) {
        const pq = new THREE.Quaternion();
        o.parent.getWorldQuaternion(pq);
        o.quaternion.premultiply(pq.invert());
      }
    }
  });
}
