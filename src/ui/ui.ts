// Интерфейс поверх движка: этапы, режиссёр (сцены, пауза, шаг, замедление), камеры, слои,
// чистая картинка и полоска кадра 33 мс. Всё крупное и удобное для пальца — потом поедет в Telegram.
import { ENGINE_NAME, ENGINE_NAME_NOTE, FRAME_BUDGET_MS, MAX_BUILT_STAGE, STAGES } from '../config';
import type { App } from '../app';
import { PHASES, PHASE_WS, type Phase } from '../core/engine';
import type { LayerName } from '../viz/view';

const PHASE_RU: Record<Phase, string> = { scripts: 'скрипты', physics: 'физика', anim: 'анимация', sound: 'звук', render: 'кадр' };
const PHASE_COL: Record<Phase, string> = { scripts: '#ffb23e', physics: '#5ee1ff', anim: '#9ff2ff', sound: '#3aa6d6', render: '#c9f6ff' };
const LAYER_RU: Record<LayerName, string> = { world: 'мир', wires: 'провода', board: 'цеха', labels: 'подписи', grid: 'сетка' };
const fmt = (v: number) => (v < 0.005 ? '0,00' : v.toFixed(2).replace('.', ','));

export class Ui {
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  clean = false;
  barOnly = false;
  private lastBar = 0;

  constructor(
    private app: App,
    root: HTMLElement,
  ) {
    this.root = root;
    this.build();
    window.addEventListener('keydown', (ev) => this.key(ev));
  }

  private h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html) e.innerHTML = html;
    return e;
  }

  private build() {
    const r = this.root;
    r.innerHTML = '';
    // ── шапка: имя и этапы
    const top = this.h('div', 'top panel');
    const brand = this.h('div', 'brand');
    brand.innerHTML = `<div class="name">${ENGINE_NAME}</div><div class="note">${ENGINE_NAME_NOTE}</div>`;
    top.appendChild(brand);
    const stages = this.h('div', 'stages');
    for (const s of STAGES) {
      const b = this.h('button', 'stage', `<b>${s.n}</b>`);
      b.title = s.title + (s.n > MAX_BUILT_STAGE ? ' — ещё не построен' : '');
      if (s.n > MAX_BUILT_STAGE) b.classList.add('locked');
      b.onclick = () => s.n <= MAX_BUILT_STAGE && this.app.setStage(s.n);
      stages.appendChild(b);
    }
    top.appendChild(stages);
    const st = this.h('div', 'stage-title');
    this.el.stageTitle = st;
    top.appendChild(st);
    r.appendChild(top);

    // ── режиссёр
    const dir = this.h('div', 'director panel');
    const sel = this.h('select', 'scene-select');
    sel.appendChild(new Option('— сцена —', ''));
    for (const s of this.app.scenes()) sel.appendChild(new Option(s.title, s.id));
    this.el.sceneSel = sel;
    const play = this.h('button', 'btn accent', '▶ дубль');
    play.title = 'Сыграть сцену с начала';
    play.onclick = () => sel.value && this.app.playScene(sel.value);
    const pause = this.h('button', 'btn', '❚❚');
    pause.title = 'Пауза (пробел)';
    pause.onclick = () => this.togglePause();
    this.el.pause = pause;
    const step = this.h('button', 'btn', '▸|');
    step.title = 'Шаг на кадр (→)';
    step.onclick = () => this.app.step();
    const speed = this.h('select', 'speed');
    for (const [v, t] of [
      ['1', '1×'],
      ['0.5', '½×'],
      ['0.25', '¼×'],
      ['0.125', '⅛×'],
    ])
      speed.appendChild(new Option(t, v));
    speed.onchange = () => (this.app.speed = Number(speed.value));
    speed.title = 'Замедление';
    const tempo = this.h('button', 'btn', '');
    tempo.title = 'По шагам: движок останавливается внутри такта и показывает, кому что даёт';
    tempo.onclick = () => this.app.setTempo(this.app.engine.tempo === 'real' ? 'explain' : 'real');
    this.el.tempo = tempo;
    const row1 = this.h('div', 'row');
    row1.append(sel, play);
    const row2 = this.h('div', 'row');
    row2.append(pause, step, speed, tempo);
    // камера
    const cam = this.h('select', 'cam-select');
    cam.appendChild(new Option('— камера —', ''));
    for (const [k, p] of Object.entries(this.app.camPoints())) cam.appendChild(new Option(p.title, k));
    cam.onchange = () => {
      const p = this.app.camPoints()[cam.value];
      if (p) {
        this.app.director.stop();
        if (this.app.rig.free) this.app.rig.setFree(false);
        this.app.rig.goTo(p, 1.6);
      }
      cam.value = '';
    };
    const free = this.h('button', 'btn', 'свободная');
    free.title = 'Свободная камера мышью или пальцем (F)';
    free.onclick = () => this.toggleFree();
    this.el.free = free;
    const row3 = this.h('div', 'row');
    row3.append(cam, free);
    // слои
    const layers = this.h('div', 'row layers');
    for (const k of Object.keys(LAYER_RU) as LayerName[]) {
      const b = this.h('button', 'chip on', LAYER_RU[k]);
      b.onclick = () => {
        this.app.view.setLayer(k, !this.app.view.layers[k]);
        b.classList.toggle('on', this.app.view.layers[k]);
      };
      layers.appendChild(b);
    }
    const bg = this.h('button', 'chip', 'без фона');
    bg.title = 'Прозрачный фон — для наложения в монтаже';
    bg.onclick = () => {
      this.app.view.setTransparent(!this.app.view.transparent);
      bg.classList.toggle('on', this.app.view.transparent);
      document.body.classList.toggle('transparent', this.app.view.transparent);
    };
    layers.appendChild(bg);
    const cleanBtn = this.h('button', 'btn wide', 'чистая картинка (H)');
    cleanBtn.onclick = () => this.setClean(true);
    dir.append(row1, row2, row3, layers, cleanBtn);
    r.appendChild(dir);

    // ── полоска кадра
    const bar = this.h('div', 'framebar');
    bar.innerHTML = `<div class="fb-head"><span class="fb-title">КАДР ${FRAME_BUDGET_MS.toFixed(1).replace('.', ',')} МС</span><span class="fb-sum"></span></div>
      <div class="fb-track"><div class="fb-segs"></div><div class="fb-limit"></div></div>
      <div class="fb-legend"></div>`;
    this.el.bar = bar;
    r.appendChild(bar);

    // ── ошибки
    const err = this.h('div', 'errors');
    this.el.err = err;
    r.appendChild(err);
    // кнопка возврата интерфейса из чистой картинки (видна только при наведении)
    const back = this.h('button', 'unclean', 'интерфейс');
    back.onclick = () => this.setClean(false);
    r.appendChild(back);
  }

  refresh() {
    const a = this.app;
    const n = a.engine.stage;
    this.el.stageTitle.innerHTML = `<span class="k">ЭТАП ${n}</span> ${a.stageTitle(n)}`;
    this.root.querySelectorAll('.stage').forEach((b, i) => b.classList.toggle('cur', i === n));
    this.el.tempo.textContent = a.engine.tempo === 'explain' ? 'по шагам ●' : 'по шагам';
    this.el.tempo.classList.toggle('on', a.engine.tempo === 'explain');
    this.el.pause.textContent = a.paused ? '▶' : '❚❚';
    this.el.free.classList.toggle('on', a.rig.free);
    const sel = this.el.sceneSel as HTMLSelectElement;
    sel.value = a.director.scene?.id ?? '';
    this.el.err.textContent = a.errors.join('\n');
    this.el.err.style.display = a.errors.length ? 'block' : 'none';
  }

  togglePause() {
    this.app.paused = !this.app.paused;
    this.refresh();
  }
  toggleFree() {
    this.app.director.stop();
    this.app.rig.setFree(!this.app.rig.free);
    this.refresh();
  }

  /** Чистая картинка: прячем весь интерфейс (полоску можно оставить отдельным слоем). */
  setClean(on: boolean, keepBar = false) {
    this.clean = on;
    this.barOnly = keepBar;
    document.body.classList.toggle('clean', on);
    document.body.classList.toggle('keepbar', on && keepBar);
  }

  private key(ev: KeyboardEvent) {
    if ((ev.target as HTMLElement).tagName === 'SELECT') return;
    if (ev.code === 'Space') {
      ev.preventDefault();
      this.togglePause();
    } else if (ev.code === 'ArrowRight') this.app.step();
    else if (ev.code === 'KeyH') this.setClean(!this.clean);
    else if (ev.code === 'KeyF') this.toggleFree();
    else if (ev.code === 'KeyC') {
      const p = this.app.rig.free ? { pos: this.app.view.camera.position.toArray().map((v) => +v.toFixed(2)), fov: this.app.rig.fov } : this.app.rig.current();
      const s = JSON.stringify(p);
      console.log('камера:', s);
      navigator.clipboard?.writeText(s).catch(() => {});
    }
  }

  /** Каждый кадр — обновить полоску (не чаще 10 раз в секунду, чтобы цифры читались). */
  tick() {
    const now = performance.now();
    if (now - this.lastBar < 100) return;
    this.lastBar = now;
    const e = this.app.engine;
    const avg = e.stats.average(15);
    const bar = this.el.bar;
    const segs = bar.querySelector('.fb-segs') as HTMLElement;
    const legend = bar.querySelector('.fb-legend') as HTMLElement;
    const sum = bar.querySelector('.fb-sum') as HTMLElement;
    const over = avg.total > FRAME_BUDGET_MS;
    let html = '';
    let lg = '';
    for (const ph of PHASES) {
      const built = e.built(PHASE_WS[ph]);
      const v = avg.ms[ph];
      const w = (v / FRAME_BUDGET_MS) * 100;
      if (built) html += `<div class="seg" style="width:${w}%;background:${over ? '#ff4458' : PHASE_COL[ph]}"></div>`;
      lg += `<span class="lg ${built ? '' : 'off'}"><i style="background:${built ? PHASE_COL[ph] : 'transparent'}"></i>${PHASE_RU[ph]} ${built ? fmt(v) : '—'}</span>`;
    }
    segs.innerHTML = html;
    legend.innerHTML = lg;
    sum.innerHTML = `такт № ${e.tickNo} · занято <b class="${over ? 'red' : ''}">${fmt(avg.total)} мс</b> · свободно ${fmt(Math.max(0, FRAME_BUDGET_MS - avg.total))} мс · ${Math.round(e.stats.fps())} к/с`;
  }
}
