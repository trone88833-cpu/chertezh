// Исполнитель — сердце движка. Тридцать раз в секунду (такт 33,3 мс) по очереди:
//   1) даёт поработать каждому скрипту (пока скрипт сам не скажет «подожди»),
//   2) даёт загрузчику дочитать файлы с диска, 3) двигает физику, 4) анимацию,
//   5) отдаёт заявки звуку, 6) готовит кадр.
// Время каждого цеха мерится по-настоящему (performance.now) — из этого строится полоска 33 мс.
//
// Два времени:
//   • такт движка (tickNo) — настоящее время игры, шаг строго 1/30 с;
//   • время показа (vt) — по нему бегут импульсы и камера.
// В режиме «изнанка» движок умеет остановиться посреди такта и показать по шагам, что он делает
// (как отладчик): цех отдаёт «шаг показа» с длительностью, и такт продолжается, когда шаг показан.
// Всё детерминировано: при одинаковых шагах времени дубль повторяется до кадра.

import { TICK, type WorkshopId, WORKSHOPS } from '../config';
import { FrameStats } from './framestats';

export type Phase = 'scripts' | 'loader' | 'physics' | 'anim' | 'sound' | 'render';
export const PHASES: Phase[] = ['scripts', 'loader', 'physics', 'anim', 'sound', 'render'];
export const PHASE_WS: Record<Phase, WorkshopId> = {
  scripts: 'script',
  loader: 'loader',
  physics: 'physics',
  anim: 'anim',
  sound: 'sound',
  render: 'render',
};

/**
 * Шаг показа: движок задерживается на show секунд времени показа.
 * kind 'cmd' — шаг внутри приказа скрипта (держим в режимах «приказы по шагам» и «такт по шагам»),
 * kind 'phase' — передача хода цеху (держим только в режиме «такт по шагам»).
 */
export type ShowStep = { show: number; kind?: 'cmd' | 'phase' };
/** Режимы времени: в реальном времени; приказы скрипта по шагам; весь такт по шагам. */
export type Tempo = 'real' | 'commands' | 'explain';
export type TickWork = void | Generator<ShowStep, void, void>;

export interface TickSystem {
  ws: WorkshopId;
  phase: Phase;
  tick(e: Engine): TickWork;
}

export type EngineEvent =
  | { type: 'tick'; n: number }
  | { type: 'phase'; phase: Phase; n: number }
  | { type: 'pulse'; from: string; to: string; kind: 'routine' | 'command' | 'reply' | 'error'; dur?: number; label?: string }
  | { type: 'log'; text: string; level?: 'info' | 'ok' | 'warn' | 'err'; ws?: WorkshopId }
  | { type: 'blocked'; ws: WorkshopId; reason: string }
  | { type: 'custom'; name: string; data?: unknown };

type Listener = (ev: EngineEvent) => void;

export class Engine {
  stage = 0;
  tempo: Tempo = 'real';
  timeScale = 1;
  paused = false;

  /** время показа, с */
  vt = 0;
  /** номер такта */
  tickNo = 0;
  /** доля до следующего такта — для плавной отрисовки между тактами */
  alpha = 0;

  readonly stats = new FrameStats();
  private systems: TickSystem[] = [];
  private listeners: Listener[] = [];
  private acc = 0;
  private dwell = 0;
  private tickGen: Generator<ShowStep, void, void> | null = null;
  /** движок сейчас стоит внутри такта на «шаге показа» */
  midTick = false;
  /** в режиме «по шагам»: сколько секунд показа исполнитель держит на каждом цехе такта */
  phaseShow = 0.55;

  built(ws: WorkshopId): boolean {
    return WORKSHOPS[ws].stage <= this.stage;
  }

  add(sys: TickSystem) {
    this.systems.push(sys);
  }
  clearSystems() {
    this.systems = [];
  }

  on(fn: Listener) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }
  emit(ev: EngineEvent) {
    for (const l of this.listeners) l(ev);
  }

  /** Сбросить время (для режиссёрского дубля с нуля). */
  resetTime() {
    this.vt = 0;
    this.tickNo = 0;
    this.acc = 0;
    this.dwell = 0;
    this.alpha = 0;
    this.tickGen = null;
    this.midTick = false;
    this.stats.reset();
  }

  /** Продвинуть время показа на dt секунд (уже с учётом паузы и замедления у вызывающего). */
  advance(dt: number) {
    if (dt <= 0) return;
    this.vt += dt;
    let budget = dt;
    for (let guard = 0; guard < 1000; guard++) {
      if (this.dwell > 0) {
        const use = Math.min(budget, this.dwell);
        this.dwell -= use;
        budget -= use;
        if (this.dwell > 1e-9) break;
        this.dwell = 0;
      }
      if (this.tickGen) {
        this.resumeTick();
        continue;
      }
      this.acc += budget;
      budget = 0;
      if (this.acc >= TICK - 1e-9) {
        this.acc -= TICK;
        this.tickGen = this.runTick();
        continue;
      }
      break;
    }
    this.alpha = Math.min(1, Math.max(0, this.acc / TICK));
  }

  private resumeTick() {
    const g = this.tickGen!;
    const r = g.next();
    if (r.done) {
      this.tickGen = null;
      this.midTick = false;
      return;
    }
    const k = r.value.kind ?? 'cmd';
    const d = this.tempo === 'explain' || (this.tempo === 'commands' && k === 'cmd') ? r.value.show : 0;
    this.dwell = d;
    this.midTick = d > 0;
  }

  private *runTick(): Generator<ShowStep, void, void> {
    this.tickNo++;
    this.stats.beginTick(this.tickNo);
    this.emit({ type: 'tick', n: this.tickNo });
    for (const phase of PHASES) {
      const list = this.systems.filter((s) => s.phase === phase && this.built(s.ws));
      if (list.length) {
        this.emit({ type: 'phase', phase, n: this.tickNo });
        // по шагам: исполнитель «отдаёт ход» цеху — импульс успевает добежать, только потом цех работает
        if (this.tempo === 'explain') yield { show: this.phaseShow, kind: 'phase' };
      }
      for (const sys of list) {
        let t0 = performance.now();
        const work = sys.tick(this);
        if (work && typeof (work as Generator).next === 'function') {
          const gen = work as Generator<ShowStep, void, void>;
          for (;;) {
            const r = gen.next();
            this.stats.add(phase, performance.now() - t0);
            if (r.done) break;
            yield r.value;
            t0 = performance.now();
          }
        } else {
          this.stats.add(phase, performance.now() - t0);
        }
      }
    }
    this.stats.endTick();
  }
}
