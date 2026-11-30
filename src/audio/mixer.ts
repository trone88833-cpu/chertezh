// Звуковой цех (docs/карта/звук.md):
//   • вокруг слушателя около тысячи «заявок» — звуков, которые сейчас идут (сверчки, птицы, листва,
//     кондиционеры, дальний поток, мотор, шаги, мяч, вывеска);
//   • у каждой заявки считается громкость там, где стоит слушатель: огибающая записи в этот момент
//     (посчитана заранее) + громкость программы − расстояние − стены по пути;
//   • каждые 15 мс времени движка заявки выстраиваются по громкости, и в колонки проходят первые 100;
//   • остальные звучат «молча»: цех помнит, с какого места они бы играли, и если такая заявка
//     станет громче, она вступит ровно с нужного места.
import * as THREE from 'three';
import { LIGHT, TICK } from '../config';
import type { Engine, TickSystem } from '../core/engine';
import type { WorkshopId } from '../config';
import { Rng } from '../core/rng';
import type { Loader } from '../core/streaming';
import type { Car } from '../world/car';
import type { HangingSign } from '../world/sign';
import { type EngineBankId, type SoundBank } from './bank';
import { GrainPicker, recRpm, type GrainMode } from './grains';
import type { AudioOut, Phys } from './out';
import type { City } from './city';
import { BUSES, PROGRAMS, resetPrograms, resolve, type Bus, type ProgramDef, type SoundVars } from './programs';

/** пересчёт очереди — каждые 15 мс времени движка */
export const MIX_STEP = 0.015;
/** столько звуков одновременно идёт в колонки */
/** в лёгком режиме (телефон) — 32 */
export const MAX_LIVE = LIGHT ? 32 : 100;
/** тише этого в колонки не пускаем совсем, дБ */
export const LIVE_FLOOR_DB = -90;

export type Room = 'улица' | 'автосалон';

export type Voice = {
  id: number;
  key: string;
  prog: ProgramDef;
  file: string;
  granular: boolean;
  loop: boolean;
  t0: number;
  dur: number;
  gainDb: number;
  rate: number;
  pos: THREE.Vector3;
  room: Room;
  from: string;
  level: number;
  att: number;
  dist: number;
  live: boolean;
  done: boolean;
  /** добавка к громкости, дБ: правила города, музыка, «притих после хлопка» */
  mod: number;
  quietUntil?: number;
};

export type EngineSound = {
  car: Car;
  bank: EngineBankId;
  mode: GrainMode;
  picker: GrainPicker;
  voice: Voice;
  hist: number[];
  steady: boolean;
  target: number;
  pending: { file: string; bank: EngineBankId; mode: GrainMode; why: string } | null;
  ph: Phys | null;
};

export type SoundRequest = { t: number; from: string; key: string; text: string; level: number; files: string[]; cut?: boolean };

type Box = { min: THREE.Vector3; max: THREE.Vector3 };

/** звуковые сцены — громкость шин на время эпизода */
export const MIX_SCENES: Record<string, Partial<Record<Bus, number>>> = {
  'таран автосалона': { мир: -12, машины: 4, шаги: -8, удары: 3 },
};

const db2lin = (db: number) => Math.pow(10, db / 20);

export class SoundSystem implements TickSystem {
  readonly ws = 'sound' as const;
  readonly phase = 'sound' as const;
  voices: Voice[] = [];
  sorted: Voice[] = [];
  engines: EngineSound[] = [];
  birds: { pos: THREE.Vector3; next: number }[] = [];
  requests: SoundRequest[] = [];
  /** последняя ветка, по которой прошла каждая программа */
  traces = new Map<string, Set<string>>();
  birdCalls = 0;
  liveCount = 0;
  mixFrames = 0;
  time = 0;
  busDb: Record<Bus, number> = { мир: 0, машины: 0, шаги: 0, удары: 0, музыка: 0, голоса: 0 };
  busTarget: Record<Bus, number> = { мир: 0, машины: 0, шаги: 0, удары: 0, музыка: 0, голоса: 0 };
  scene: string | null = null;
  portalOpen = false;
  blockers: Box[] = [];
  showroom: Box | null = null;
  readonly listener = { pos: new THREE.Vector3(0, 1.7, 10), right: new THREE.Vector3(1, 0, 0) };
  out: AudioOut | null = null;
  /** город (этап 5): зоны, правила, музыка */
  city: City | null = null;
  speed = 1;
  /** слушать одну шину (проверка сведения) */
  solo: Bus | null = null;
  kinetic: { sign: HangingSign; armed: boolean; lastDir: number; count: number } | null = null;
  private phys = new Map<number, Phys>();
  private acc = 0;
  private nextId = 1;
  private rng = new Rng('звук');
  private e: Engine | null = null;

  constructor(
    readonly bank: SoundBank,
    private loader: Loader,
  ) {}

  reset(seed: string) {
    for (const ph of this.phys.values()) this.out?.stop(ph);
    for (const es of this.engines) if (es.ph) this.out?.stop(es.ph);
    this.phys.clear();
    this.voices = [];
    this.sorted = [];
    this.engines = [];
    this.birds = [];
    this.requests = [];
    this.traces.clear();
    this.birdCalls = 0;
    this.liveCount = 0;
    this.mixFrames = 0;
    this.time = 0;
    this.acc = 0;
    this.nextId = 1;
    this.scene = null;
    this.portalOpen = false;
    this.kinetic = null;
    this.city = null;
    this.blockers = [];
    this.showroom = null;
    for (const b of BUSES) this.busDb[b] = this.busTarget[b] = 0;
    this.rng = new Rng(seed + ':звук');
    resetPrograms();
  }

  private newVoice(key: string, file: string, o: { granular: boolean; loop: boolean; gainDb: number; rate: number }, pos: THREE.Vector3, room: Room, from: string, t0: number): Voice {
    const prog = PROGRAMS[key];
    const dur = o.granular ? Infinity : this.bank.dur(file) / o.rate;
    const v: Voice = { id: this.nextId++, key, prog, file, granular: o.granular, loop: o.loop, t0, dur, gainDb: o.gainDb, rate: o.rate, pos, room, from, level: -120, att: 0, dist: 0, live: false, done: false, mod: 0 };
    this.voices.push(v);
    return v;
  }

  /** постоянный звук мира (петля) — начинается с случайного места, чтобы сто сверчков не пели хором */
  addLoop(key: string, pos: THREE.Vector3, room: Room = 'улица', from = PROGRAMS[key].name) {
    const trace = new Set<string>();
    for (const r of resolve(PROGRAMS[key].root, {}, this.rng, trace)) {
      const dur = this.bank.dur(r.file) / r.rate;
      this.newVoice(key, r.file, r, pos, room, from, this.time - this.rng.next() * dur);
    }
  }

  /** петли программы с переменными; sync — все с одного места (дорожки музыки) */
  addLoopVoices(key: string, pos: THREE.Vector3, vars: SoundVars, from: string, sync = false): Voice[] {
    const trace = new Set<string>();
    const out: Voice[] = [];
    for (const r of resolve(PROGRAMS[key].root, vars, this.rng, trace)) {
      const dur = this.bank.dur(r.file) / r.rate;
      out.push(this.newVoice(key, r.file, r, pos, 'улица', from, sync ? this.time : this.time - this.rng.next() * dur));
    }
    this.traces.set(key, trace);
    return out;
  }

  /** убрать заявку (звук кончился по правилам) */
  removeVoice(v: Voice) {
    v.done = true;
    this.voices = this.voices.filter((x) => x !== v);
    this.sorted = this.sorted.filter((x) => x !== v);
    const ph = this.phys.get(v.id);
    if (ph) {
      this.out?.stop(ph);
      this.phys.delete(v.id);
    }
  }

  /** заявка отсечена проверкой (например, в мире нет того, кто так звучит) */
  reject(key: string, from: string, why: string) {
    this.requests.unshift({ t: this.time, from, key, text: 'отсечена: ' + why, level: -120, files: [], cut: true });
    this.requests.length = Math.min(this.requests.length, 80);
    this.e?.emit({ type: 'pulse', from: 'tables', to: 'sound', kind: 'error', dur: 0.4 });
  }

  addBird(pos: THREE.Vector3) {
    this.birds.push({ pos, next: this.time + this.rng.range(0, 25) });
  }

  /**
   * Заявка «сыграй меня» от мира: программа проходит свои детали и решает, какие записи играть.
   * ws — откуда пришла заявка (для окна «Системы»).
   */
  play(key: string, pos: THREE.Vector3, vars: SoundVars, from: string, ws: WorkshopId | null, log = true, follow = false): Voice[] {
    const prog = PROGRAMS[key];
    const trace = new Set<string>();
    const res = resolve(prog.root, vars, this.rng, trace);
    this.traces.set(key, trace);
    const vs = res.map((r) => this.newVoice(key, r.file, r, follow ? pos : pos.clone(), 'улица', from, this.time));
    if (ws && this.e) this.e.emit({ type: 'pulse', from: ws, to: 'sound', kind: 'routine', dur: 0.32 });
    if (log) {
      // в списке заявок — громкость в самый громкий момент записи (у разговора начало может быть тишиной)
      const lvl = vs.length ? Math.max(...vs.map((v) => this.levelOf(v, this.time) - this.bank.peakDb(v.file, 0) + this.bank.maxDb(v.file))) : -120;
      const det = key === 'шаги' ? `${vars.поверхность}, ${vars.бежит ? 'бежит (+6 дБ)' : 'идёт'}` : key === 'вывеска' ? `качание ${Number(vars.качание).toFixed(2).replace('.', ',')} рад/с` : key.startsWith('мяч') ? `удар ${Number(vars.скорость ?? 0).toFixed(1).replace('.', ',')} м/с` : '';
      this.requests.unshift({ t: this.time, from, key, text: det, level: lvl, files: res.map((r) => r.file) });
      this.requests.length = Math.min(this.requests.length, 80);
    } else this.birdCalls++;
    return vs;
  }

  // ───────── моторы ─────────
  addCar(car: Car, bank: EngineBankId = 'engine_sedan', mode: GrainMode = 'петли') {
    const data = this.bank.grains.get(bank);
    if (!data) return;
    const voice = this.newVoice('мотор', bank, { granular: true, loop: true, gainDb: 0, rate: 1 }, car.root.position, 'улица', `мотор «${car.name}»`, this.time);
    this.engines.push({ car, bank, mode, picker: new GrainPicker(data, mode, () => this.rng.next()), voice, hist: [], steady: false, target: data.rpmMin, pending: null, ph: null });
  }
  removeCar(car: Car) {
    const es = this.engines.find((x) => x.car === car);
    if (!es) return;
    if (es.ph) this.out?.stop(es.ph);
    es.voice.done = true;
    this.voices = this.voices.filter((v) => v !== es.voice);
    this.engines = this.engines.filter((x) => x !== es);
  }
  engineOf(car: Car) {
    return this.engines.find((x) => x.car === car) ?? null;
  }

  /** человек садится в машину: цех подгружает полную запись мотора, пока идёт посадка */
  enterCar(car: Car) {
    const es = this.engineOf(car);
    if (!es || es.mode === 'полный') return;
    const file = `${es.bank}.grains`;
    if (!this.loader.isLoaded(file) && this.e) this.loader.request(this.e, file);
    es.pending = { file, bank: es.bank, mode: 'полный', why: 'посадка' };
  }

  /** «поставь машине мотор»: другая запись; полная версия */
  setEngineBank(car: Car, bank: EngineBankId) {
    const es = this.engineOf(car);
    if (!es) return;
    const file = `${bank}.grains`;
    if (this.loader.isLoaded(file)) this.switchEngine(es, bank, 'полный');
    else es.pending = { file, bank, mode: 'полный', why: 'приказ скрипта' };
  }

  private switchEngine(es: EngineSound, bank: EngineBankId, mode: GrainMode) {
    const data = this.bank.grains.get(bank)!;
    es.bank = bank;
    es.mode = mode;
    es.picker = new GrainPicker(data, mode, () => this.rng.next());
    es.voice.file = bank;
    if (es.ph && this.out) this.out.useBank(es.ph, data, this.bank.buffers.get(bank)!, mode);
  }

  startScene(name: string) {
    this.scene = name;
    const s = MIX_SCENES[name] ?? {};
    for (const b of BUSES) this.busTarget[b] = s[b] ?? 0;
  }
  setPortal(open: boolean) {
    this.portalOpen = open;
  }

  // ───────── такт цеха ─────────
  tick(e: Engine) {
    this.e = e;
    this.time = e.tickNo * TICK;
    for (const es of this.engines) this.updateEngine(es);
    const k = this.kinetic;
    if (k) {
      const w = k.sign.omega;
      const dir = Math.sign(w);
      if (dir !== k.lastDir) {
        k.armed = true;
        k.lastDir = dir;
      }
      const thr = (PROGRAMS.вывеска.root as { threshold: number }).threshold;
      if (k.armed && Math.abs(w) > thr) {
        k.armed = false;
        k.count++;
        this.play('вывеска', k.sign.hinge, { качание: Math.abs(w) }, 'вывеска (от движения)', 'physics');
      }
    }
    this.city?.tick(e);
    for (const b of this.birds)
      if (this.time >= b.next) {
        if (this.city && !this.city.birdOk(b)) {
          b.next = this.time + this.rng.range(2, 8);
          continue;
        }
        const vs = this.play('птица', b.pos, {}, 'птица', null, false);
        b.next = this.time + (vs[0]?.dur ?? 2) + this.rng.range(8, 34);
      }
    for (const b of BUSES) {
      const d = this.busTarget[b] - this.busDb[b];
      this.busDb[b] += Math.sign(d) * Math.min(Math.abs(d), 30 * TICK);
    }
    this.acc += TICK;
    while (this.acc >= MIX_STEP - 1e-9) {
      this.acc -= MIX_STEP;
      this.mix(this.time - this.acc);
    }
    this.apply();
  }

  private updateEngine(es: EngineSound) {
    const data = this.bank.grains.get(es.bank)!;
    const car = es.car;
    es.target = recRpm(data, car.rpm);
    es.hist.push(es.target);
    if (es.hist.length > 12) es.hist.shift();
    const lo = Math.min(...es.hist),
      hi = Math.max(...es.hist);
    es.steady = es.hist.length >= 12 && (hi - lo) / es.target < 0.025;
    es.picker.mode = es.mode;
    es.picker.advance(TICK, es.target, es.steady);
    // на холостых мотор тихий, под газом — громче
    es.voice.gainDb = -10 + 8 * car.load + 6 * (car.rpm - 0.2);
    if (es.pending && this.loader.isLoaded(es.pending.file)) {
      const p = es.pending;
      es.pending = null;
      const same = p.bank === es.bank;
      this.switchEngine(es, p.bank, p.mode);
      const d = this.bank.grains.get(p.bank)!;
      this.e?.emit({ type: 'pulse', from: 'loader', to: 'sound', kind: 'reply', dur: 0.4 });
      this.e?.emit({
        type: 'log',
        text: same
          ? `Звук: полная запись мотора «${car.name}» в памяти (${p.why}) — ${d.grains.length} зёрен вместо ${d.loops.length} спокойных кусков. Звук не прыгнул: это та же запись`
          : `Звук: «${car.name}» теперь звучит другой, злой записью — ${d.grains.length} зёрен`,
        level: 'ok',
        ws: 'sound',
      });
    }
  }

  /** громкость заявки там, где стоит слушатель, дБ */
  levelOf(v: Voice, t: number): number {
    const env = v.granular ? this.bank.peakDb(v.file, 0) : this.bank.peakDb(v.file, (t - v.t0) * v.rate);
    if (v.prog.flat) {
      v.att = 0;
      v.dist = 0;
      return env + v.prog.gainDb + v.gainDb + v.mod + this.busDb[v.prog.bus];
    }
    const d = v.pos.distanceTo(this.listener.pos);
    // дальше предела слышимости звук ещё круче затухает: он в очереди, но в колонки не пройдёт
    let att = d <= v.prog.ref ? 0 : -20 * Math.log10(d / v.prog.ref) - 0.03 * d;
    if (d > v.prog.max) att -= 30 + (d - v.prog.max) * 0.5;
    att += this.occlusion(v);
    v.att = att;
    v.dist = d;
    return env + v.prog.gainDb + v.gainDb + v.mod + att + this.busDb[v.prog.bus];
  }

  private occlusion(v: Voice): number {
    const L = this.listener.pos;
    if (v.room === 'автосалон') {
      if (this.showroom && inBox(L, this.showroom)) return 0;
      return this.portalOpen ? -3 : -22;
    }
    for (const b of this.blockers) if (segHitsBox(L, v.pos, b)) return -12;
    return 0;
  }

  private mix(t: number) {
    this.mixFrames++;
    let gone = false;
    for (const v of this.voices) {
      if (!v.loop && t - v.t0 >= v.dur) {
        v.done = true;
        gone = true;
      } else v.level = this.levelOf(v, t);
    }
    if (gone) this.voices = this.voices.filter((v) => !v.done);
    this.sorted = this.voices.slice().sort((a, b) => b.level - a.level);
    let n = 0;
    for (const v of this.sorted) {
      v.live = n < MAX_LIVE && v.level > LIVE_FLOOR_DB;
      if (v.live) n++;
    }
    this.liveCount = n;
  }

  /** колонки: начать новые голоса, остановить выбывшие, обновить громкость и лево/право */
  private apply() {
    const o = this.out;
    if (!o) return;
    for (const b of BUSES) o.setBus(b, this.solo && b !== this.solo ? -120 : this.busDb[b]);
    const byId = new Map(this.voices.map((v) => [v.id, v]));
    for (const [id, ph] of this.phys) {
      const v = byId.get(id);
      if (!v || !v.live) {
        o.stop(ph);
        this.phys.delete(id);
      }
    }
    const L = this.listener;
    const dir = new THREE.Vector3();
    const panOf = (v: Voice) => (v.prog.flat || v.dist < 0.5 ? 0 : Math.max(-1, Math.min(1, dir.copy(v.pos).sub(L.pos).normalize().dot(L.right))) * 0.85);
    for (const v of this.sorted) {
      if (!v.live || v.granular) continue;
      const g = db2lin(v.prog.gainDb + v.gainDb + v.mod + v.att);
      const ph = this.phys.get(v.id);
      if (ph) o.update(ph, g, panOf(v), v.rate * this.speed);
      else {
        const buf = this.bank.buffers.get(v.file);
        if (!buf) continue;
        const off = (this.time - v.t0) * v.rate;
        if (!v.loop && off >= buf.duration) continue;
        this.phys.set(v.id, o.startBuffer(buf, v.loop, off, v.rate * this.speed, v.prog.bus, g, panOf(v)));
      }
    }
    for (const es of this.engines) {
      const v = es.voice;
      if (v.live && !es.ph && o.workletReady) {
        es.ph = o.startGranular(v.prog.bus);
        if (es.ph) o.useBank(es.ph, this.bank.grains.get(es.bank)!, this.bank.buffers.get(es.bank)!, es.mode);
      }
      if (!es.ph) continue;
      o.setGranular(es.ph, es.target, es.steady, v.live ? db2lin(v.prog.gainDb + v.gainDb + v.att) : 0, this.speed);
      o.update(es.ph, 1, panOf(v), 1);
    }
  }

  /** сколько заявок каждого вида и сколько из них в колонках */
  byCat() {
    const m = new Map<string, { all: number; live: number; color: string }>();
    for (const v of this.voices) {
      const c = m.get(v.prog.cat) ?? { all: 0, live: 0, color: '' };
      c.all++;
      if (v.live) c.live++;
      m.set(v.prog.cat, c);
    }
    return m;
  }
}

function inBox(p: THREE.Vector3, b: Box) {
  return p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
}

/** отрезок от слушателя до звука проходит сквозь коробку (стену дома)? */
function segHitsBox(a: THREE.Vector3, b: THREE.Vector3, box: Box) {
  let t0 = 0,
    t1 = 1;
  for (const k of ['x', 'y', 'z'] as const) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) {
      if (a[k] < box.min[k] || a[k] > box.max[k]) return false;
      continue;
    }
    let u0 = (box.min[k] - a[k]) / d,
      u1 = (box.max[k] - a[k]) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return true;
}
