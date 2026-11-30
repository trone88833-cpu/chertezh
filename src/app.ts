// Сборка движка и редактора: исполнитель и цеха, уровень, окно мира, панели инструментов,
// камера и режиссёр, покадровая запись.
import * as THREE from 'three';
import { MAX_BUILT_STAGE, STAGES, TICK, WORKSHOPS, type WorkshopId } from './config';
import { Engine, type TickSystem, type Tempo } from './core/engine';
import { Physics, initPhysics } from './core/physics';
import { selfTestHash } from './core/hash';
import { View, LAYER, setLayer } from './viz/view';
import { Level, type LevelKind, type Entity } from './world/level';
import { CameraRig, CAM_POINTS } from './director/camera';
import { Director, type SceneDef } from './director/director';
import { SCENES, sceneById } from './director/scenes';
import { clamp01 } from './viz/anim';
import { EditorShell } from './ui/editor';
import { SystemsView } from './ui/systems';
import { ProfilerView } from './ui/profiler';
import { ConsoleView } from './ui/console';
import { InspectorView, OutlinerView } from './ui/outliner';
import { button, h, ms, num } from './ui/dom';
import { debugLines } from './viz/materials';
import { Tables, type PlaceRow } from './core/data';
import { Disk, Loader, Memory, kb } from './core/streaming';
import { CmdCtx, Hasher, ScriptRunner } from './core/script';
import { COMMANDS, bindWorld, type GameWorld } from './core/commands';
import { Car, buildCarMesh, meshBytes, type CarModelId, type CarRow } from './world/car';
import { ScriptPanel } from './ui/scriptpanel';
import { TablesPanel } from './ui/tablespanel';
import { StreamView } from './ui/streamview';
import { groupDigits, jenkins } from './core/hash';
import { AnimSystem } from './core/animsys';
import { bindMission, type MissionWorld } from './core/commands3';
import { MissionActors, buildPistol, makeTenseClip, type Clip } from './world/mission';
import { GlassShards, recordGlassBreak, type GlassRecording } from './world/glassbreak';
import { SHOWROOM } from './world/level';

/** Цех «Кадр» в такте: готовит список того, что видно (настоящая работа, её время идёт в профайлер). */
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

export class App implements GameWorld, MissionWorld {
  readonly shell: EditorShell;
  readonly view: View;
  readonly engine = new Engine();
  readonly physics = new Physics();
  readonly level: Level;
  readonly rig: CameraRig;
  readonly director: Director;
  readonly systems: SystemsView;
  readonly profiler: ProfilerView;
  readonly console: ConsoleView;
  readonly outliner: OutlinerView;
  readonly inspector: InspectorView;
  private renderPrep: RenderPrep;
  private physDebug: THREE.LineSegments;
  private selBox: THREE.BoxHelper;

  paused = false;
  speed = 1;
  /** только движок: стоп-кадр, пока камера летает */
  freeze = false;
  private builds: BuildAnim[] = [];
  private ballHeld = false;
  private last = 0;
  private recording = false;
  private stepOnce = false;
  lastCalls = 0;
  lastTris = 0;
  errors: string[] = [];
  // ── этап 2: данные, диск, память, загрузчик, скрипты
  readonly tables = new Tables();
  readonly disk = new Disk();
  readonly memory = new Memory(this.tables);
  readonly loader = new Loader(this.disk, this.memory, this.tables);
  readonly hasher = new Hasher();
  readonly runner: ScriptRunner;
  cars: Car[] = [];
  // ── этап 3: анимация, действующие лица, записанное разрушение
  readonly anim = new AnimSystem();
  actors: MissionActors | null = null;
  private tenseClip: Clip = makeTenseClip();
  private glassRec: GlassRecording | null = null;
  private shards: GlassShards | null = null;
  readonly glassZ = SHOWROOM.glassZ;
  private scriptPanel: ScriptPanel | null = null;
  private tablesPanel: TablesPanel | null = null;
  private streamView: StreamView | null = null;

  constructor(mount: HTMLElement) {
    this.runner = new ScriptRunner(new CmdCtx(this.engine, this.hasher), COMMANDS);
    bindWorld(this);
    bindMission(this);
    this.shell = new EditorShell(mount);
    this.view = new View(this.shell.canvas, this.shell.viewport);
    this.rig = new CameraRig(this.view.camera, this.shell.canvas);
    this.director = new Director(this);
    this.renderPrep = new RenderPrep(this.view.scene);
    this.level = new Level(this.view.scene);
    this.systems = new SystemsView(this.shell.dock.systems, this.engine, (id) => this.nodeInfo(id));
    this.profiler = new ProfilerView(this.shell.dock.profiler, this.engine);
    this.console = new ConsoleView(this.shell.dock.console, this.engine);
    this.outliner = new OutlinerView(this.shell.left.world);
    this.inspector = new InspectorView(this.shell.right.props);
    this.outliner.onSelect = (e) => this.onSelect(e);
    this.tables.reset();
    this.engine.on((ev) => {
      if (ev.type === 'custom' && ev.name === 'tableHit' && this.tablesPanel) {
        const d = ev.data as { table: 'машины' | 'места'; index: number };
        this.tablesPanel.tab = d.table;
        this.tablesPanel.hit = { table: d.table, index: d.index, at: performance.now() };
      }
    });

    // отладка: тела физики так, как их видит сам цех физики
    this.physDebug = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }));
    this.physDebug.renderOrder = 999;
    this.physDebug.frustumCulled = false;
    setLayer(this.physDebug, LAYER.debug);
    this.view.scene.add(this.physDebug);
    this.selBox = new THREE.BoxHelper(new THREE.Object3D(), '#4c9bff');
    (this.selBox.material as THREE.LineBasicMaterial).depthTest = false;
    this.selBox.renderOrder = 998;
    this.selBox.visible = false;
    setLayer(this.selBox, LAYER.helpers);
    this.view.scene.add(this.selBox);
    void debugLines;

    this.bindToolbar();
    this.bindViewport();
    const bad = selfTestHash();
    if (bad.length) this.errors.push('Формула имён → чисел не сходится: ' + bad.join('; '));
  }

  async init() {
    await Promise.all([document.fonts.ready, initPhysics()]);
    this.fillDisk();
    this.resize();
    new ResizeObserver(() => !this.recording && this.resize()).observe(this.shell.viewport);
    const q = new URLSearchParams(location.search);
    const stage = Math.min(MAX_BUILT_STAGE, Math.max(0, Number(q.get('stage') ?? MAX_BUILT_STAGE) || 0));
    const s = q.get('scene') ? sceneById(q.get('scene')!) : null;
    if (s && s.stage <= MAX_BUILT_STAGE) this.director.play(s);
    else this.load(stage, this.defaultLevel(stage), 'live');
    if (q.get('clean') === '1') this.shell.setClean(true);
    for (const e of this.errors) this.console.add(e, 'err');
    this.refreshToolbar();
  }

  defaultLevel(stage: number): LevelKind {
    return stage >= 2 ? 'quarter' : stage >= 1 ? 'pingpong' : 'empty';
  }

  /** Файлы «на диске»: размеры настоящие — описание модели и её вершины с индексами. */
  private fillDisk() {
    for (const m of ['sedan', 'coupe'] as CarModelId[]) {
      const mesh = buildCarMesh(m, '#888888');
      const sys = JSON.stringify({ модель: m, части: mesh.children.map((c) => c.name || c.type), материалы: 6 }).length + 512;
      this.disk.add({ name: `${m}.mdl`, kind: 'модель', sys, gfx: meshBytes(mesh) });
    }
    this.disk.add({ name: 'pose_tense_driver.clip', kind: 'анимация', sys: this.tenseClip.bytes, gfx: 0 });
    this.disk.add({ name: 'pistol.mdl', kind: 'модель', sys: 380, gfx: meshBytes(buildPistol()) });
    // разрушение витрины записываем один раз заранее — миссия потом только проигрывает запись
    this.glassRec = recordGlassBreak(SHOWROOM.glassW, SHOWROOM.glassH, new THREE.Vector3(0, 0.9, 0), SHOWROOM.glassY0);
    this.disk.add({ name: 'showroom_window.rec', kind: 'запись разрушения', sys: 1024, gfx: this.glassRec.bytes });
  }

  resize() {
    const r = this.shell.viewport.getBoundingClientRect();
    this.view.resize(Math.max(2, Math.floor(r.width)), Math.max(2, Math.floor(r.height)), Math.min(window.devicePixelRatio || 1, 2));
  }

  /** Загрузить этап с нуля: цеха, уровень, физику, время. */
  load(stage: number, kind: LevelKind, seed: string) {
    this.engine.stage = stage;
    this.engine.resetTime();
    this.engine.tempo = 'real';
    this.engine.clearSystems();
    this.freeze = false;
    this.builds = [];
    this.ballHeld = false;
    this.systems.reset();
    this.physics.reset();
    for (const c of this.cars) (c.tag as { element?: Element }).element?.remove();
    this.cars = [];
    this.tables.reset();
    this.loader.reset();
    this.hasher.reset();
    this.runner.reset();
    this.anim.reset();
    this.actors = null;
    this.shards = null;
    this.level.build(kind, this.physics, seed);
    this.engine.add(this.runner);
    this.engine.add(this.loader);
    this.engine.add(this.anim);
    this.engine.add(this.physics);
    this.engine.add(this.renderPrep);
    if (stage >= 2) {
      this.engine.tempo = 'commands';
      this.ensureStagePanels();
      this.scriptPanel!.setStage(stage);
    } else this.clearStagePanels();
    if (stage >= 3 && kind === 'quarter') this.setupMission();
    this.rig.t = 0;
    this.outliner.select(null);
    this.console.clear();
    this.console.add(`Загружен этап ${stage} «${STAGES[stage].title}». Цеха: ${(Object.keys(WORKSHOPS) as WorkshopId[]).filter((w) => this.engine.built(w)).map((w) => WORKSHOPS[w].title).join(', ')}.`, 'ok');
    if (kind === 'empty') this.rig.cut(CAM_POINTS.overview);
    else if (kind === 'quarter') this.rig.cut(CAM_POINTS.street);
    else this.rig.cut(CAM_POINTS.table);
    this.refreshToolbar();
  }

  setStage(n: number) {
    n = Math.max(0, Math.min(MAX_BUILT_STAGE, n));
    this.director.stop();
    this.load(n, this.defaultLevel(n), 'live');
    const url = new URL(location.href);
    url.searchParams.set('stage', String(n));
    url.searchParams.delete('scene');
    history.replaceState(null, '', url);
  }

  private ensureStagePanels() {
    if (!this.scriptPanel) {
      this.scriptPanel = new ScriptPanel(this.shell.left.script, this.runner);
      this.scriptPanel.onRun = () => this.runScript();
      this.scriptPanel.onStop = () => this.runner.stop(this.scriptPanel!.name);
      this.scriptPanel.onReset = () => this.load(this.engine.stage, this.defaultLevel(this.engine.stage), 'live');
      this.tablesPanel = new TablesPanel(this.shell.right.tables, this.tables);
      this.tablesPanel.onChange = (t, row, key) => {
        const r = (this.tables as unknown as Record<string, Record<string, unknown>[]>)[t]?.[row];
        const v = r && !Array.isArray(r) ? r[key] : (this.tables.движок as Record<string, number>)[key];
        this.console.add(`Таблица «${t}»${r && r.имя ? `, строка «${r.имя}»` : ''}: ${key} = ${v} — следующий приказ возьмёт новое значение`, 'warn');
      };
      this.shell.dock.streaming.innerHTML = '';
      this.streamView = new StreamView(this.shell.dock.streaming, this.loader);
    }
  }

  private clearStagePanels() {
    this.scriptPanel = null;
    this.tablesPanel = null;
    this.streamView = null;
    this.shell.left.script.innerHTML = '';
    this.shell.left.script.appendChild(h('div', 'empty', 'Скрипты появятся на этапе 2: тогда сюда собираются кубики-приказы.'));
    this.shell.right.tables.innerHTML = '';
    this.shell.right.tables.appendChild(h('div', 'empty', 'Таблицы данных появятся на этапе 2.'));
    this.shell.dock.streaming.innerHTML = '';
    this.shell.dock.streaming.appendChild(h('div', 'empty', 'Загрузчик, диск и память появятся на этапе 2.'));
  }

  runScript(name?: string, cubes?: { cmd: string; args: Record<string, string> }[]) {
    const sp = this.scriptPanel;
    if (!sp && !cubes) return;
    if (sp && name && cubes) sp.load({ name, stage: this.engine.stage, cubes });
    this.runner.start(name ?? sp!.name, cubes ?? sp!.draft);
    this.paused = false;
    this.refreshToolbar();
  }

  /** Начало «Тарана витрины»: седан у дома (уже в памяти — загружен вместе с кварталом), рядом водитель и напарник. */
  private setupMission() {
    this.loader.preload(this.engine, 'sedan.mdl');
    this.loader.preload(this.engine, 'showroom_window.rec');
    const place = this.tables.места.find((p) => p.имя === 'у дома')!;
    this.spawnCar(this.tables.машины[0], place);
    const ppl = this.tables.люди;
    this.actors = new MissionActors(this.level.root, { водитель: ppl[0].рост, напарник: ppl[1].рост });
    this.anim.actors = this.actors;
    this.level.entities.push(
      { name: 'Водитель', type: 'манекен', obj: this.actors.driver, info: () => [['рост', `${ppl[0].рост} м`], ['поза', this.actors?.tense ? 'напряжённый водитель' : this.actors?.seated ? 'сидит' : 'стоит']] },
      { name: 'Напарник', type: 'манекен', obj: this.actors.partner, info: () => [['рост', `${ppl[1].рост} м`], ['в руке', this.actors?.pistol ? 'пистолет (кость «правая кисть»)' : 'ничего']] },
    );
    this.shards = new GlassShards(this.glassRec!);
    this.shards.group.position.set(SHOWROOM.x, 0, SHOWROOM.glassZ);
    this.level.root.add(this.shards.group);
    this.console.add('Миссия «Таран витрины»: седан у дома, рядом водитель и напарник. Модель седана и запись витрины уже в памяти — они грузятся вместе с кварталом.', 'ok');
  }

  seatPeds(car: Car) {
    if (!this.actors) return;
    this.actors.seat(car);
    this.actors.tense = this.loader.isLoaded('pose_tense_driver.clip') ? this.tenseClip : null;
  }
  givePistol() {
    this.actors?.attachPistol(this.actors.partner);
  }
  playGlass() {
    if (!this.level.glassCollider || !this.shards || !this.glassRec) return false;
    this.physics.world.removeCollider(this.level.glassCollider, true);
    this.level.glassCollider = null;
    if (this.level.glassGroup) this.level.glassGroup.children[0].visible = false;
    this.anim.play('витрина автосалона', this.glassRec, this.shards, this.engine.tickNo);
    return true;
  }
  shake(seconds: number) {
    this.rig.shake(0.9, seconds);
  }
  windowPath() {
    const S = SHOWROOM;
    return [new THREE.Vector3(-2, 0, 1.9), new THREE.Vector3(8.5, 0, 0.6), new THREE.Vector3(S.x, 0, -3.6), new THREE.Vector3(S.x, 0, S.z - 1.5)];
  }

  // ───────── мир для приказов (GameWorld) ─────────
  spawnCar(row: CarRow, place: PlaceRow): Car {
    const old = this.cars.find((c) => c.name === row.имя);
    if (old) {
      old.dispose(this.physics);
      this.cars = this.cars.filter((c) => c !== old);
      this.level.entities = this.level.entities.filter((e) => e.obj !== old.root);
    }
    const car = new Car({ ...row }, buildCarMesh(row.модель, row.цвет), this.physics, new THREE.Vector3(place.x, 0, place.z), THREE.MathUtils.degToRad(place.курс));
    this.level.root.add(car.root);
    this.cars.push(car);
    this.level.entities.push({
      name: row.имя,
      type: 'машина',
      obj: car.root,
      info: () => [
        ['масса (из таблицы)', `${car.row.масса} кг`],
        ['разгон', `${car.row.разгон} м/с²`],
        ['сцепление шин', String(car.row.сцепление)],
        ['скорость', `${Math.round(car.speed * 3.6)} км/ч`],
        ['модель', `${car.row.модель}.mdl`],
        ['число модели', groupDigits(jenkins(car.row.модель))],
      ],
    });
    return car;
  }
  findCar(name: string) {
    return this.cars.find((c) => c.name === name) ?? null;
  }
  pathTo(_car: Car, place: PlaceRow) {
    return [new THREE.Vector3(place.x, 0, place.z)];
  }

  setTempo(t: Tempo) {
    this.engine.tempo = t;
    this.refreshToolbar();
  }

  playScene(id: string) {
    const s = sceneById(id);
    if (!s || s.stage > MAX_BUILT_STAGE) return;
    this.director.play(s);
    this.paused = false;
    const url = new URL(location.href);
    url.searchParams.set('scene', id);
    url.searchParams.delete('stage');
    history.replaceState(null, '', url);
    this.refreshToolbar();
  }

  // ───────── постройка цеха на камеру (в окне «Системы») ─────────
  hideForBuild(ids: WorkshopId[]) {
    for (const id of ids) this.systems.build.set(id, 0);
  }
  buildOnCamera(id: WorkshopId, dur = 2.5) {
    this.builds.push({ id, t0: this.rig.t, dur, fired: false });
  }
  holdBall(on: boolean) {
    const was = this.ballHeld;
    this.ballHeld = on;
    if (was && !on) this.level.pingpong?.serveNow();
  }
  private updateBuilds() {
    for (const b of this.builds) {
      const k = clamp01((this.rig.t - b.t0) / b.dur);
      this.systems.build.set(b.id, k);
      if (k >= 1 && !b.fired) {
        b.fired = true;
        if (b.id !== 'exec') this.engine.emit({ type: 'pulse', from: 'exec', to: b.id, kind: 'command' });
        this.console.add(`Цех «${WORKSHOPS[b.id].title}» подключён к исполнителю.`, 'ok');
      }
    }
  }

  private nodeInfo(id: WorkshopId): string[] {
    const e = this.engine;
    const avg = e.stats.average(15);
    switch (id) {
      case 'exec':
        return [`такт ${e.tickNo}`, `занято ${ms(avg.total)}`];
      case 'render':
        return [`${ms(avg.ms.render)} на кадр`, `${this.lastCalls} команд рисования`];
      case 'physics':
        return [`тел: ${this.physics.bodies.length}`, `${ms(avg.ms.physics)} · ${this.physics.substeps} подшага`];
      case 'script': {
        const a = this.runner.active;
        return a ? [`«${a.script.name}» · кубик ${a.script.pc + 1}`, a.cube.status === 'wait' ? 'ждёт…' : COMMANDS[a.cube.cmd].title] : [`скриптов: ${this.runner.scripts.length}`, ms(avg.ms.scripts)];
      }
      case 'hash': {
        const l = this.hasher.last[0];
        return l ? [`«${l.name}» →`, groupDigits(l.value)] : ['ждёт имена'];
      }
      case 'tables':
        return [`машины: ${this.tables.машины.length} · места: ${this.tables.места.length}`, 'поиск по числу имени'];
      case 'loader': {
        const q = this.loader.queue[0];
        return q ? [`читает ${q.file.name}`, `${Math.round((q.read / (q.file.sys + q.file.gfx)) * 100)} % · очередь ${this.loader.queue.length}`] : ['очередь пуста', `загружено: ${this.loader.loaded.size}`];
      }
      case 'disk':
        return [`файлов: ${this.disk.files.length}`, `${this.tables.движок.скорость_диска_кб} КБ/с`];
      case 'anim': {
        const a = this.anim;
        if (a.rec) return [`запись «${a.rec.name}»`, `кадр ${Math.round(a.rec.frame)} из ${a.rec.data.frames.length}`];
        return [this.actors?.tense ? 'поза: напряжённый водитель' : this.actors?.seated ? 'поза: сидит' : 'позы: стоят', `на костях: ${a.attachments.length} предм.`];
      }
      case 'memory':
        return [`проц. ${this.memory.used('sys')}/${this.memory.cells} ячеек`, `видео ${this.memory.used('gfx')}/${this.memory.cells} · ${kb(this.memory.used('gfx') * this.memory.cellBytes)}`];
      default:
        return ['готов'];
    }
  }

  private onSelect(e: Entity | null) {
    this.inspector.render(e, true);
    this.selBox.visible = !!e;
    if (e) this.selBox.setFromObject(e.obj);
  }

  // ───────── верхняя строка ─────────
  private bindToolbar() {
    const tb = this.shell.tb;
    tb.stages.forEach((b, i) => (b.onclick = () => i <= MAX_BUILT_STAGE && this.setStage(i)));
    tb.play.onclick = () => {
      this.paused = !this.paused;
      this.refreshToolbar();
    };
    tb.step.onclick = () => (this.stepOnce = true);
    tb.speed.onchange = () => (this.speed = Number(tb.speed.value));
    tb.tempo.onchange = () => this.setTempo(tb.tempo.value as Tempo);
    for (const s of SCENES.filter((s) => s.stage <= MAX_BUILT_STAGE)) tb.scene.appendChild(new Option(s.title, s.id));
    tb.take.onclick = () => tb.scene.value && this.playScene(tb.scene.value);
    for (const [k, p] of Object.entries(CAM_POINTS)) tb.cam.appendChild(new Option(p.title, k));
    tb.cam.onchange = () => {
      const p = CAM_POINTS[tb.cam.value];
      if (p) {
        this.director.stop();
        this.rig.goTo(p, 1.4);
      }
      tb.cam.value = '';
    };
    tb.clean.onclick = () => this.shell.setClean(true);
    window.addEventListener('keydown', (ev) => {
      if ((ev.target as HTMLElement).tagName === 'SELECT' || (ev.target as HTMLElement).tagName === 'INPUT') return;
      if (ev.code === 'Space') {
        ev.preventDefault();
        this.paused = !this.paused;
        this.refreshToolbar();
      } else if (ev.code === 'ArrowRight') this.stepOnce = true;
      else if (ev.code === 'KeyH') this.shell.setClean(!this.shell.clean);
      else if (ev.code === 'KeyC') {
        const p = this.rig.current();
        const s = JSON.stringify({ pos: p.pos.map((v) => +v.toFixed(2)), look: p.look.map((v) => +v.toFixed(2)), fov: Math.round(p.fov) });
        console.log('камера:', s);
        navigator.clipboard?.writeText(s).catch(() => {});
      }
    });
    // переключатели окна мира
    const chip = (label: string, on: boolean, title: string, fn: (v: boolean) => void) => {
      const b = button(label, title, 'chip' + (on ? ' on' : ''));
      b.onclick = () => {
        const v = !b.classList.contains('on');
        b.classList.toggle('on', v);
        fn(v);
      };
      this.shell.vpTools.appendChild(b);
    };
    chip('Сетка', true, 'Сетка редактора', (v) => this.view.setLayer('helpers', v));
    chip('Тела физики', false, 'Показать тела так, как их видит цех физики', (v) => this.view.setLayer('debug', v));
    chip('Подписи', true, 'Имена манекенов и предметов', (v) => (this.view.labelsOn = v));
  }

  refreshToolbar() {
    const tb = this.shell.tb;
    const n = this.engine.stage;
    tb.stages.forEach((b, i) => b.classList.toggle('cur', i === n));
    tb.stageTitle.textContent = STAGES[n].title;
    tb.play.textContent = this.paused ? '▶' : '❚❚';
    tb.tempo.value = this.engine.tempo;
    tb.scene.value = this.director.scene?.id ?? '';
  }

  // ───────── окно мира: камера и выбор щелчком ─────────
  private bindViewport() {
    this.rig.setFree(true);
    const cv = this.shell.canvas;
    let down: { x: number; y: number } | null = null;
    cv.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY };
      if (!this.rig.free) {
        this.director.stop();
        this.rig.setFree(true);
      }
    });
    cv.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const r = cv.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.view.camera);
      const hits = ray.intersectObject(this.level.root, true);
      let found: Entity | null = null;
      for (const hit of hits) {
        for (let o: THREE.Object3D | null = hit.object; o && !found; o = o.parent) found = this.level.entities.find((en) => en.obj === o && en.name !== 'Пол') ?? null;
        if (found) break;
      }
      this.outliner.select(found);
    });
  }

  /** Один кадр показа. dt — секунды «общего» времени (уже с паузой и скоростью). */
  frame(dt: number) {
    const e = this.engine;
    this.director.update(dt);
    this.rig.update(dt);
    this.updateBuilds();
    if (this.ballHeld && this.level.pingpong) this.level.pingpong.ballBody.body.sleep();
    const engineDt = this.freeze ? 0 : dt;
    e.advance(engineDt);
    this.physics.sync(e.alpha);
    this.level.pingpong?.animate(e.vt, engineDt, (e.tickNo + e.alpha) * TICK);
    for (const c of this.cars) c.updateWheels();
    if (this.view.layers.debug) {
      const d = this.physics.world.debugRender();
      const g = this.physDebug.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(d.vertices, 3));
      g.setAttribute('color', new THREE.BufferAttribute(d.colors, 4));
    }
    if (this.outliner.selected) {
      this.selBox.setFromObject(this.outliner.selected.obj);
      this.inspector.render(this.outliner.selected);
    }
    this.view.focus.copy(this.rig.look);
    const renderMs = this.view.render();
    e.stats.lastRenderMs = renderMs;
    const info = this.view.renderer.info.render;
    this.lastCalls = info.calls;
    this.lastTris = info.triangles;
    e.stats.markFrame(performance.now());
    this.systems.draw();
    this.profiler.draw();
    this.console.flush();
    this.scriptPanel?.render();
    this.tablesPanel?.render();
    this.streamView?.draw();
    this.outliner.render(this.level.entities);
    this.shell.vpInfo.textContent = `Перспектива · Освещение: солнце и небо\nкадр ${num(renderMs)} мс · ${Math.round(e.stats.fps())} к/с · ${this.lastCalls} команд · ${this.lastTris.toLocaleString('ru-RU')} треуг.`;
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
        // свободная камера плавно двигается и на паузе
        if (dt === 0) this.rig.update(raw);
        this.frame(dt);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ───────── покадровая запись ─────────
  recordBegin(o: { scene: string; fps: number; w: number; h: number; scale: number; transparent?: boolean; ui?: boolean }) {
    const s = sceneById(o.scene);
    if (!s) throw new Error('нет сцены ' + o.scene);
    this.recording = true;
    this.paused = false;
    this.speed = 1;
    this.shell.setClean(!o.ui);
    this.shell.root.classList.add('recording');
    this.view.setTransparent(!!o.transparent);
    this.director.play(s);
    this.rig.setFree(false);
    this.resize();
    this.engine.stats.fpsOverride = o.fps;
    return { frames: Math.ceil(s.duration * o.fps) };
  }
  recordFrame(fps: number) {
    this.frame(1 / fps);
    return this.director.t;
  }

  scenes(): SceneDef[] {
    return SCENES.filter((s) => s.stage <= MAX_BUILT_STAGE);
  }
}
