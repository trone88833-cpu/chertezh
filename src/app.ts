// Сборка всего движка: исполнитель, цеха, мир, камера, режиссёр, интерфейс, запись кадров.
import * as THREE from 'three';
import { MAX_BUILT_STAGE, PAL, STAGES, TICK, type WorkshopId } from './config';
import { Engine, type TickSystem } from './core/engine';
import { Physics, initPhysics } from './core/physics';
import { View, LAYER, setLayer } from './viz/view';
import { makeGrid } from './viz/grid';
import { Board } from './viz/board';
import { World } from './world/world';
import { PingPong } from './world/pingpong';
import { CameraRig, CAM_POINTS } from './director/camera';
import { Director, type SceneDef } from './director/director';
import { SCENES, sceneById } from './director/scenes';
import { faceCamera, loadFonts } from './viz/text';
import { installPanels, panelKey, type PanelCtx } from './viz/panels';
import { clamp01, smooth } from './viz/anim';
import { Ui } from './ui/ui';
import { selfTestHash } from './core/hash';

/** Цех «Кадр» в такте: готовит список того, что видно (настоящая работа, её время идёт в полоску). */
class RenderPrep implements TickSystem {
  readonly ws = 'render' as const;
  readonly phase = 'render' as const;
  visible = 0;
  constructor(private scene: THREE.Scene) {}
  tick() {
    let n = 0;
    this.scene.traverseVisible(() => n++);
    this.visible = n;
  }
}

type BuildAnim = { id: WorkshopId; t0: number; dur: number; fired: boolean };

export class App {
  readonly view: View;
  readonly engine = new Engine();
  readonly physics = new Physics();
  readonly board = new Board();
  readonly world = new World();
  readonly rig: CameraRig;
  readonly director: Director;
  readonly ui: Ui;
  pingpong: PingPong | null = null;
  private renderPrep: RenderPrep;
  worldKind: SceneDef['world'] = 'empty';

  /** общая пауза (и режиссёр, и движок) */
  paused = false;
  /** общая скорость (замедление съёмки) */
  speed = 1;
  /** только движок: стоп-кадр, пока камера летает */
  freeze = false;
  private builds: BuildAnim[] = [];
  private ballHeld = false;
  private last = 0;
  private recording = false;
  private stepOnce = false;
  private panelCtx: PanelCtx;
  errors: string[] = [];

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.view = new View(canvas);
    this.rig = new CameraRig(this.view.camera, canvas);
    this.director = new Director(this);
    this.renderPrep = new RenderPrep(this.view.scene);
    const grid = makeGrid(420, { minor: 1, major: 5, fade: 150, y: 0, strength: 0.9 });
    setLayer(grid, LAYER.grid);
    this.view.scene.add(grid);
    this.view.scene.add(this.board);
    this.view.scene.add(this.world);
    this.board.attachEngine(this.engine);
    this.panelCtx = {
      engine: this.engine,
      board: this.board,
      physics: this.physics,
      pingpong: () => this.pingpong,
      renderInfo: () => ({ calls: this.lastCalls, triangles: this.lastTris, fps: this.engine.stats.fps(), visible: this.renderPrep.visible }),
    };
    installPanels(this.panelCtx);
    this.ui = new Ui(this, uiRoot);
    const bad = selfTestHash();
    if (bad.length) this.errors.push('Формула имён → чисел не сходится: ' + bad.join('; '));
  }

  private lastCalls = 0;
  private lastTris = 0;

  async init() {
    await Promise.all([loadFonts(), initPhysics()]);
    this.resize();
    window.addEventListener('resize', () => !this.recording && this.resize());
    const q = new URLSearchParams(location.search);
    const stage = Math.min(MAX_BUILT_STAGE, Math.max(0, Number(q.get('stage') ?? MAX_BUILT_STAGE) || 0));
    const sceneId = q.get('scene');
    const s = sceneId ? sceneById(sceneId) : null;
    if (s) this.director.play(s);
    else this.load(stage, this.defaultWorld(stage), 'live');
    if (q.get('clean') === '1') this.ui.setClean(true);
    this.ui.refresh();
  }

  defaultWorld(stage: number): SceneDef['world'] {
    return stage >= 1 ? 'pingpong' : 'empty';
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.view.resize(w, h, pr);
  }

  /** Загрузить состояние этапа с нуля: цеха, мир, физику, время. */
  load(stage: number, worldKind: SceneDef['world'], seed: string) {
    this.engine.stage = stage;
    this.engine.resetTime();
    this.engine.tempo = 'real';
    this.engine.clearSystems();
    this.freeze = false;
    this.builds = [];
    this.ballHeld = false;
    this.board.pulses.clear();
    this.board.setStage(stage);
    this.physics.reset();
    this.world.content.clear();
    this.pingpong = null;
    this.worldKind = worldKind;
    if (worldKind === 'pingpong') this.pingpong = new PingPong(this.world, this.physics, new THREE.Vector3(-17, 0, 9), seed);
    // провод цеха физики дотягивается до тела, которое он двигает
    const pp = this.pingpong;
    this.board.setWorldTarget('physics', pp ? () => this.world.toScene(pp.ball.position) : null);
    this.engine.add(this.physics);
    this.engine.add(this.renderPrep);
    this.rig.t = 0;
    this.ui?.refresh();
  }

  setStage(n: number) {
    n = Math.max(0, Math.min(MAX_BUILT_STAGE, n));
    this.director.stop();
    this.load(n, this.defaultWorld(n), 'live');
    const url = new URL(location.href);
    url.searchParams.set('stage', String(n));
    url.searchParams.delete('scene');
    history.replaceState(null, '', url);
  }

  setTempo(t: 'real' | 'explain') {
    this.engine.tempo = t;
    this.ui.refresh();
  }

  playScene(id: string) {
    const s = sceneById(id);
    if (s && s.stage <= MAX_BUILT_STAGE) {
      this.director.play(s);
      this.paused = false;
      const url = new URL(location.href);
      url.searchParams.set('scene', id);
      url.searchParams.delete('stage');
      history.replaceState(null, '', url);
      this.ui.refresh();
    }
  }

  /** Спрятать цеха перед «постройкой на камеру». */
  hideForBuild(ids: WorkshopId[]) {
    for (const id of ids) {
      const w = this.board.ws.get(id)!;
      w.buildK = 0;
      for (const wire of this.board.wires.values()) if (wire.from === id || wire.to === id) wire.drawK = 0;
    }
  }

  /** Цех появляется на глазах: блок вырастает, провода прокладываются, бежит первый импульс. */
  buildOnCamera(id: WorkshopId, dur = 2.5) {
    this.builds.push({ id, t0: this.rig.t, dur, fired: false });
  }

  holdBall(on: boolean) {
    const was = this.ballHeld;
    this.ballHeld = on;
    if (was && !on) this.pingpong?.serveNow();
  }

  private updateBuilds() {
    const t = this.rig.t;
    for (const b of this.builds) {
      const k = clamp01((t - b.t0) / b.dur);
      const w = this.board.ws.get(b.id)!;
      w.buildK = smooth(clamp01(k / 0.7));
      for (const wire of this.board.wires.values()) {
        if (wire.from !== b.id && wire.to !== b.id) continue;
        const other = wire.from === b.id ? wire.to : wire.from;
        const ow = this.board.ws.get(other as WorkshopId);
        const otherReady = !ow || (ow.built && ow.buildK >= 0.999);
        if (otherReady) wire.drawK = Math.max(wire.drawK, smooth(clamp01((k - 0.55) / 0.45)));
      }
      if (k >= 1 && !b.fired) {
        b.fired = true;
        const w2 = this.board.wire('exec', b.id);
        if (w2 && b.id !== 'exec') this.engine.emit({ type: 'pulse', from: 'exec', to: b.id, kind: 'command' });
      }
    }
  }

  /** Один кадр показа. dt — секунды «общего» времени (уже с паузой и скоростью). */
  frame(dt: number) {
    const e = this.engine;
    this.director.update(dt);
    this.rig.update(dt);
    this.updateBuilds();
    // пока цех строится — движок его не зовёт (провод ещё не проложен)
    for (const w of this.board.ws.values()) if (w.buildK < 0.999) w.breath = 0;
    const engineDt = this.freeze ? 0 : dt;
    if (this.ballHeld && this.pingpong) this.pingpong.ballBody.body.sleep();
    e.advance(engineDt);
    this.physics.sync(e.alpha);
    if (this.pingpong) this.pingpong.animate(e.vt, engineDt, (e.tickNo + e.alpha) * TICK);
    this.board.update(e.vt, engineDt, this.view.camera);
    for (const [id, w] of this.board.ws) if (w.screen.visible) w.screen.update(panelKey(id, this.panelCtx));
    faceCamera(this.view.scene, this.view.camera);
    const ms = this.view.render();
    e.stats.lastRenderMs = ms;
    const info = this.view.renderer.info.render;
    this.lastCalls = info.calls;
    this.lastTris = info.triangles;
    e.stats.markFrame(performance.now());
    this.ui.tick();
  }

  start() {
    const loop = (now: number) => {
      if (!this.recording) {
        const raw = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
        this.last = now;
        let dt = this.paused ? 0 : raw * this.speed;
        if (this.stepOnce) {
          dt = 1 / 60;
          this.stepOnce = false;
        }
        this.frame(dt);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Шаг на один кадр (1/60 с), когда стоит пауза. */
  step() {
    this.stepOnce = true;
  }

  // ───────── покадровая запись ─────────
  /** Подготовить запись сцены: время идёт строго по 1/fps на кадр, размер — как просили. */
  recordBegin(o: { scene: string; fps: number; w: number; h: number; scale: number; transparent?: boolean; layers?: Partial<Record<keyof typeof LAYER, boolean>>; ui?: boolean; bar?: boolean }) {
    const s = sceneById(o.scene);
    if (!s) throw new Error('нет сцены ' + o.scene);
    this.recording = true;
    this.paused = false;
    this.speed = 1;
    this.view.resize(o.w, o.h, o.scale);
    (this.view.renderer.domElement as HTMLCanvasElement).style.width = o.w + 'px';
    (this.view.renderer.domElement as HTMLCanvasElement).style.height = o.h + 'px';
    this.view.setTransparent(!!o.transparent);
    if (o.layers) for (const [k, v] of Object.entries(o.layers)) this.view.setLayer(k as keyof typeof LAYER, !!v);
    this.ui.setClean(!o.ui, !!o.bar);
    this.director.play(s);
    this.engine.stats.fpsOverride = o.fps;
    return { frames: Math.ceil(s.duration * o.fps) };
  }
  recordFrame(fps: number) {
    this.frame(1 / fps);
    return this.director.t;
  }

  stageTitle(n = this.engine.stage) {
    return STAGES[n]?.title ?? '';
  }

  /** сцены только построенных этапов */
  scenes() {
    return SCENES.filter((s) => s.stage <= MAX_BUILT_STAGE);
  }
  camPoints() {
    return CAM_POINTS;
  }
}

export { PAL };
