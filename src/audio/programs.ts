// Звук как маленькая программа из деталей (docs/карта/звук.md; в больших играх — 31 вид деталей,
// у нас 8). Звукорежиссёр собирает звук сам: «выбери случайный из трёх», «если бежишь — громче»,
// «повторяй», «звук от движения», «мотор из зёрен». Цех проходит программу и получает, какие записи
// играть, с какой громкостью и высотой.
import type { Rng } from '../core/rng';

export type SoundVars = Record<string, number | string | boolean>;

/** Восемь видов деталей. */
export type SNode =
  | { t: 'запись'; file: string; id?: string }
  | { t: 'случайный'; items: SNode[]; id?: string }
  | { t: 'разом'; items: SNode[]; id?: string }
  | { t: 'повтор'; item: SNode; id?: string }
  | { t: 'если'; v: string; eq?: string | boolean; label: string; then: SNode; else?: SNode; id?: string }
  | { t: 'посчитай'; what: 'громкость' | 'высота'; label: string; item: SNode; db?: (vars: SoundVars, rng: Rng) => number; rate?: (vars: SoundVars, rng: Rng) => number; id?: string }
  | { t: 'от движения'; v: string; threshold: number; label: string; item: SNode; id?: string }
  | { t: 'зёрна'; label: string; id?: string };

export const NODE_KINDS: SNode['t'][] = ['запись', 'случайный', 'разом', 'повтор', 'если', 'посчитай', 'от движения', 'зёрна'];

export type Bus = 'мир' | 'машины' | 'шаги' | 'удары' | 'музыка' | 'голоса';
export const BUSES: Bus[] = ['мир', 'машины', 'шаги', 'удары', 'музыка', 'голоса'];
export type Cat = 'птицы' | 'сверчки' | 'листва' | 'кондиционеры' | 'поток' | 'моторы' | 'шаги' | 'мяч' | 'вывеска' | 'стекло' | 'собаки' | 'совы' | 'вода' | 'дождь' | 'контейнер' | 'хлопок' | 'музыка' | 'радио' | 'голоса';

export const CAT_COLORS: Record<Cat, string> = {
  птицы: '#7cc67a',
  сверчки: '#b8c25e',
  листва: '#4fae8f',
  кондиционеры: '#8fa3c7',
  поток: '#a3968a',
  моторы: '#e0a64a',
  шаги: '#4fb3d9',
  мяч: '#e6e1d3',
  вывеска: '#b98ce0',
  стекло: '#d9739a',
  собаки: '#c98a5a',
  совы: '#7f86c9',
  вода: '#5aa6c9',
  дождь: '#93a7bd',
  контейнер: '#5f9e6e',
  хлопок: '#ffffff',
  музыка: '#e36bd0',
  радио: '#f07fae',
  голоса: '#ffd27a',
};

export type ProgramDef = {
  name: string;
  cat: Cat;
  bus: Bus;
  /** громкость программы, дБ (записи нормированы по пику) */
  gainDb: number;
  /** до этого расстояния громкость не падает, м */
  ref: number;
  /** дальше не слышно совсем, м */
  max: number;
  root: SNode;
  /** без места в мире: музыка, радио, дождь вокруг слушателя */
  flat?: boolean;
  /** кто должен жить в мире (таблица «мир»), чтобы звук прозвучал */
  needs?: string;
};

const rec = (file: string): SNode => ({ t: 'запись', file });
const rnd = (...files: string[]): SNode => ({ t: 'случайный', items: files.map(rec) });

const surface: SNode = {
  t: 'если',
  v: 'поверхность',
  eq: 'трава',
  label: 'если под ногой трава',
  then: rnd('step_grass_0', 'step_grass_1', 'step_grass_2'),
  else: rnd('step_concrete_0', 'step_concrete_1', 'step_concrete_2'),
};

/** 07.12: сверчки громче на 22 дБ. При −36 дБ они звучали на 14 дБ тише остального фона (дальний поток, кондиционеры,
 *  листва) — их не было слышно вовсе, а значит, не слышно и как они притихают после хлопка и возвращаются. Значки сверчков
 *  (viz/soundpoints.ts) считаются по прежней громкости — размеры днём и ночью те же. */
export const CRICKET_LIFT_DB = 22;

export const PROGRAMS: Record<string, ProgramDef> = {
  шаги: {
    name: 'шаги прохожего',
    cat: 'шаги',
    bus: 'шаги',
    gainDb: -9,
    ref: 1,
    max: 35,
    root: {
      t: 'если',
      v: 'бежит',
      eq: true,
      label: 'если бежит',
      then: { t: 'посчитай', what: 'громкость', label: 'громче на 6 дБ', db: () => 6, item: surface },
      else: surface,
    },
  },
  птица: {
    name: 'птица',
    cat: 'птицы',
    bus: 'мир',
    gainDb: -16,
    ref: 2,
    max: 70,
    root: { t: 'посчитай', what: 'высота', label: 'высота ± 6 %', rate: (_v, r) => r.range(0.94, 1.06), item: rnd('bird_0', 'bird_1', 'bird_2', 'bird_3') },
  },
  сверчок: {
    name: 'сверчок',
    cat: 'сверчки',
    bus: 'мир',
    gainDb: -36 + CRICKET_LIFT_DB,
    ref: 0.6,
    max: 22,
    root: { t: 'посчитай', what: 'высота', label: 'высота ± 8 %', rate: (_v, r) => r.range(0.92, 1.08), item: { t: 'повтор', item: rec('cricket_loop') } },
  },
  листва: { name: 'листва', cat: 'листва', bus: 'мир', gainDb: -28, ref: 2, max: 30, root: { t: 'повтор', item: rec('leaves_loop') } },
  кондиционер: { name: 'кондиционер', cat: 'кондиционеры', bus: 'мир', gainDb: -30, ref: 1, max: 45, root: { t: 'повтор', item: rec('ac_hum_loop') } },
  поток: { name: 'дальний поток', cat: 'поток', bus: 'мир', gainDb: -17, ref: 12, max: 260, root: { t: 'повтор', item: rec('traffic_far_loop') } },
  'мяч о стол': {
    name: 'мяч о стол',
    cat: 'мяч',
    bus: 'удары',
    gainDb: -12,
    ref: 1,
    max: 40,
    root: { t: 'посчитай', what: 'громкость', label: 'громкость от скорости удара', db: (v) => 20 * Math.log10(Math.max(0.2, Number(v.скорость ?? 5) / 6)), item: rnd('ball_table_0', 'ball_table_1', 'ball_table_2') },
  },
  'мяч о ракетку': {
    name: 'мяч о ракетку',
    cat: 'мяч',
    bus: 'удары',
    gainDb: -13,
    ref: 1,
    max: 40,
    root: rnd('ball_paddle_0', 'ball_paddle_1', 'ball_paddle_2'),
  },
  вывеска: {
    name: 'вывеска на ветру',
    cat: 'вывеска',
    bus: 'мир',
    gainDb: -6,
    ref: 1,
    max: 45,
    root: {
      t: 'от движения',
      v: 'качание',
      threshold: 0.45,
      label: 'качнулась быстрее 0,45 рад/с',
      item: {
        t: 'посчитай',
        what: 'громкость',
        label: 'громкость и высота от скорости качания',
        db: (v) => 20 * Math.log10(Math.min(1.6, Math.max(0.2, Number(v.качание) / 1.1))),
        rate: (v) => 0.9 + 0.12 * Math.min(1.5, Number(v.качание)),
        item: rnd('creak_0', 'creak_1', 'creak_2'),
      },
    },
  },
  витрина: {
    name: 'витрина бьётся',
    cat: 'стекло',
    bus: 'удары',
    gainDb: -2,
    ref: 3,
    max: 220,
    root: { t: 'разом', items: [rec('glass_0'), rec('glass_3'), rec('metal_heavy_0')] },
  },
  мотор: { name: 'мотор', cat: 'моторы', bus: 'машины', gainDb: 0, ref: 3, max: 160, root: { t: 'зёрна', label: 'мотор из зёрен' } },
  // ── этап 5: зоны города, мир отвечает на звук, музыка из дорожек
  лай: {
    name: 'лай',
    cat: 'собаки',
    bus: 'мир',
    // 07.12: было −6 — лай во дворах (17–29 м) приходил на 8 дБ тише фона у дома (кондиционеры, дорога): «собак не слышно»
    gainDb: 8,
    ref: 3,
    max: 120,
    needs: 'собаки',
    root: { t: 'если', v: 'далеко', eq: true, label: 'если собака далеко во дворах', then: rnd('dog_far_0', 'dog_far_1', 'dog_far_2', 'dog_far_3'), else: rnd('dog_0', 'dog_1', 'dog_2', 'dog_3', 'dog_4', 'dog_5') },
  },
  сова: { name: 'сова', cat: 'совы', bus: 'мир', gainDb: -12, ref: 3, max: 90, needs: 'совы', root: rnd('owl_0', 'owl_1') },
  'птица зоны': { name: 'птица (зона парка)', cat: 'птицы', bus: 'мир', gainDb: -16, ref: 2, max: 70, needs: 'птицы', root: { t: 'посчитай', what: 'высота', label: 'высота ± 6 %', rate: (_v, r) => r.range(0.94, 1.06), item: rnd('bird_0', 'bird_1', 'bird_2', 'bird_3') } },
  'гул дороги': { name: 'гул дороги', cat: 'поток', bus: 'мир', gainDb: -24, ref: 4, max: 60, root: { t: 'повтор', item: rec('traffic_far_loop') } },
  вода: {
    name: 'вода в трубе',
    cat: 'вода',
    bus: 'мир',
    gainDb: -20,
    ref: 1,
    max: 35,
    root: { t: 'если', v: 'дождь', eq: true, label: 'если идёт дождь', then: { t: 'посчитай', what: 'громкость', label: 'громче на 9 дБ', db: () => 9, item: { t: 'повтор', item: rec('water_loop') } }, else: { t: 'повтор', item: rec('water_loop') } },
  },
  дождь: { name: 'дождь', cat: 'дождь', bus: 'мир', gainDb: -14, ref: 1, max: 1, flat: true, root: { t: 'повтор', item: rec('rain_loop') } },
  хлопок: { name: 'хлопок', cat: 'хлопок', bus: 'удары', gainDb: 0, ref: 2, max: 250, root: rec('clap') },
  контейнер: {
    name: 'контейнер гудит',
    cat: 'контейнер',
    bus: 'мир',
    gainDb: -4,
    ref: 3,
    max: 90,
    root: { t: 'посчитай', what: 'громкость', label: 'громкость от силы хлопка', db: (v) => Number(v.сила ?? 0), item: rnd('container_0', 'container_1') },
  },
  телефон: { name: 'звонок телефона', cat: 'голоса', bus: 'голоса', gainDb: -6, ref: 5, max: 50, root: rec('phone_ring') },
  разговор: { name: 'разговор', cat: 'голоса', bus: 'голоса', gainDb: -1, ref: 8, max: 60, root: rec('talk') },
  музыка: {
    name: 'музыка миссии',
    cat: 'музыка',
    bus: 'музыка',
    gainDb: -10,
    ref: 1,
    max: 1,
    flat: true,
    root: { t: 'разом', items: ['mus_noise', 'mus_pulse1', 'mus_pulse2', 'mus_saw1', 'mus_saw2', 'mus_saw3'].map((f) => ({ t: 'повтор', item: rec(f) }) as SNode) },
  },
  радио: { name: 'радио', cat: 'радио', bus: 'музыка', gainDb: -11, ref: 1, max: 1, flat: true, root: { t: 'повтор', item: rec('radio_loop') } },
};

// Номера деталей — чтобы окно «Звук» подсвечивало, по какой ветке прошла программа.
for (const p of Object.values(PROGRAMS)) {
  const walk = (n: SNode, id: string) => {
    n.id = id;
    if (n.t === 'случайный' || n.t === 'разом') n.items.forEach((c, i) => walk(c, `${id}.${i}`));
    else if (n.t === 'повтор' || n.t === 'посчитай' || n.t === 'от движения') walk(n.item, id + '.0');
    else if (n.t === 'если') {
      walk(n.then, id + '.t');
      if (n.else) walk(n.else, id + '.e');
    }
  };
  walk(p.root, '0');
}

export type Resolved = { file: string; gainDb: number; rate: number; loop: boolean; granular: boolean };

/** Последний выбор деталей «случайный» — чтобы не повторять одну запись дважды подряд. */
const lastPick = new Map<string, number>();
export function resetPrograms() {
  lastPick.clear();
}

/**
 * Пройти программу: какие записи играть. trace — номера деталей, через которые прошли
 * (для подсветки в окне «Звук»).
 */
export function resolve(n: SNode, vars: SoundVars, rng: Rng, trace: Set<string>, out: Resolved[] = [], gainDb = 0, rate = 1, loop = false): Resolved[] {
  trace.add(n.id!);
  switch (n.t) {
    case 'запись':
      out.push({ file: n.file, gainDb, rate, loop, granular: false });
      break;
    case 'случайный': {
      const last = lastPick.get(n.id!) ?? -1;
      let i = Math.floor(rng.next() * n.items.length);
      if (n.items.length > 1 && i === last) i = (i + 1 + Math.floor(rng.next() * (n.items.length - 1))) % n.items.length;
      lastPick.set(n.id!, i);
      resolve(n.items[i], vars, rng, trace, out, gainDb, rate, loop);
      break;
    }
    case 'разом':
      for (const c of n.items) resolve(c, vars, rng, trace, out, gainDb, rate, loop);
      break;
    case 'повтор':
      resolve(n.item, vars, rng, trace, out, gainDb, rate, true);
      break;
    case 'если': {
      const val = vars[n.v];
      const ok = n.eq !== undefined ? val === n.eq : !!val;
      if (ok) resolve(n.then, vars, rng, trace, out, gainDb, rate, loop);
      else if (n.else) resolve(n.else, vars, rng, trace, out, gainDb, rate, loop);
      break;
    }
    case 'посчитай':
      resolve(n.item, vars, rng, trace, out, gainDb + (n.db ? n.db(vars, rng) : 0), rate * (n.rate ? n.rate(vars, rng) : 1), loop);
      break;
    case 'от движения':
      resolve(n.item, vars, rng, trace, out, gainDb, rate, loop);
      break;
    case 'зёрна':
      out.push({ file: String(vars.банк ?? ''), gainDb, rate, loop: true, granular: true });
      break;
  }
  return out;
}

/** Описание детали одной строкой — для окна «Звук». */
export function nodeText(n: SNode): string {
  switch (n.t) {
    case 'запись':
      return `запись «${n.file}»`;
    case 'случайный':
      return `случайный из ${n.items.length}`;
    case 'разом':
      return `${n.items.length} записи разом`;
    case 'повтор':
      return 'повторяй по кругу';
    case 'если':
      return n.label;
    case 'посчитай':
      return `посчитай: ${n.label}`;
    case 'от движения':
      return `от движения: ${n.label}`;
    case 'зёрна':
      return 'мотор из зёрен: обороты → зерно';
  }
}
