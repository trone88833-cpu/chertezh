// Мелкие помощники для интерфейса без библиотек.
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function button(label: string, title = '', cls = 'btn'): HTMLButtonElement {
  const b = h('button', cls, label);
  if (title) b.title = title;
  return b;
}

export function select(options: [string, string][], cls = 'sel'): HTMLSelectElement {
  const s = h('select', cls);
  for (const [v, t] of options) s.appendChild(new Option(t, v));
  return s;
}

export const num = (v: number, d = 2) => v.toFixed(d).replace('.', ',');
export const ms = (v: number) => (v < 0.005 ? '0,00' : num(v)) + ' мс';
export const groupInt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Холст под размер контейнера с учётом плотности пикселей. */
export class FitCanvas {
  readonly el: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  constructor(parent: HTMLElement) {
    this.el = h('canvas', 'fit');
    parent.appendChild(this.el);
    this.g = this.el.getContext('2d')!;
  }
  /** подогнать под контейнер; true — если размер изменился */
  fit(): boolean {
    const r = this.el.parentElement!.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(r.width)),
      hh = Math.max(1, Math.floor(r.height));
    if (w === this.w && hh === this.h && dpr === this.dpr) return false;
    this.w = w;
    this.h = hh;
    this.dpr = dpr;
    this.el.width = w * dpr;
    this.el.height = hh * dpr;
    this.el.style.width = w + 'px';
    this.el.style.height = hh + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }
  visible() {
    return this.el.offsetParent !== null;
  }
}
