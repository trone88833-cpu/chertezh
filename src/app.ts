// Сборка движка и редактора: исполнитель и цеха, уровень, окно мира, панели инструментов,
// камера и режиссёр, покадровая запись.
import * as THREE from 'three';
import { MAX_BUILT_STAGE, STAGES, TICK, WORKSHOPS, type WorkshopId } from './config';
import { CUSTOM_WORKSHOPS, customSystem } from './core/custom';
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
import { SHOWROOM, HOUSE } from './world/level';
import { SoundBank } from './audio/bank';
import { SoundSystem } from './audio/mixer';
import { AudioOut } from './audio/out';
import { placeQuarterSounds } from './audio/placement';
import { bindSound } from './core/commands3';
import { SoundView } from './ui/soundview';
import { SoundPoints } from './viz/soundpoints';
import { Walker, WALK_PATH } from './world/walker';
import { HangingSign } from './world/sign';
import { fileBytes } from './core/streaming';
import { City, quarterZones } from './audio/city';
import { SoundZones } from './viz/soundzones';
import { LIFE_CATALOG } from './core/data';
import { FramePipeline } from './viz/frame/pipeline';
import { FrameView } from './ui/frameview';
import { BodiesSystem } from './core/bodies';
import { PhysDummy } from './world/ragdoll';
import { RetargetDemo } from './world/retarget';
import { bindBodies, bindLimit } from './core/commands3';
import { Crowd } from './world/crowd';
import { LimitView } from './ui/limitview';
import { LIGHT } from './config';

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
  // ── этап 4: звуковой цех
  readonly bank = new SoundBank();
  readonly sound: SoundSystem;
  out: AudioOut | null = null;
  private soundView: SoundView | null = null;
  private soundPts!: SoundPoints;
  private soundZones!: SoundZones;
  /** слой для зрителя (и что угодно ещё) подписывается на каждый кадр */
  readonly frameHooks: ((dt: number) => void)[] = [];
  private fogLight: THREE.Fog | null = null;
  readonly pipeline: FramePipeline;
  private frameView: FrameView | null = null;
  readonly bodies = new BodiesSystem();
  crowd: Crowd | null = null;
  limitView: LimitView | null = null;
  /** телефон: лучей нет */
  readonly phone = matchMedia('(pointer: coarse)').matches;
  private soundChip: HTMLButtonElement | null = null;
  private audioChip: HTMLButtonElement | null = null;
  walker: Walker | null = null;
  /** кто слушает: камера (как было) или прохожий — тогда зоны включаются, когда в них заходит он (07.12, для «заходишь в зону») */
  listenerMode: 'камера' | 'прохожий' = 'камера';
  /** значки источников: все заявки (и серые, что звучат молча) или только те, что в колонках */
  soundDotsAll = true;
  sign: HangingSign | null = null;

  constructor(mount: HTMLElement) {
    this.runner = new ScriptRunner(new CmdCtx(this.engine, this.hasher), COMMANDS);
    this.sound = new SoundSystem(this.bank, this.loader);
    bindWorld(this);
    bindMission(this);
    bindSound(this.sound);
    bindBodies(this.bodies);
    bindLimit({
      add: (n) => {
        if (!this.crowd) return 0;
        this.limitSample();
        return this.crowd.add(n, this.anim.walkers);
      },
      sample: () => {
        const a = this.engine.stats.median(30);
        return { n: this.crowd?.people.length ?? 0, total: a.total };
      },
      overflow: (n) => {
        this.limitSample();
        if (this.limitView) this.limitView.overflowAt = n;
      },
    });
    this.shell = new EditorShell(mount);
    this.view = new View(this.shell.canvas, this.shell.viewport);
    this.rig = new CameraRig(this.view.camera, this.shell.canvas);
    this.director = new Director(this);
    this.renderPrep = new RenderPrep(this.view.scene);
    this.level = new Level(this.view.scene);
    this.soundPts = new SoundPoints(this.view.scene);
    this.soundZones = new SoundZones(this.view.scene);
    this.pipeline = new FramePipeline(this.view.renderer, this.view.skyMaterial, {
      actors: () => {
        const out: THREE.Object3D[] = this.cars.map((c) => c.root);
        if (this.actors) out.push(this.actors.driver, this.actors.partner);
        if (this.walker) out.push(this.walker.man);
        if (this.level.pingpong) out.push(...this.level.pingpong.players);
        return out;
      },
      probeAt: () => this.findCar('седан')?.root.position ?? null,
      pond: () => this.level.pond,
      boxes: () => this.level.rayBoxes,
      tunnel: () => this.level.tunnel,
    });
    this.view.pipeline = this.pipeline;
    this.systems = new SystemsView(this.shell.dock.systems, this.engine, (id) => this.nodeInfo(id));
    this.profiler = new ProfilerView(this.shell.dock.profiler, this.engine);
    this.console = new ConsoleView(this.shell.dock.console, this.engine);
    this.outliner = new OutlinerView(this.shell.left.world);
    this.inspector = new InspectorView(this.shell.right.props);
    this.outliner.onSelect = (e) => this.onSelect(e);
    this.tables.reset();
    this.engine.on((ev) => {
      if (ev.type === 'custom' && ev.name === 'tableHit' && this.tablesPanel) {
        const d = ev.data as { table: 'машины' | 'места' | 'мир'; index: number; soft?: boolean };
        // «мягкая» подсветка (проверки звукового цеха) не переключает вкладку таблиц
        if (d.soft && this.tablesPanel.tab !== d.table) return;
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

  /** firstStage — с какого этапа начать (слой для зрителя начинает с города этапа 5) */
  async init(firstStage?: number) {
    await Promise.all([document.fonts.ready, initPhysics(), this.bank.load()]);
    if (this.bank.error) this.errors.push('Звуки не загрузились: ' + this.bank.error);
    this.fillDisk();
    // что загрузчику выгружать нельзя, когда памяти не хватает: модели машин, что стоят в мире, пистолет в руке,
    // поза водителя, пока он в ней сидит, и запись витрины, пока она играет. Остальное уступает место новому.
    this.loader.inUse = (file) => {
      if (file === 'pistol.mdl') return !!this.actors?.pistol;
      if (file === 'pose_tense_driver.clip') return !!this.actors?.tense;
      if (file === 'showroom_window.rec') return !!this.anim.rec && this.anim.rec.frame < this.anim.rec.data.frames.length - 1;
      if (file.endsWith('.mdl')) return this.cars.some((c) => `${this.tables.машины.find((r) => r.имя === c.name)?.модель}.mdl` === file);
      return true;
    };
    this.resize();
    new ResizeObserver(() => !this.recording && this.resize()).observe(this.shell.viewport);
    const q = new URLSearchParams(location.search);
    const stage = firstStage ?? Math.min(MAX_BUILT_STAGE, Math.max(0, Number(q.get('stage') ?? MAX_BUILT_STAGE) || 0));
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
    // звук (этап 4): размеры — настоящие размеры записей
    const B = this.bank;
    const env = Object.keys(B.env);
    // этап 5: город, музыка, радио, голоса
    this.disk.add({ name: 'city.snd', kind: 'звуки города', sys: 0, gfx: 0, snd: B.sizeOf(env.filter((n) => /^(dog|owl|rain|water|clap|container)/.test(n))) });
    this.disk.add({ name: 'music_mission.snd', kind: 'музыка: 6 дорожек', sys: 0, gfx: 0, snd: B.sizeOf(env.filter((n) => n.startsWith('mus_'))) });
    this.disk.add({ name: 'radio.snd', kind: 'радио', sys: 0, gfx: 0, snd: B.sizeOf(['radio_loop']) });
    this.disk.add({ name: 'voices.snd', kind: 'звонок и разговор', sys: 0, gfx: 0, snd: B.sizeOf(['phone_ring', 'talk']) });
    const amb = env.filter((n) => /^(bird|cricket|leaves|ac_hum|traffic)/.test(n));
    const hits = env.filter((n) => /^(step|glass|metal|ball|creak)/.test(n));
    this.disk.add({ name: 'quarter_ambience.snd', kind: 'звуки квартала', sys: 0, gfx: 0, snd: B.sizeOf(amb) });
    this.disk.add({ name: 'impacts.snd', kind: 'удары и шаги', sys: 0, gfx: 0, snd: B.sizeOf(hits) });
    for (const id of ['engine_sedan', 'engine_angry'] as const) {
      const g = B.grains.get(id);
      if (!g) continue;
      const full = B.sizeOf([id]);
      if (id === 'engine_sedan') {
        const loopSec = g.loops.reduce((s, l) => s + l.dur, 0);
        this.disk.add({ name: `${id}_loops.snd`, kind: 'мотор: спокойные куски', sys: 0, gfx: 0, snd: Math.round((full * loopSec) / (g.source_seconds[1] - g.source_seconds[0])) });
      }
      this.disk.add({ name: `${id}.grains`, kind: 'мотор: все зёрна', sys: 0, gfx: 0, snd: full });
    }
  }

  resize() {
    const r = this.shell.viewport.getBoundingClientRect();
    // лёгкий режим: не больше одной точки картинки на точку экрана
    this.view.resize(Math.max(2, Math.floor(r.width)), Math.max(2, Math.floor(r.height)), Math.min(window.devicePixelRatio || 1, LIGHT ? 1 : 2));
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
    // лёгкий режим: 2 подшага физики; на этапе 7 мышцам манекенов нужно 4
    this.physics.substeps = LIGHT && stage !== 7 ? 2 : 4;
    this.physics.reset();
    for (const c of this.cars) (c.tag as { element?: Element }).element?.remove();
    this.cars = [];
    this.tables.reset();
    this.loader.reset();
    this.hasher.reset();
    this.runner.reset();
    this.anim.reset();
    this.sound.reset(seed);
    this.bodies.reset();
    this.walker = null;
    this.sign = null;
    this.actors = null;
    this.shards = null;
    this.level.build(kind, this.physics, seed);
    this.engine.add(this.runner);
    this.engine.add(this.loader);
    this.engine.add(this.anim);
    this.engine.add(this.physics);
    this.engine.add(this.sound);
    this.engine.add(this.bodies);
    this.engine.add(this.renderPrep);
    // свои цеха из src/custom/ (docs/как-добавить-цех.md)
    for (const w of CUSTOM_WORKSHOPS) this.engine.add(customSystem(w));
    if (stage >= 2) {
      this.engine.tempo = 'commands';
      this.ensureStagePanels();
      this.scriptPanel!.setStage(stage);
      this.tablesPanel!.setStage(stage);
    } else this.clearStagePanels();
    if (stage >= 3 && kind === 'quarter') this.setupMission();
    if (stage >= 4 && kind === 'quarter') this.setupSound(seed);
    // пробные тела этапа 7 — только на этапе 7: на этапе 8 меряем людей толпы
    if (stage === 7 && kind === 'quarter') this.setupBodies();
    this.crowd = null;
    if (stage >= 8 && kind === 'quarter') this.crowd = new Crowd(this.physics, this.level.root, (s) => this.sound.play('шаги', s.pos, { бежит: s.running, поверхность: s.surface }, 'прохожий из толпы', null, false));
    if (stage >= 8) this.ensureLimitPanel();
    else this.clearLimitPanel();
    if (LIGHT) this.pipeline.opts = { ...this.pipeline.opts, pond: false, rays: false, flare: false, ca: false };
    if (stage >= 4) {
      this.engine.tempo = 'real';
      this.ensureSoundPanel();
    } else this.clearSoundPanel();
    this.setSoundLayer(stage >= 4 && stage < 6);
    // в лёгком режиме (телефон) кадр рисуется одним проходом — слои, отражения и лучи только на ПК
    this.pipeline.enabled = stage >= 6 && !LIGHT;
    if (stage >= 6 && !LIGHT) this.ensureFramePanel();
    else this.clearFramePanel();
    this.soundView?.setStage(stage);
    if (stage >= 5 && kind === 'quarter') this.setupCity(seed);
    else this.soundZones.clear();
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
        if (t === 'мир') {
          const P = this.tables.погода;
          this.console.add(key === 'время' || key === 'дождь' ? `Таблица «мир»: время — ${P.время}, дождь — ${P.дождь}. Правила звуковых зон переключились` : `Таблица «мир»: ${key === 'добавить' ? 'добавлены' : 'убраны'} — теперь в мире: ${this.tables.мир.map((r) => r.имя).join(', ')}`, 'warn');
          return;
        }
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

  /** мастерская: положить миссию в панель скрипта, не запуская */
  loadMission(name: string, cubes: { cmd: string; args: Record<string, string> }[]) {
    this.scriptPanel?.load({ name, stage: this.engine.stage, cubes });
  }
  /** мастерская: что сейчас собрано в панели скрипта */
  missionDraft() {
    return { name: this.scriptPanel?.name ?? 'миссия', cubes: this.scriptPanel?.draft ?? [] };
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

  /** Звуки квартала: тысяча заявок, прохожий с шагами, вывеска на ветру, мяч. */
  private setupSound(seed: string) {
    for (const f of ['quarter_ambience.snd', 'impacts.snd', 'engine_sedan_loops.snd']) this.loader.preload(this.engine, f);
    placeQuarterSounds(this.sound, this.level, seed);
    // прохожий: по тротуару пешком, через парк бегом
    this.walker = new Walker(this.level.root, WALK_PATH);
    this.walker.onStep = (s) => this.sound.play('шаги', s.pos, { бежит: s.running, поверхность: s.surface }, 'прохожий: шаг', 'anim');
    this.anim.walkers.push(this.walker);
    const w = this.walker;
    this.level.entities.push({ name: 'Прохожий', type: 'манекен', obj: w.man, info: () => [['идёт', w.running ? 'бегом' : 'пешком'], ['под ногой', w.surface], ['шагов', String(w.steps)]] });
    // вывеска на ветру — звук от движения, без единого кубика
    this.sign = new HangingSign(this.level.root, new THREE.Vector3(HOUSE.x + 4.8, 3.45, HOUSE.z + HOUSE.d / 2), seed);
    const sg = this.sign;
    this.physics.beforeStep.push((dt) => sg.step(dt));
    this.sound.kinetic = { sign: sg, armed: true, lastDir: 0, count: 0 };
    this.level.entities.push({ name: 'Вывеска «КАФЕ»', type: 'качается на ветру', obj: sg.group, info: () => [['качание', `${Math.abs(sg.omega).toFixed(2).replace('.', ',')} рад/с`], ['скрипнула', `${this.sound.kinetic?.count ?? 0} раз`]] });
    // мяч на столе в парке
    const pp = this.level.pingpong;
    if (pp) pp.onSound = (what, pos, sp) => this.sound.play(what === 'ракетка' ? 'мяч о ракетку' : 'мяч о стол', pos, { скорость: sp }, what === 'ракетка' ? 'мяч: ракетка' : what === 'стол' ? 'мяч: стол' : 'мяч: земля', 'physics');
    this.console.add(`Звуковой цех: в квартале ${this.sound.voices.length} постоянных звуков, ${this.sound.birds.length} птиц, прохожий, вывеска на ветру. В колонки — 100 самых громких.`, 'ok');
  }

/** Этап 7: два манекена из кусков (кукла и с мышцами) и две машины для одной записи на разные тела. */
  private setupBodies() {
    const a = new PhysDummy(this.physics, this.level.root, new THREE.Vector3(-46, 0.14, 5.6), Math.PI, 'Кукла');
    a.limpOnPush = true;
    const b = new PhysDummy(this.physics, this.level.root, new THREE.Vector3(-42.5, 0.14, 5.6), Math.PI, 'С мышцами');
    this.bodies.dummies.push(a, b);
    for (const d of [a, b])
      this.level.entities.push({ name: d.man.tag ? (d === a ? 'Кукла' : 'С мышцами') : 'манекен', type: 'тело из 14 кусков', obj: d.man, info: () => [['мышцы', d.mode === 'кукла' ? 'нет' : 'есть'], ['сейчас', d.state], ['шагов', String(d.steps)], ['центр масс', `${d.com.y.toFixed(2).replace('.', ',')} м`]] });
    const r = new RetargetDemo(this.level.root, [new THREE.Vector3(-57, 0, -1.9), new THREE.Vector3(-50, 0, -1.9)], [1.55, 2.02], ['Низкий 1,55', 'Высокий 2,02']);
    this.bodies.retarget = r;
    this.level.entities.push({ name: 'Одна запись — два тела', type: 'подгонка', obj: r.group, info: () => r.report.flatMap((x) => [[x.label, `до руля ${Math.round(x.handL * 100)} / ${Math.round(x.handR * 100)} см${x.head > 0 ? `, голова выше крыши на ${Math.round(x.head * 100)} см` : ''}`] as [string, string]]) });
    this.console.add('Тела: два манекена из 14 кусков (кукла и с мышцами), одна запись «сесть и взять руль» на низком и высоком.', 'ok');
  }

  /** замер для окна «Предел»: такт-середина за секунду при нынешнем числе людей */
  limitSample() {
    if (!this.limitView) return;
    const a = this.engine.stats.median(30);
    this.limitView.samples.push({ n: this.crowd?.people.length ?? 0, ms: { ...a.ms }, total: a.total, fps: this.engine.stats.fps() });
  }
  private ensureLimitPanel() {
    if (!this.limitView) this.limitView = new LimitView(this.shell.dock.limit);
    this.limitView.samples = [];
    this.limitView.overflowAt = 0;
    const gl = this.view.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    this.limitView.device = `${LIGHT ? 'лёгкий режим (телефон)' : 'ПК'} · ${this.view.w}×${this.view.h}${gpu ? ' · ' + gpu.replace(/ANGLE \(|\)|Direct3D11.*$/g, '').slice(0, 60) : ''}`;
  }
  private clearLimitPanel() {
    this.limitView = null;
    this.shell.dock.limit.innerHTML = '';
    this.shell.dock.limit.appendChild(h('div', 'empty', 'Предел — на этапе 8: добавляем людей, пока кадр помещается в 33 мс.'));
  }

  private ensureFramePanel() {
    if (this.frameView) return;
    this.frameView = new FrameView(this.shell.dock.frame, this.pipeline, this.phone);
  }
  private clearFramePanel() {
    this.frameView = null;
    this.shell.dock.frame.innerHTML = '';
    this.shell.dock.frame.appendChild(h('div', 'empty', LIGHT ? 'Лёгкий режим (телефон): кадр рисуется одним проходом. Кадр по слоям, отражения и лучи — на ПК.' : 'Кадр по слоям появится на этапе 6. До этого движок рисует всё сразу одной командой библиотеки.'));
  }
  /** сцена лучей: седан тёмный (строка таблицы), водитель и напарник стоят за камерой — в кадре их нет */
  raysSetup() {
    const row = this.tables.машины[0];
    row.цвет = '#141920';
    this.tables.touch();
    const place = this.tables.места.find((p) => p.имя === 'у дома')!;
    this.spawnCar(row, place);
    if (this.actors) {
      this.actors.driver.position.set(-15.1, 0.14, 9.0);
      this.actors.partner.position.set(-14.0, 0.14, 9.5);
      this.actors.driver.rotation.y = this.actors.partner.rotation.y = Math.PI;
    }
    this.console.add('Таблица «машины»: у седана цвет #141920 — на тёмной краске отражения видно лучше. Водитель и напарник стоят за камерой', 'warn');
  }

  /** для сцен: настройки кадра */
  frameOpts(o: Partial<FramePipeline['opts']>, view?: number) {
    Object.assign(this.pipeline.opts, o);
    if (view !== undefined) this.pipeline.view = view;
    this.frameView?.sync();
  }

  /** Этап 5: звуковые зоны, правила, таблица мира, музыка. */
  private setupCity(seed: string) {
    this.loader.preload(this.engine, 'city.snd');
    const c = new City(this.sound, this.tables, seed);
    c.zones = quarterZones();
    c.containers = this.level.containers;
    this.sound.city = c;
    this.soundZones.build(c.zones);
    this.console.add(`Город на слух: ${c.zones.length} звуковых зон (коробки, шар, линии), правила день/ночь/дождь, таблица «мир» — собак в ней пока нет.`, 'ok');
  }
  /** добавить в таблицу мира (для сцен) */
  addLife(name: string) {
    const c = LIFE_CATALOG.find((x) => x.имя === name);
    if (!c || this.tables.мир.some((r) => r.имя === name)) return;
    this.tables.мир.push({ ...c });
    this.tables.touch();
    if (this.tablesPanel) this.tablesPanel.tab = 'мир';
    this.console.add(`Таблица «мир»: добавлены ${name} — теперь в мире: ${this.tables.мир.map((r) => r.имя).join(', ')}`, 'warn');
  }
  setWeather(время: 'день' | 'ночь', дождь: 'нет' | 'да') {
    this.tables.погода = { время, дождь };
    this.tables.touch();
    this.console.add(`Таблица «мир»: время — ${время}, дождь — ${дождь}. Правила звуковых зон переключились`, 'warn');
  }
  showTable(t: 'машины' | 'места' | 'люди' | 'мир' | 'движок') {
    if (this.tablesPanel) this.tablesPanel.tab = t;
  }

  private ensureSoundPanel() {
    if (this.soundView) return;
    this.soundView = new SoundView(this.shell.dock.sound, this.sound);
    this.soundView.audioBtn.onclick = () => this.toggleAudio();
    this.soundView.onPick = (p) => this.engine.emit({ type: 'custom', name: 'soundPick', data: p });
    this.refreshAudio();
  }
  private clearSoundPanel() {
    this.soundView = null;
    this.shell.dock.sound.innerHTML = '';
    this.shell.dock.sound.appendChild(h('div', 'empty', 'Звуковой цех появится на этапе 4.'));
  }
  selectSoundProgram(k: string) {
    this.soundView?.select(k);
  }
  /** слушатель: камера или прохожий (для сцен и в окне «Звук») */
  setListener(mode: 'камера' | 'прохожий') {
    this.listenerMode = mode;
    if (this.walker?.man.tag) (this.walker.man.tag as any).element.textContent = mode === 'прохожий' ? 'Прохожий · слушатель' : 'Прохожий';
    this.console.add(`Звук: слушатель — ${mode === 'прохожий' ? 'прохожий (зоны включаются, когда он в них заходит)' : 'камера'}`, 'ok');
    this.refreshAudio();
  }
  /** подписи в окне мира: только те, что начинаются с данных слов (null — все). Для сцен, где лишние подписи налезают
   *  друг на друга (07.12: «Водитель» под «Напарником», «Игрок 1» под «Игроком 2») */
  onlyLabels(keep: string[] | null) {
    this.labelKeep = keep;
    this.applyLabelKeep();
  }
  labelKeep: string[] | null = null;
  private applyLabelKeep() {
    const keep = this.labelKeep;
    this.view.scene.traverse((o) => {
      const el = (o as unknown as { element?: HTMLElement }).element;
      if (!(o as unknown as { isCSS2DObject?: boolean }).isCSS2DObject || !el) return;
      o.visible = !keep || keep.some((k) => (el.textContent || '').startsWith(k));
    });
  }
  /** отсечённые таблицей мира заявки — красным крестом в окне мира (вкл/выкл) */
  setSoundCuts(on: boolean) {
    this.soundZones.showCut = on;
  }
  /** значки источников звука: все или только те, что сейчас в колонках */
  setSoundDots(all: boolean) {
    this.soundDotsAll = all;
  }
  /** точка мира → точка окна (для показной мышки в съёмке: мышка показывает на зону в окне мира) */
  worldToScreen(p: [number, number, number]): [number, number] {
    const v = new THREE.Vector3(...p).project(this.view.camera);
    const r = this.view.renderer.domElement.getBoundingClientRect();
    return [r.x + ((v.x + 1) / 2) * r.width, r.y + ((1 - v.y) / 2) * r.height];
  }
  /** камера идёт за прохожим (для сцен): off — сдвиг камеры от точки взгляда, lag — запаздывание, с;
   *  at — точка взгляда относительно ступней прохожего (по умолчанию грудь: 0; 1,2; 0) */
  followWalker(off: [number, number, number], fov = 46, lag = 0.3, at: [number, number, number] = [0, 1.2, 0]) {
    const w = this.walker;
    if (!w) return;
    this.rig.followTarget(() => w.man.position.clone().add(new THREE.Vector3(...at)), new THREE.Vector3(...off), fov, lag);
  }
  /** маршрут прохожего для сцены: точки [x, z], идёт с начала; loop: false — дошёл до конца и стоит */
  walkRoute(path: [number, number][], loop = false) {
    this.walker?.setRoute(path.map((p) => ({ p, run: false })), loop);
  }
  setSoundLayer(on: boolean) {
    this.view.setLayer('sound', on);
    this.soundChip?.classList.toggle('on', on);
  }
  /** колонки: первое нажатие включает звук браузера, дальше — выкл/вкл */
  toggleAudio() {
    if (!this.out) {
      try {
        this.out = new AudioOut();
        this.sound.out = this.out;
        this.out.init().then(
          () => this.refreshAudio(),
          (e) => this.console.add('Звук: не запустился поток мотора — ' + e, 'err'),
        );
      } catch (e) {
        this.console.add('Звук: браузер не дал включить колонки — ' + e, 'err');
      }
    } else this.out.setMuted(!this.out.muted);
    this.refreshAudio();
  }
  private refreshAudio() {
    const on = !!this.out && !this.out.muted;
    if (this.soundView) {
      this.soundView.audioBtn.textContent = on ? 'Выключить звук' : 'Включить звук';
      this.soundView.audioState = !this.out ? 'колонки выключены — нажми «Включить звук»' : on ? `колонки включены · слушатель — ${this.listenerMode}` : 'колонки выключены';
    }
    if (this.audioChip) {
      this.audioChip.textContent = on ? 'Колонки: вкл' : 'Колонки: выкл';
      this.audioChip.classList.toggle('on', on);
    }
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
    if (this.engine.built('sound')) this.sound.play('витрина', new THREE.Vector3(SHOWROOM.x, 1.8, SHOWROOM.glassZ), {}, 'запись разрушения витрины', 'anim');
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
      this.sound.removeCar(old);
      old.dispose(this.physics);
      this.cars = this.cars.filter((c) => c !== old);
      this.level.entities = this.level.entities.filter((e) => e.obj !== old.root);
    }
    const car = new Car({ ...row }, buildCarMesh(row.модель, row.цвет), this.physics, new THREE.Vector3(place.x, 0, place.z), THREE.MathUtils.degToRad(place.курс));
    this.level.root.add(car.root);
    this.cars.push(car);
    if (this.engine.built('sound')) this.sound.addCar(car);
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
        return this.pipeline.enabled ? [`кадр по слоям: ${this.pipeline.stats.length} шагов`, `${num(this.pipeline.total)} мс · ${this.lastCalls} команд`] : [`${ms(avg.ms.render)} на кадр`, `${this.lastCalls} команд рисования`];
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
        return q ? [`читает ${q.file.name}`, `${Math.round((q.read / fileBytes(q.file)) * 100)} % · очередь ${this.loader.queue.length}`] : ['очередь пуста', `загружено: ${this.loader.loaded.size}`];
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
      case 'bodies':
        return [`манекенов из кусков: ${this.bodies.dummies.length}`, this.bodies.retarget ? `подгонка ${this.bodies.retarget.retarget ? 'вкл' : 'выкл'}` : 'нет записи'];
      case 'sound':
        return [`заявок ${this.sound.voices.length} · в колонках ${this.sound.liveCount}`, `${ms(avg.ms.sound)} · очередь каждые 15 мс`];
      default: {
        const cw = CUSTOM_WORKSHOPS.find((w) => w.id === id);
        return cw?.info?.() ?? [cw?.sub ?? 'готов'];
      }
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
    tb.speed.onchange = () => {
      this.speed = Number(tb.speed.value);
      this.sound.speed = this.speed;
    };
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
      // горячие клавиши не мешают печатать: в полях ввода и в миссии текстом их нет
      const tag = (ev.target as HTMLElement).tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA' || (ev.target as HTMLElement).isContentEditable) return;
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
    chip('Звуки', false, 'Значки источников звука: цветные — в колонках, серые — молча', (v) => this.view.setLayer('sound', v));
    this.soundChip = this.shell.vpTools.lastElementChild as HTMLButtonElement;
    const ac = button('Колонки: выкл', 'Включить звук (браузер играет звук только после нажатия)', 'chip');
    ac.onclick = () => this.toggleAudio();
    this.shell.vpTools.appendChild(ac);
    this.audioChip = ac;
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
    // слушатель — камера или прохожий (голова манекена)
    if (this.listenerMode === 'прохожий' && this.walker) {
      const m = this.walker.man;
      this.sound.listener.pos.set(m.position.x, 1.65, m.position.z);
      this.sound.listener.right.set(Math.cos(m.rotation.y), 0, -Math.sin(m.rotation.y));
    } else {
      this.sound.listener.pos.copy(this.view.camera.position);
      this.sound.listener.right.set(1, 0, 0).applyQuaternion(this.view.camera.quaternion);
    }
    e.advance(engineDt);
    this.level.farHouses?.update(this.view.camera.position, dt, this.pipeline.enabled, this.pipeline.opts.slowLod);
    const P = this.tables.погода;
    this.view.setWeather(e.stage >= 5 && P.время === 'ночь', e.stage >= 5 && P.дождь === 'да');
    // лёгкий режим: кадр одним проходом, туман — обычный туман библиотеки (переключается так же, как в кадре по слоям)
    if (!this.pipeline.enabled && e.stage >= 6 && P.время === 'день' && P.дождь === 'нет') {
      if (!this.fogLight) this.fogLight = new THREE.Fog('#c3ccd6', 25, 170);
      this.view.scene.fog = this.pipeline.opts.fog ? this.fogLight : null;
    }
    this.view.updateRain(e.vt);
    this.out?.setRunning(engineDt > 0 && !e.midTick && e.stage >= 4 && !this.recording);
    this.physics.sync(e.alpha);
    this.level.pingpong?.animate(e.vt, engineDt, (e.tickNo + e.alpha) * TICK);
    for (const c of this.cars) c.updateWheels();
    for (const d of this.bodies.dummies) d.updateVisual(this.view.layers.helpers);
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
    this.soundView?.draw();
    this.frameView?.draw();
    this.limitView?.draw();
    this.outliner.render(this.level.entities);
    if (this.labelKeep) this.applyLabelKeep(); // подписи, появившиеся после выбора (новые предметы), — тоже по выбору
    if (this.view.layers.sound) {
      this.soundPts.update(e.stage >= 4 ? this.sound : null, this.soundDotsAll);
      this.soundZones.update(e.stage >= 5 ? this.sound : null, this.view.camera.position, this.view.w, this.view.h);
    }
    for (const f of this.frameHooks) f(dt);
    this.shell.vpInfo.textContent = `Перспектива · Освещение: солнце и небо\nкадр ${num(renderMs)} мс · ${Math.round(e.stats.fps())} к/с · ${this.lastCalls} команд · ${this.lastTris.toLocaleString('ru-RU')} треуг.`;
  }

  start() {
    const loop = (now: number) => {
      if (!this.recording) {
        const raw = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
        this.last = now;
        let dt = this.paused ? 0 : raw * this.speed;
        if (this.stepOnce) {
          // ровно один такт движка (1/30 с): при 1/60 кнопка «шаг» сдвигала такт только через раз
          dt = TICK;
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

  /**
   * Звук сцены в файл: сцена идёт такт за тактом, а звуковой цех играет в «офлайновый» звук браузера —
   * быстрее реального времени и без пропусков. Возвращает стерео 16 бит в base64 (для tools/record-audio.mjs).
   */
  async renderAudio(sceneId: string, seconds: number, sr = 48000, solo: string | null = null) {
    const s = sceneById(sceneId);
    if (!s) throw new Error('нет сцены ' + sceneId);
    this.recording = true;
    this.paused = false;
    this.speed = 1;
    this.sound.speed = 1;
    this.director.play(s);
    this.rig.setFree(false);
    this.sound.solo = solo as typeof this.sound.solo;
    const fps = 30;
    const len = Math.ceil(sr * Math.min(seconds, s.duration));
    const oc = new OfflineAudioContext(2, len, sr);
    const out = new AudioOut(oc);
    await out.init();
    const prev = this.out;
    this.out = out;
    this.sound.out = out;
    const n = Math.floor((len / sr) * fps);
    for (let i = 1; i < n; i++)
      void oc.suspend(i / fps).then(() => {
        this.frame(1 / fps);
        void oc.resume();
      });
    const buf = await oc.startRendering();
    this.out = prev;
    this.sound.out = prev;
    this.recording = false;
    this.sound.solo = null;
    const L = buf.getChannelData(0),
      R = buf.getChannelData(1);
    const pcm = new Int16Array(L.length * 2);
    let peak = 0,
      sum = 0;
    for (let i = 0; i < L.length; i++) {
      pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767;
      pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      sum += L[i] * L[i] + R[i] * R[i];
    }
    const bytes = new Uint8Array(pcm.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { b64: btoa(bin), sr, peakDb: 20 * Math.log10(peak + 1e-9), rmsDb: 10 * Math.log10(sum / (L.length * 2) + 1e-12) };
  }

  // ───────── звук съёмки для ролика (tools/shoot-audio.mjs) ─────────
  // Съёмка идёт кадр за кадром (frame(dt) снаружи, с нажатиями мышки), а звук пишется в «офлайновый» звук браузера
  // с остановкой на каждом кадре: между кадрами звук стоит, кадр выполнился — звук доигрывает 1/fps и снова ждёт.
  // Так звук совпадает с картинкой дубля кадр в кадр.
  private oa: { oc: OfflineAudioContext; prev: AudioOut | null; k: number; started: boolean; ending: boolean; done: Promise<AudioBuffer> | null; wait: (() => void) | null } | null = null;
  async audioOfflineBegin(seconds: number, fps = 30, sr = 48000) {
    const oc = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
    const out = new AudioOut(oc);
    await out.init();
    const prev = this.out;
    this.out = out;
    this.sound.out = out;
    this.sound.speed = 1;
    const st = { oc, prev, k: 0, started: false, ending: false, done: null as Promise<AudioBuffer> | null, wait: null as (() => void) | null };
    const n = Math.floor(seconds * fps);
    for (let i = 1; i < n; i++)
      void oc.suspend(i / fps).then(() => {
        st.k = i;
        if (st.ending) return void oc.resume();
        const w = st.wait;
        st.wait = null;
        w?.();
      });
    this.oa = st;
    return n;
  }
  /** кадр уже выполнен — звук доигрывает до следующего кадра и останавливается */
  audioOfflineStep() {
    const st = this.oa!;
    const p = new Promise<void>((res) => (st.wait = res));
    if (!st.started) {
      st.started = true;
      st.done = st.oc.startRendering();
    } else void st.oc.resume();
    return p;
  }
  async audioOfflineEnd() {
    const st = this.oa!;
    st.ending = true;
    if (!st.started) st.done = st.oc.startRendering();
    else void st.oc.resume();
    const buf = await st.done!;
    this.out = st.prev;
    this.sound.out = st.prev;
    this.oa = null;
    const L = buf.getChannelData(0),
      R = buf.getChannelData(1);
    const pcm = new Int16Array(L.length * 2);
    let peak = 0;
    for (let i = 0; i < L.length; i++) {
      pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767;
      pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    }
    const bytes = new Uint8Array(pcm.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { b64: btoa(bin), sr: buf.sampleRate, peakDb: 20 * Math.log10(peak + 1e-9) };
  }

  scenes(): SceneDef[] {
    return SCENES.filter((s) => s.stage <= MAX_BUILT_STAGE);
  }
}
