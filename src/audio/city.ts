// Город на слух (этап 5) — фон города из звуковых зон (docs/карта/город.md):
//   • звуковые зоны: коробки, шары, линии. У зоны есть объём включения (подошёл ближе — зона включилась)
//     и объём проигрывания (внутри неё в случайных точках звучат короткие звуки). Линия (дорога, труба)
//     звучит из точки на линии, ближайшей к слушателю;
//   • правила: что звучит днём, что ночью, что в дождь, и как часто;
//   • перед каждым звуком фона цех проверяет таблицу мира: есть ли в мире тот, кто так звучит
//     (ищет строку по числу имени). Нет собак — заявка «лай» отсекается на проверке;
//   • мир отвечает на громкий звук: птицы замолкают, сверчки притихают, железный контейнер гудит;
//   • музыка миссии из дорожек: события скрипта включают и выключают дорожки; под разговор музыку
//     приглушают и незаметно подменяют радио.
import * as THREE from 'three';
import { TICK } from '../config';
import type { Engine } from '../core/engine';
import type { Tables } from '../core/data';
import { jenkins, groupDigits } from '../core/hash';
import { Rng } from '../core/rng';
import type { SoundSystem, Voice } from './mixer';
import { PROGRAMS, type SoundVars } from './programs';

export type Shape = { k: 'коробка'; min: THREE.Vector3; max: THREE.Vector3 } | { k: 'шар'; c: THREE.Vector3; r: number } | { k: 'линия'; a: THREE.Vector3; b: THREE.Vector3 };
type When = 'день' | 'ночь' | 'всегда' | 'дождь' | 'день без дождя';
export type ZoneRule = { prog: string; when: When; perMin: number; burst?: number; vars?: SoundVars; y?: [number, number] };
export type Zone = {
  name: string;
  shape: Shape;
  /** насколько дальше границы зона уже включается, м */
  margin: number;
  rules: ZoneRule[];
  loop?: { prog: string; when: When };
  active: boolean;
  loopVoices: Voice[];
  loopSig: string;
  point: THREE.Vector3;
  played: number;
  cut: number;
  last: string;
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function quarterZones(): Zone[] {
  const z = (name: string, shape: Shape, margin: number, rules: ZoneRule[], loop?: Zone['loop']): Zone => ({ name, shape, margin, rules, loop, active: false, loopVoices: [], loopSig: '', point: new THREE.Vector3(), played: 0, cut: 0, last: '' });
  return [
    // парк включается, когда слушатель в нём (07.12: было «за 12 м» — зона загоралась, пока прохожий ещё шёл по тротуару,
    // и «заходишь в зону — она подсвечивается» в кадре не совпадало с заходом)
    z('Парк', { k: 'коробка', min: V(-34, 0, 7.5), max: V(26, 6, 30) }, 0.5, [
      { prog: 'птица зоны', when: 'день без дождя', perMin: 90, y: [2, 5] }, // 07.12: при 16, 40 и 60 в минуту за 7 с в парке — одна-четыре вспышки
      { prog: 'сова', when: 'ночь', perMin: 7, y: [3, 6] },
    ]),
    // дворы и труба (07.12): включение 18 и 12 м вместо 40 и 25 — иначе горели, пока прохожий шёл по другой стороне улицы
    // (и шар дворов закрывал кадр у трубы); у дома на тротуаре дворы включены
    z('Дворы за домами', { k: 'шар', c: V(-12, 1, -34), r: 12 }, 18, [
      { prog: 'лай', when: 'день', perMin: 40, burst: 3, vars: { далеко: true } }, // 07.12: при 10 и 24 в минуту после «добавляем собак» первая серия лая — через 4 с
      { prog: 'лай', when: 'ночь', perMin: 16, burst: 3, vars: { далеко: true } },
    ]),
    z('Дорога', { k: 'линия', a: V(-70, 0.6, 0), b: V(70, 0.6, 0) }, 45, [], { prog: 'гул дороги', when: 'всегда' }),
    z('Водосточная труба', { k: 'линия', a: V(-19.55, 7.3, -8.25), b: V(-19.55, 0.35, -8.25) }, 12, [], { prog: 'вода', when: 'всегда' }),
    z('Дождь над кварталом', { k: 'коробка', min: V(-100, 0, -100), max: V(100, 40, 100) }, 0, [], { prog: 'дождь', when: 'дождь' }),
  ];
}

/** расстояние от точки до зоны (0 — внутри) и ближайшая точка */
export function zoneDistance(s: Shape, p: THREE.Vector3, out: THREE.Vector3): number {
  if (s.k === 'коробка') {
    out.set(Math.min(s.max.x, Math.max(s.min.x, p.x)), Math.min(s.max.y, Math.max(s.min.y, p.y)), Math.min(s.max.z, Math.max(s.min.z, p.z)));
    return out.distanceTo(p);
  }
  if (s.k === 'шар') {
    const d = p.distanceTo(s.c);
    out.copy(p).sub(s.c).setLength(Math.min(d, s.r)).add(s.c);
    return Math.max(0, d - s.r);
  }
  const ab = s.b.clone().sub(s.a);
  const t = Math.min(1, Math.max(0, p.clone().sub(s.a).dot(ab) / ab.lengthSq()));
  out.copy(s.a).addScaledVector(ab, t);
  return out.distanceTo(p);
}

type Pending = { t: number; prog: string; pos: THREE.Vector3; vars: SoundVars; zone: Zone };

/** музыка миссии: какие дорожки звучат на каждое событие скрипта */
export const MUSIC_EVENTS: Record<string, number[]> = {
  начало: [0, 1],
  погоня: [0, 1, 2, 3],
  удар: [0, 1, 2, 3, 4, 5],
  конец: [],
};
export const STEM_NAMES = ['шум', 'пульс 1', 'пульс 2', 'пила 1', 'пила 2', 'пила 3'];

export class City {
  zones: Zone[] = [];
  containers: THREE.Vector3[] = [];
  /** решения цеха — для окна «Звук» */
  log: string[] = [];
  /** вспышки для окна мира: где и когда зона сыграла короткий звук (или заявку отсекли); живут ~1 с */
  pings: { pos: THREE.Vector3; t: number; cat: string; cut: boolean; big?: boolean }[] = [];
  private ping(pos: THREE.Vector3, prog: string, cut: boolean, big = false) {
    this.pings.push({ pos: pos.clone(), t: this.S.time, cat: PROGRAMS[prog]?.cat ?? '', cut, big });
    if (this.pings.length > 60) this.pings.splice(0, this.pings.length - 60);
  }
  private pending: Pending[] = [];
  private birdQuiet = new Map<object, number>();
  /** последний громкий звук: где и до какого времени рядом с ним птицы молчат */
  private scare: { pos: THREE.Vector3; until: number } | null = null;
  private rng: Rng;
  private tmp = new THREE.Vector3();
  // музыка
  stems: Voice[] = [];
  stemDb = [-120, -120, -120, -120, -120, -120];
  stemTarget = [-120, -120, -120, -120, -120, -120];
  radio: Voice | null = null;
  radioDb = -120;
  radioTarget = -120;
  musicEvent = '';
  duck = 0;
  speechUntil = -1;
  swapAt = -1;
  e: Engine | null = null;

  constructor(
    private S: SoundSystem,
    readonly tables: Tables,
    seed: string,
  ) {
    this.rng = new Rng(seed + ':город');
  }

  private note(s: string) {
    this.log.unshift(`${this.S.time.toFixed(1).replace('.', ',')}  ${s}`);
    this.log.length = Math.min(this.log.length, 12);
  }

  /** есть ли в мире тот, кто так звучит: строка таблицы «мир» по числу имени */
  lifeRow(name: string) {
    return this.tables.find(this.tables.мир, jenkins(name));
  }

  private fits(w: When) {
    const P = this.tables.погода;
    if (w === 'всегда') return true;
    if (w === 'дождь') return P.дождь === 'да';
    if (w === 'день без дождя') return P.время === 'день' && P.дождь === 'нет';
    return P.время === w;
  }

  /** может ли эта птица запеть: день, без дождя, птицы есть в мире, не спугнули */
  birdOk(b: object) {
    const P = this.tables.погода;
    if (P.время !== 'день' || P.дождь === 'да') return false;
    if ((this.birdQuiet.get(b) ?? -1) > this.S.time) return false;
    return !!this.lifeRow('птицы');
  }

  private randomIn(s: Shape, y?: [number, number]) {
    const r = this.rng;
    let p: THREE.Vector3;
    if (s.k === 'коробка') p = V(r.range(s.min.x, s.max.x), r.range(s.min.y, s.max.y), r.range(s.min.z, s.max.z));
    else if (s.k === 'шар') {
      const d = new THREE.Vector3(r.range(-1, 1), r.range(0, 1), r.range(-1, 1)).normalize().multiplyScalar(s.r * Math.cbrt(r.next()));
      p = s.c.clone().add(d);
    } else p = s.a.clone().lerp(s.b, r.next());
    if (y) p.y = r.range(y[0], y[1]);
    return p;
  }

  tick(e: Engine) {
    this.e = e;
    const S = this.S;
    const L = S.listener.pos;
    const night = this.tables.погода.время === 'ночь';
    const rain = this.tables.погода.дождь === 'да';
    // сверчки: ночью громче; после хлопка притихают и понемногу возвращаются
    const crickets = !!this.lifeRow('сверчки');
    for (const v of S.voices)
      if (v.key === 'сверчок') {
        let m = !crickets ? -120 : night ? 8 : rain ? -10 : 0;
        if (v.quietUntil !== undefined && v.quietUntil > S.time) m -= 36 * Math.min(1, (v.quietUntil - S.time) / 1);
        v.mod = m;
      }
    // зоны: включение, правила, звуки в случайных точках, линии — из ближайшей точки
    for (const z of this.zones) {
      const d = zoneDistance(z.shape, L, this.tmp);
      const was = z.active;
      z.active = d <= z.margin;
      if (z.shape.k === 'линия') z.point.copy(this.tmp);
      if (z.active !== was) this.note(`зона «${z.name}» ${z.active ? 'включилась' : 'выключилась'}`);
      // постоянный звук зоны (дорога, труба, дождь)
      const want = z.active && z.loop && this.fits(z.loop.when) ? `${z.loop.prog}|${rain}` : '';
      if (want !== z.loopSig) {
        for (const v of z.loopVoices) S.removeVoice(v);
        z.loopVoices = [];
        z.loopSig = want;
        if (want && z.loop) {
          const pos = z.shape.k === 'линия' ? z.point : PROGRAMS[z.loop.prog].flat ? L : z.point;
          z.loopVoices = S.addLoopVoices(z.loop.prog, pos, { дождь: rain }, `зона «${z.name}»`);
        }
      }
      if (!z.active) continue;
      for (const r of z.rules) {
        if (!this.fits(r.when)) continue;
        if (this.rng.next() >= (r.perMin / 60) * TICK) continue;
        const pos = this.randomIn(z.shape, r.y);
        const n = r.burst ? 1 + Math.floor(this.rng.next() * r.burst) : 1;
        for (let i = 0; i < n; i++) this.pending.push({ t: S.time + i * this.rng.range(0.3, 0.55), prog: r.prog, pos, vars: r.vars ?? {}, zone: z });
      }
    }
    // заявки зон: проверка таблицы мира перед каждым звуком
    const due = this.pending.filter((p) => p.t <= S.time);
    this.pending = this.pending.filter((p) => p.t > S.time);
    for (const p of due) {
      if ((p.prog === 'птица зоны' || p.prog === 'сова') && this.scare && this.scare.until > S.time && p.pos.distanceTo(this.scare.pos) < 45) {
        p.zone.last = `«${p.prog}» — молчит: спугнули хлопком`;
        continue;
      }
      const need = PROGRAMS[p.prog].needs;
      if (need) {
        const row = this.lifeRow(need);
        if (!row) {
          p.zone.cut++;
          p.zone.last = `«${p.prog}» отсечена: «${need}» нет в таблице мира`;
          S.reject(p.prog, `зона «${p.zone.name}»`, `«${need}» (число ${groupDigits(jenkins(need))}) нет в таблице мира`);
          this.ping(p.pos, p.prog, true);
          continue;
        }
        e.emit({ type: 'custom', name: 'tableHit', data: { table: 'мир', index: row.index, soft: true } });
      }
      p.zone.played++;
      p.zone.last = `«${p.prog}» — сыграна`;
      S.play(p.prog, p.pos, p.vars, `зона «${p.zone.name}»`, null, p.prog !== 'птица зоны');
      this.ping(p.pos, p.prog, false);
    }
    this.tickMusic();
  }

  /** громкий звук (хлопок, выстрел): мир отвечает */
  loud(pos: THREE.Vector3, where: string) {
    const S = this.S;
    S.play('хлопок', pos, {}, `хлопок ${where}`, 'script');
    this.ping(pos, 'хлопок', false, true);
    let birds = 0,
      crickets = 0;
    for (const b of S.birds)
      if (b.pos.distanceTo(pos) < 45) {
        this.birdQuiet.set(b, S.time + this.rng.range(10, 16));
        birds++;
      }
    for (const v of S.voices) {
      if ((v.key === 'птица' || v.key === 'птица зоны') && v.pos.distanceTo(pos) < 45) S.removeVoice(v);
      if (v.key === 'сверчок' && v.pos.distanceTo(pos) < 30) {
        // 07.12: молчат ~3,8 с и за 1 с возвращаются. Замер звука дубля: при «молчат 4 с, возвращаются за 2 с» притихший сверчок
        // вылетал из колонок (места занимали другие звуки) и возвращался в колонки только почти на полной громкости — через
        // 5,4–6,2 с, в самом конце дубля; на «через несколько секунд возвращаются» его не было слышно
        v.quietUntil = S.time + this.rng.range(4.8, 5.2);
        crickets++;
      }
    }
    let hum = '';
    for (const c of this.containers) {
      const d = c.distanceTo(pos);
      if (d > 30) continue;
      const sila = -20 * Math.log10(Math.max(1, d) / 3);
      S.play('контейнер', c, { сила: sila }, 'контейнер (отзывается на хлопок)', 'physics');
      this.ping(c.clone().setY(c.y + 0.4), 'контейнер', false, true);
      hum = `, контейнер в ${Math.round(d)} м отозвался гулом`;
    }
    this.scare = { pos: pos.clone(), until: S.time + 14 };
    const txt = `хлопок ${where}: замолчали ${plural(birds, 'птица', 'птицы', 'птиц')}, притихли ${plural(crickets, 'сверчок', 'сверчка', 'сверчков')}${hum}`;
    this.note(txt);
    this.e?.emit({ type: 'log', text: 'Звук: ' + txt, level: 'ok', ws: 'sound' });
  }

  // ───────── музыка ─────────
  private ensureStems() {
    if (this.stems.length) return;
    this.stems = this.S.addLoopVoices('музыка', this.S.listener.pos, {}, 'музыка миссии', true);
    for (const v of this.stems) v.mod = -120;
  }

  /** событие музыки из скрипта: какие дорожки звучат */
  trigger(ev: string) {
    this.ensureStems();
    this.musicEvent = ev;
    const on = MUSIC_EVENTS[ev] ?? [];
    this.stemTarget = this.stemTarget.map((_, i) => (on.includes(i) ? 0 : -120));
    if (this.radio && ev !== 'конец') this.radioTarget = -120;
    this.note(`музыка: событие «${ev}» — дорожки ${on.length ? on.map((i) => STEM_NAMES[i]).join(', ') : 'выключены'}`);
  }

  /** звучит ли сам разговор после звонка (можно выключить: приглушение музыки и подмена радио остаются) */
  talkSound = true;
  private talkAt = -1;
  private talkPos: THREE.Vector3 | null = null;
  /** звонок: звенит телефон, потом разговор (звук едет вместе с машиной) */
  call(pos: THREE.Vector3) {
    this.S.play('телефон', pos, {}, 'телефон напарника', 'script', true, true);
    this.talkAt = this.S.time + this.S.bank.dur('phone_ring') + 0.2;
    this.talkPos = pos;
    this.note('звонит телефон');
  }
  talking() {
    return this.talkAt > 0 || this.S.time < this.speechUntil;
  }

  /** разговор: музыку под него приглушаем, а пока тихо — подменяем радио */
  speech(dur: number) {
    this.speechUntil = this.S.time + dur;
    this.duck = this.duck || 0;
    this.swapAt = this.S.time + 1.5;
    this.note(`разговор ${Math.round(dur)} с: музыка тише на 12 дБ`);
  }

  private tickMusic() {
    const S = this.S;
    if (this.talkAt > 0 && S.time >= this.talkAt && this.talkPos) {
      this.talkAt = -1;
      if (this.talkSound) S.play('разговор', this.talkPos, {}, 'разговор: напарник и водитель', 'script', true, true);
      this.speech(S.bank.dur('talk'));
    }
    const talking = S.time < this.speechUntil;
    const duckT = talking ? -12 : 0;
    this.duck += Math.sign(duckT - this.duck) * Math.min(Math.abs(duckT - this.duck), 18 * TICK);
    S.busTarget.музыка = this.duck;
    if (this.swapAt > 0 && S.time >= this.swapAt) {
      this.swapAt = -1;
      if (!this.radio) {
        this.radio = S.addLoopVoices('радио', S.listener.pos, {}, 'радио', true)[0];
        this.radio.mod = -120;
      }
      this.radioDb = -40;
      this.radioTarget = 0;
      this.stemTarget = this.stemTarget.map(() => -120);
      this.musicEvent = 'радио';
      this.note('пока музыка тихая — дорожки уходят, вступает радио');
    }
    const step = (cur: number, tgt: number) => {
      if (cur <= -60 && tgt > cur) cur = -40;
      const k = tgt > cur ? 14 * TICK : 10 * TICK;
      const n = cur + Math.sign(tgt - cur) * Math.min(Math.abs(tgt - cur), k);
      return n <= -60 ? -120 : n;
    };
    this.stemDb = this.stemDb.map((d, i) => step(d, this.stemTarget[i]));
    this.stems.forEach((v, i) => (v.mod = this.stemDb[i]));
    if (this.radio) {
      this.radioDb = step(this.radioDb, this.radioTarget);
      this.radio.mod = this.radioDb;
    }
  }
}

/** 1 птица, 2 птицы, 5 птиц */
export function plural(n: number, one: string, few: string, many: string) {
  const a = n % 10,
    b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
}
