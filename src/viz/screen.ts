// «Экран цеха» — плоскость над блоком, на которой видна работа цеха: очередь, ячейки, строчки,
// числа. Рисуется на холсте и обновляется только когда что-то изменилось (бережём телефон).
import * as THREE from 'three';
import { FONT_HEAD, FONT_MONO, PAL } from '../config';

export type Painter = (g: ScreenCtx) => void;

export class ScreenCtx {
  constructor(
    readonly c: CanvasRenderingContext2D,
    readonly W: number,
    readonly H: number,
  ) {}
  mono(px: number, weight = 600) {
    this.c.font = `${weight} ${px}px ${FONT_MONO}`;
  }
  head(px: number, weight = 600) {
    this.c.font = `${weight} ${px}px ${FONT_HEAD}`;
  }
  text(s: string, x: number, y: number, color: string = PAL.paper, align: CanvasTextAlign = 'left') {
    this.c.fillStyle = color;
    this.c.textAlign = align;
    this.c.textBaseline = 'middle';
    this.c.fillText(s, x, y);
  }
  rect(x: number, y: number, w: number, h: number, fill?: string | null, stroke?: string | null, lw = 3) {
    if (fill) {
      this.c.fillStyle = fill;
      this.c.fillRect(x, y, w, h);
    }
    if (stroke) {
      this.c.strokeStyle = stroke;
      this.c.lineWidth = lw;
      this.c.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, color: string, lw = 2) {
    this.c.strokeStyle = color;
    this.c.lineWidth = lw;
    this.c.beginPath();
    this.c.moveTo(x1, y1);
    this.c.lineTo(x2, y2);
    this.c.stroke();
  }
  /** рамка экрана с уголками-скобками, как у HUD голограммы */
  frame(color: string, title?: string, right?: string) {
    const { c, W, H } = this;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(3,9,18,0.94)';
    c.fillRect(0, 0, W, H);
    // тонкая сетка внутри
    c.strokeStyle = 'rgba(94,225,255,0.05)';
    c.lineWidth = 1;
    for (let x = 0; x < W; x += 32) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, H);
      c.stroke();
    }
    for (let y = 0; y < H; y += 32) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
    }
    c.strokeStyle = color + '66';
    c.lineWidth = 3;
    c.strokeRect(1.5, 1.5, W - 3, H - 3);
    const k = 34;
    c.strokeStyle = color;
    c.lineWidth = 7;
    const corner = (x: number, y: number, dx: number, dy: number) => {
      c.beginPath();
      c.moveTo(x + dx * k, y);
      c.lineTo(x, y);
      c.lineTo(x, y + dy * k);
      c.stroke();
    };
    corner(3.5, 3.5, 1, 1);
    corner(W - 3.5, 3.5, -1, 1);
    corner(3.5, H - 3.5, 1, -1);
    corner(W - 3.5, H - 3.5, -1, -1);
    if (title) {
      this.mono(34, 800);
      this.text(title, 30, 44, color);
    }
    if (right) {
      this.mono(28, 600);
      this.text(right, W - 30, 44, PAL.hint, 'right');
    }
    if (title || right) this.line(24, 78, W - 24, 78, color + '44', 2);
  }
}

export class Screen extends THREE.Mesh {
  readonly canvas: HTMLCanvasElement;
  readonly g: ScreenCtx;
  private tex: THREE.CanvasTexture;
  private lastKey = '';
  painter: Painter | null = null;

  constructor(wM: number, hM: number, pxW = 1024) {
    const pxH = Math.round((pxW * hM) / wM);
    const canvas = document.createElement('canvas');
    canvas.width = pxW;
    canvas.height = pxH;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    // экран почти непрозрачный и пишет глубину: подписи и цеха за ним не просвечивают
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: true, side: THREE.DoubleSide });
    mat.toneMapped = false;
    super(new THREE.PlaneGeometry(wM, hM), mat);
    this.canvas = canvas;
    this.tex = tex;
    this.g = new ScreenCtx(canvas.getContext('2d')!, pxW, pxH);
    this.renderOrder = 15;
  }

  setOpacity(a: number) {
    (this.material as THREE.MeshBasicMaterial).opacity = a;
    this.visible = a > 0.003;
  }

  /** Перерисовать, если изменился ключ состояния (строка из всего, что видно на экране). */
  update(key: string) {
    if (!this.painter || key === this.lastKey) return;
    this.lastKey = key;
    this.painter(this.g);
    this.tex.dispose(); // иначе мип-уровни остаются от прошлой картинки (вдали экран показывал старое)
    this.tex.needsUpdate = true;
  }
  invalidate() {
    this.lastKey = '';
  }
}
