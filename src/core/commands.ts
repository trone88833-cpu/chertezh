// Приказы движку — то, из чего собираются кубики. Каждый приказ проходит свой путь по цехам и
// пишет в консоль, что сделал. Рядом — словами, как то же самое делают большие игры (для подсказки).
import * as THREE from 'three';
import type { Car } from '../world/car';
import type { PlaceRow, Tables } from './data';
import type { Loader } from './streaming';
import { kb } from './streaming';
import { WAIT, type CmdCtx, type CmdGen, type CmdYield, type CommandDef, type Cube } from './script';

/** Что приказы могут делать с миром (реализует приложение). */
export interface GameWorld {
  tables: Tables;
  loader: Loader;
  spawnCar(row: Tables['машины'][number], place: PlaceRow): Car;
  findCar(name: string): Car | null;
  /** все машины в мире */
  cars: Car[];
  pathTo(car: Car, place: PlaceRow): THREE.Vector3[];
}

let W: GameWorld;
export function bindWorld(w: GameWorld) {
  W = w;
}
/** мир для своих приказов и цехов (src/custom/) */
export function world(): GameWorld {
  return W;
}

const carNames = () => W.tables.машины.map((r) => r.имя);
const placeNames = () => W.tables.места.map((r) => r.имя);

/** Найти строку таблицы через цех «Таблицы» (по числу имени). */
function* lookup<T extends { имя: string }>(c: CmdCtx, table: 'машины' | 'места', rows: T[], hash: number, show = true): Generator<CmdYield, { row: T; index: number } | null, unknown> {
  if (show) yield* c.send('exec', 'tables');
  const r = W.tables.find(rows, hash);
  if (r) c.e.emit({ type: 'custom', name: 'tableHit', data: { table, index: r.index } });
  if (!r) c.log(`Таблицы: в «${table}» нет строки с числом ${hash}`, 'err', 'tables');
  return r;
}

/** Ждать, пока загрузчик дочитает файл: каждый такт «загружено? нет? жду». */
function* waitLoad(c: CmdCtx, file: string, cube: Cube): CmdGen {
  if (W.loader.isLoaded(file)) {
    c.log(`Загрузчик: «${file}» уже в памяти — ждать не нужно`, 'ok', 'loader');
    return;
  }
  yield* c.send('exec', 'loader');
  if (!W.loader.request(c.e, file)) return;
  c.log(`Скрипт ждёт: «${file}» ещё не в памяти — каждый такт спрашивает «загружено?»`, 'warn', 'script');
  let polls = 0;
  while (!W.loader.isLoaded(file)) {
    // загрузчик отказал (места в памяти нет, а всё, что там лежит, нужно) — ждать нечего: приказ не выполнен
    if (!W.loader.queue.some((q) => q.file.name === file)) {
      c.log(`Скрипт: «${file}» не загрузится — загрузчик отказал, приказ не выполнен`, 'err', 'script');
      cube.status = 'fail';
      cube.note = '';
      return;
    }
    polls++;
    cube.note = `ждёт загрузку «${file}» · ${Math.round(W.loader.progress(file) * 100)} % · спросил ${polls} раз`;
    c.e.emit({ type: 'pulse', from: 'script', to: 'exec', kind: 'routine', dur: 0.25 });
    yield WAIT;
  }
  cube.note = '';
  c.log(`Скрипт дождался «${file}»: спрашивал ${polls} раз`, 'ok', 'script');
  c.e.emit({ type: 'custom', name: 'loadPolls', data: { file, polls } });
}

export const COMMANDS: Record<string, CommandDef> = {
  spawn_car: {
    id: 'spawn_car',
    title: 'Поставь машину',
    stage: 2,
    ws: 'physics',
    native: 'скрипт просит загрузить модель по её числу, каждый кадр спрашивает «готово?» и только потом ставит машину',
    args: [
      { key: 'машина', label: 'машина', options: carNames },
      { key: 'место', label: 'где', options: placeNames },
    ],
    *run(c, a, cube) {
      yield* c.send('script', 'exec');
      const [hCar, hPlace] = yield* c.hash(a.машина, a.место);
      const car = yield* lookup(c, 'машины', W.tables.машины, hCar);
      const place = W.tables.find(W.tables.места, hPlace);
      if (!car || !place) {
        cube.status = 'fail';
        return;
      }
      const r = car.row;
      c.log(`Таблицы: «машины», строка ${car.index + 1} «${r.имя}»: масса ${r.масса} кг, разгон ${r.разгон} м/с², сцепление ${r.сцепление}, модель ${r.модель}.mdl`, 'info', 'tables');
      c.log(`Таблицы: «места», «${place.row.имя}»: x ${place.row.x}, z ${place.row.z}, курс ${place.row.курс}°`, 'info', 'tables');
      yield* c.hold(0.45);
      yield* c.send('tables', 'exec', 0.45, 'reply');
      yield* waitLoad(c, `${r.модель}.mdl`, cube);
      if (cube.status === 'fail') return;
      yield* c.send('exec', 'physics');
      W.spawnCar(r, place.row);
      c.log(`Физика: новое тело «${r.имя}» — ${r.масса} кг, 4 колеса на подвеске`, 'ok', 'physics');
      yield* c.send('exec', 'render');
      const f = W.loader.disk.get(`${r.модель}.mdl`);
      c.log(`Кадр: «${r.имя}» в списке рисования (${f ? kb(f.gfx) : '?'} вершин и индексов в памяти видеокарты)`, 'ok', 'render');
    },
  },
  drive_to: {
    id: 'drive_to',
    title: 'Веди машину к точке',
    stage: 2,
    ws: 'physics',
    native: 'скрипт даёт водителю задачу «доехать до точки», а машину ведёт не он, а движок',
    args: [
      { key: 'машина', label: 'машина', options: carNames },
      { key: 'место', label: 'куда', options: placeNames },
    ],
    *run(c, a, cube) {
      yield* c.send('script', 'exec');
      const [, hPlace] = yield* c.hash(a.машина, a.место);
      const place = W.tables.find(W.tables.места, hPlace);
      const car = W.findCar(a.машина);
      if (!car || !place) {
        c.log(`Нет машины «${a.машина}» в мире — сначала «Поставь машину»`, 'err', 'script');
        cube.status = 'fail';
        return;
      }
      yield* c.send('exec', 'physics');
      let arrived = false;
      car.driveTo(W.pathTo(car, place.row), 9, () => (arrived = true));
      c.log(`Физика: «${a.машина}» едет к «${a.место}» — газ, руль и тормоз каждый подшаг`, 'info', 'physics');
      const target = new THREE.Vector3(place.row.x, 0, place.row.z);
      let stuck = 0;
      while (!arrived) {
        const p = car.body.translation();
        // упёрлась (например, в другую машину) и стоит больше двух секунд — приказ закончен
        stuck = car.speed < 0.3 ? stuck + 1 : 0;
        if (stuck > 60) {
          c.log(`«${a.машина}» упёрлась и стоит — приказ закончен`, 'warn', 'physics');
          car.drive = null;
          break;
        }
        cube.note = `едет · ${Math.round(target.distanceTo(new THREE.Vector3(p.x, 0, p.z)))} м до цели · ${Math.round(car.speed * 3.6)} км/ч`;
        yield WAIT;
      }
      cube.note = '';
      if (arrived) c.log(`«${a.машина}» приехала к «${a.место}»`, 'ok', 'physics');
    },
  },
  wait: {
    id: 'wait',
    title: 'Подожди',
    stage: 2,
    ws: 'script',
    native: 'скрипт засыпает на время и отдаёт такты другим',
    args: [{ key: 'секунд', label: 'секунд', options: () => ['1', '2', '3', '5'] }],
    *run(c, a, cube) {
      yield* c.send('script', 'exec');
      const ticks = Math.round(Number(a.секунд) * 30);
      for (let i = 0; i < ticks; i++) {
        cube.note = `ждёт · ${((ticks - i) / 30).toFixed(1).replace('.', ',')} с`;
        yield WAIT;
      }
      cube.note = '';
    },
  },
};

export type Preset = { name: string; stage: number; cubes: { cmd: string; args: Record<string, string> }[] };

export const PRESETS: Preset[] = [
  { name: 'Поставь машину', stage: 2, cubes: [{ cmd: 'spawn_car', args: { машина: 'седан', место: 'у дома' } }] },
  {
    name: 'Проверка веса',
    stage: 2,
    cubes: [
      { cmd: 'spawn_car', args: { машина: 'купе', место: 'стоянка' } },
      { cmd: 'spawn_car', args: { машина: 'седан', место: 'у дома' } },
      { cmd: 'wait', args: { секунд: '1' } },
      { cmd: 'drive_to', args: { машина: 'седан', место: 'стоянка' } },
    ],
  },
];
