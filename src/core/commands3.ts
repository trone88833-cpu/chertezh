// Приказы миссии «Таран витрины» (этап 3): машина с двумя людьми таранит витрину автосалона — из кубиков.
// Приказы к звуку уходят в звуковой цех: до этапа 4 его нет, и они упираются в пустоту;
// с этапа 4 злой мотор, сцена «таран» и «окно разбито» работают.
import * as THREE from 'three';
import { COMMANDS, PRESETS, type GameWorld } from './commands';
import { groupDigits, jenkins } from './hash';
import { WAIT, type CmdCtx, type CmdGen, type CmdYield, type Cube } from './script';
import type { AnimSystem } from './animsys';
import type { Car } from '../world/car';
import type { MissionActors } from '../world/mission';
import type { SoundSystem } from '../audio/mixer';
import { MUSIC_EVENTS } from '../audio/city';
import type { BodiesSystem } from './bodies';

/** Что нужно миссии от мира, кроме общего. */
export interface MissionWorld extends GameWorld {
  anim: AnimSystem;
  actors: MissionActors | null;
  seatPeds(car: Car): void;
  givePistol(): void;
  /** проиграть записанное разрушение витрины; снимает стекло с физики */
  playGlass(): boolean;
  shake(seconds: number): void;
  windowPath(): THREE.Vector3[];
  glassZ: number;
}

let M: MissionWorld;
export function bindMission(w: MissionWorld) {
  M = w;
}
let S: SoundSystem | null = null;
let B: BodiesSystem | null = null;
/** предел (этап 8): добавить людей, снять замер, отметить переполнение */
export type LimitApi = { add: (n: number) => number; sample: () => { n: number; total: number }; overflow: (n: number) => void };
let LIM: LimitApi | null = null;
export function bindLimit(l: LimitApi) {
  LIM = l;
}
/** цех «Тела» (с этапа 7) */
export function bindBodies(b: BodiesSystem) {
  B = b;
}
/** звуковой цех (с этапа 4) */
export function bindSound(s: SoundSystem) {
  S = s;
}

/** Ждать файл в загрузчике (как в commands.ts, но для любого файла). */
function* load(c: CmdCtx, file: string, cube: Cube): CmdGen {
  if (M.loader.isLoaded(file)) {
    c.log(`Загрузчик: «${file}» уже в памяти`, 'ok', 'loader');
    return;
  }
  yield* c.send('exec', 'loader');
  if (!M.loader.request(c.e, file)) return;
  let polls = 0;
  while (!M.loader.isLoaded(file)) {
    // загрузчик отказал (например, не хватило памяти) — ждать нечего
    if (!M.loader.queue.some((q) => q.file.name === file)) {
      c.log(`Скрипт: «${file}» не загрузится — загрузчик отказал`, 'err', 'script');
      cube.status = 'fail';
      cube.note = '';
      return;
    }
    polls++;
    cube.note = `ждёт загрузку «${file}» · ${Math.round(M.loader.progress(file) * 100)} % · спросил ${polls} раз`;
    c.e.emit({ type: 'pulse', from: 'script', to: 'exec', kind: 'routine', dur: 0.25 });
    yield WAIT;
  }
  cube.note = '';
  c.log(`Скрипт дождался «${file}»: спрашивал «загружено?» ${polls} раз`, 'ok', 'script');
  c.e.emit({ type: 'custom', name: 'loadPolls', data: { file, polls } });
}

/** Приказ звуковому цеху. Пока цеха нет — импульс упирается в пустой блок. Возвращает: есть ли цех. */
function* soundOrder(c: CmdCtx, what: string, cube: Cube): Generator<CmdYield, boolean, unknown> {
  yield* c.send('script', 'exec');
  if (!c.e.built('sound')) {
    c.e.emit({ type: 'pulse', from: 'exec', to: 'sound', kind: 'command', dur: 0.65 });
    yield { show: 0.9, kind: 'cmd' };
    c.e.emit({ type: 'blocked', ws: 'sound', reason: what });
    c.log(`Звук: цеха нет — «${what}» выполнить некому`, 'err', 'sound');
    cube.status = 'skip';
    return false;
  }
  yield* c.send('exec', 'sound');
  return true;
}

Object.assign(COMMANDS, {
  load_pose: {
    id: 'load_pose',
    title: 'Загрузи позу и жди',
    stage: 3,
    ws: 'anim',
    native: 'скрипт просит загрузить набор поз и ждёт по кадру, пока он окажется в памяти',
    args: [{ key: 'поза', label: 'поза', options: () => ['напряжённый водитель'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      yield* c.hash(a.поза);
      yield* load(c, 'pose_tense_driver.clip', cube);
      if (cube.status === 'fail') return;
      c.log(`Анимация: поза «${a.поза}» готова — 13 костей, 120 кадров`, 'ok', 'anim');
    },
  },
  seat_peds: {
    id: 'seat_peds',
    title: 'Посади в машину',
    stage: 3,
    ws: 'anim',
    native: 'людей сажают в машину мгновенно, а позу за рулём включают отдельным приказом',
    args: [
      { key: 'за_руль', label: 'за руль', options: () => ['водитель'] },
      { key: 'назад', label: 'назад', options: () => ['напарник'] },
      { key: 'машина', label: 'машина', options: () => M.tables.машины.map((r) => r.имя) },
    ],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      yield* c.hash(a.за_руль, a.назад, a.машина);
      const car = M.findCar(a.машина);
      if (!car || !M.actors) {
        c.log(`Нет машины «${a.машина}» в мире`, 'err', 'script');
        cube.status = 'fail';
        return;
      }
      yield* c.send('exec', 'anim');
      M.seatPeds(car);
      const tense = M.loader.isLoaded('pose_tense_driver.clip');
      c.log(`Анимация: водитель за рулём${tense ? ' в позе «напряжённый водитель»' : ' (поза не загружена — сидит обычно)'}, напарник сзади`, tense ? 'ok' : 'warn', 'anim');
      if (c.e.built('sound') && S) {
        // посадка: звуковой цех сам подгружает полную запись мотора — скрипт об этом не просит
        c.e.emit({ type: 'pulse', from: 'anim', to: 'sound', kind: 'command', dur: 0.45 });
        S.enterCar(car);
        c.log(`Звук: в машину сели — подгружаю полную запись мотора «${a.машина}», пока идёт посадка`, 'info', 'sound');
      }
    },
  },
  give_item: {
    id: 'give_item',
    title: 'Дай предмет в руку',
    stage: 3,
    ws: 'anim',
    native: 'предмет создают отдельно и крепят к кости руки по её номеру',
    args: [
      { key: 'предмет', label: 'предмет', options: () => ['пистолет'] },
      { key: 'кому', label: 'кому', options: () => ['напарник'] },
      { key: 'кость', label: 'кость', options: () => ['правая кисть'] },
    ],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      yield* c.hash(a.предмет, a.кость);
      yield* load(c, 'pistol.mdl', cube);
      if (cube.status === 'fail') return;
      yield* c.send('exec', 'anim');
      M.givePistol();
      const h = jenkins('handR');
      M.anim.attachments.push({ item: a.предмет, ped: a.кому, bone: a.кость, boneHash: h });
      c.log(`Анимация: «${a.предмет}» прикреплён к кости «${a.кость}» (№ ${groupDigits(h)}) — теперь двигается вместе с рукой`, 'ok', 'anim');
    },
  },
  engine_sound: {
    id: 'engine_sound',
    title: 'Поставь машине мотор',
    stage: 3,
    ws: 'sound',
    native: 'машине на время миссии подменяют звук мотора на особый',
    args: [
      { key: 'машина', label: 'машина', options: () => M.tables.машины.map((r) => r.имя) },
      { key: 'мотор', label: 'мотор', options: () => ['злой'] },
    ],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      if (!(yield* soundOrder(c, `мотор «${a.мотор}» для «${a.машина}»`, cube)) || !S) return;
      yield* c.hash(a.мотор);
      const car = M.findCar(a.машина);
      if (!car) {
        cube.status = 'fail';
        return;
      }
      yield* load(c, 'engine_angry.grains', cube);
      if (cube.status === 'fail') return;
      S.setEngineBank(car, 'engine_angry');
      c.log(`Звук: у «${a.машина}» теперь злой мотор — другая запись, нарезанная на зёрна`, 'ok', 'sound');
    },
  },
  audio_scene: {
    id: 'audio_scene',
    title: 'Включи звуковую сцену',
    stage: 3,
    ws: 'sound',
    native: 'на время эпизода включают звуковую сцену: одни шины громче, другие тише',
    args: [{ key: 'сцена', label: 'сцена', options: () => ['таран автосалона'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      if (!(yield* soundOrder(c, `звуковая сцена «${a.сцена}»`, cube)) || !S) return;
      S.startScene(a.сцена);
      c.log(`Звук: сцена «${a.сцена}» — фон тише на 12 дБ, моторы громче на 4 дБ`, 'ok', 'sound');
    },
  },
  drive_window: {
    id: 'drive_window',
    title: 'Веди машину к витрине',
    stage: 3,
    ws: 'physics',
    native: 'машину к витрине ведёт игрок, а скрипт каждый кадр проверяет, въехал ли нос машины в зону у витрины',
    args: [{ key: 'машина', label: 'машина', options: () => M.tables.машины.map((r) => r.имя) }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      const car = M.findCar(a.машина);
      if (!car) {
        cube.status = 'fail';
        return;
      }
      yield* c.send('exec', 'physics');
      car.driveTo(M.windowPath(), 10.5);
      c.log(`Физика: «${a.машина}» разгоняется к витрине — газ, руль и тормоз каждый подшаг`, 'info', 'physics');
      let stuck = 0;
      for (;;) {
        const p = car.body.translation();
        const toGlass = p.z - 2.35 - M.glassZ; // от бампера до стекла
        cube.note = `едет к витрине · ${Math.max(0, toGlass).toFixed(1).replace('.', ',')} м · ${Math.round(car.speed * 3.6)} км/ч`;
        if (toGlass < 1.2) break;
        // упёрлась (например, в другую машину на дороге) и стоит больше двух секунд — до витрины не доехать
        stuck = car.speed < 0.3 ? stuck + 1 : 0;
        if (stuck > 60) {
          c.log(`«${a.машина}» упёрлась и стоит в ${Math.max(0, toGlass).toFixed(1).replace('.', ',')} м от витрины — приказ не выполнен`, 'err', 'physics');
          car.drive = null;
          cube.status = 'fail';
          cube.note = '';
          return;
        }
        yield WAIT;
      }
      cube.note = '';
      c.log(`«${a.машина}» у витрины на скорости ${Math.round(car.speed * 3.6)} км/ч`, 'ok', 'physics');
    },
  },
  play_destruction: {
    id: 'play_destruction',
    title: 'Проиграй разрушение',
    stage: 3,
    ws: 'anim',
    native: 'разрушение записано заранее, миссия только включает нужную стадию записи',
    args: [{ key: 'что', label: 'что', options: () => ['витрина автосалона'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      yield* c.hash(a.что);
      yield* load(c, 'showroom_window.rec', cube);
      if (cube.status === 'fail') return;
      yield* c.send('exec', 'anim');
      if (M.playGlass()) c.log(`Анимация: проигрываю запись «${a.что}» — осколки летят по заранее записанным кадрам, физика их не считает`, 'ok', 'anim');
      else c.log('Витрина уже разбита', 'warn', 'anim');
    },
  },
  portal_broken: {
    id: 'portal_broken',
    title: 'Скажи звуку: окно разбито',
    stage: 3,
    ws: 'sound',
    native: 'после разрушения звук снаружи и внутри салона слышен через пролом, а не через стекло',
    args: [{ key: 'окно', label: 'окно', options: () => ['витрина автосалона'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      if (!(yield* soundOrder(c, `проём «${a.окно}» теперь открыт`, cube)) || !S) return;
      S.setPortal(true);
      c.log('Звук: проём витрины открыт — звук из салона больше не глушит стекло (−22 дБ → −3 дБ)', 'ok', 'sound');
    },
  },
  shake: {
    id: 'shake',
    title: 'Тряхни экран',
    stage: 3,
    ws: 'render',
    native: 'тряска только на ударе — короткая и затухающая',
    args: [{ key: 'секунд', label: 'сколько', options: () => ['0,5'] }],
    *run(c: CmdCtx, a: Record<string, string>) {
      yield* c.send('script', 'exec');
      yield* c.send('exec', 'render');
      M.shake(Number(a.секунд.replace(',', '.')));
      c.log(`Кадр: тряска ${a.секунд} с, затухает`, 'ok', 'render');
    },
  },
});

// Этап 4: проверить мотор — погазовать на месте, как звукорежиссёр на записи: от холостых до предела и обратно.
Object.assign(COMMANDS, {
  rev_engine: {
    id: 'rev_engine',
    title: 'Погазуй на месте',
    stage: 4,
    ws: 'physics',
    native: 'отдельного приказа нет — это проверочный приказ нашего движка: нейтраль, обороты 0,2 → 1,0 → 0,2 за 7 с',
    args: [{ key: 'машина', label: 'машина', options: () => M.tables.машины.map((r) => r.имя) }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      const car = M.findCar(a.машина);
      if (!car) {
        c.log(`Нет машины «${a.машина}» в мире`, 'err', 'script');
        cube.status = 'fail';
        return;
      }
      yield* c.send('exec', 'physics');
      car.rev = 0;
      c.log(`Физика: «${a.машина}» на нейтрали, газ в пол и обратно — обороты уходят в звуковой цех каждый такт`, 'info', 'physics');
      while (car.rev !== null) {
        cube.note = `обороты ${car.rpm.toFixed(2).replace('.', ',')} · газ ${Math.round(car.load * 100)} %`;
        yield WAIT;
      }
      cube.note = '';
      c.log(`«${a.машина}»: погазовали, снова холостые`, 'ok', 'physics');
    },
  },
});

PRESETS.push({
  name: 'Таран витрины',
  stage: 3,
  cubes: [
    { cmd: 'load_pose', args: { поза: 'напряжённый водитель' } },
    { cmd: 'seat_peds', args: { за_руль: 'водитель', назад: 'напарник', машина: 'седан' } },
    // как в коде миссии: мотор подменяют раньше, чем появляется пистолет
    { cmd: 'engine_sound', args: { машина: 'седан', мотор: 'злой' } },
    { cmd: 'give_item', args: { предмет: 'пистолет', кому: 'напарник', кость: 'правая кисть' } },
    { cmd: 'audio_scene', args: { сцена: 'таран автосалона' } },
    { cmd: 'drive_window', args: { машина: 'седан' } },
    { cmd: 'play_destruction', args: { что: 'витрина автосалона' } },
    { cmd: 'portal_broken', args: { окно: 'витрина автосалона' } },
    { cmd: 'shake', args: { секунд: '0,5' } },
  ],
});

PRESETS.push({
  name: 'Мотор',
  stage: 4,
  cubes: [
    { cmd: 'seat_peds', args: { за_руль: 'водитель', назад: 'напарник', машина: 'седан' } },
    { cmd: 'wait', args: { секунд: '2' } },
    { cmd: 'rev_engine', args: { машина: 'седан' } },
    { cmd: 'drive_to', args: { машина: 'седан', место: 'стоянка' } },
  ],
});

// ───────── этап 5: музыка из дорожек, звонок, хлопок ─────────
Object.assign(COMMANDS, {
  music_event: {
    id: 'music_event',
    title: 'Музыка: событие',
    stage: 5,
    ws: 'sound',
    native: 'музыку миссии переключают событиями («начало», «погоня»), а дорожки движок сводит сам',
    args: [{ key: 'событие', label: 'событие', options: () => Object.keys(MUSIC_EVENTS) }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      if (!(yield* soundOrder(c, `музыка «${a.событие}»`, cube)) || !S?.city) return;
      yield* c.hash(a.событие);
      // сначала «подготовь» (дорожки в память), потом «запусти»
      yield* load(c, 'music_mission.snd', cube);
      if (cube.status === 'fail') return;
      S.city.trigger(a.событие);
      const on = MUSIC_EVENTS[a.событие] ?? [];
      c.log(`Музыка: событие «${a.событие}» — звучат ${on.length} дорожки из 6`, 'ok', 'sound');
    },
  },
  phone_call: {
    id: 'phone_call',
    title: 'Звонок: телефон и разговор',
    stage: 5,
    ws: 'sound',
    native: 'разговор запускают, и он идёт сам — скрипт не ждёт его конца',
    args: [{ key: 'кому', label: 'кому', options: () => ['напарник'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      if (!(yield* soundOrder(c, `звонок ${a.кому}`, cube)) || !S?.city) return;
      yield* load(c, 'voices.snd', cube);
      if (cube.status === 'fail') return;
      // пока звонит телефон, цех подгружает радио — им подменят музыку под разговор
      M.loader.request(c.e, 'radio.snd');
      const car = M.findCar('седан');
      S.city.call(car ? car.root.position : new THREE.Vector3(-13, 1.2, 4));
      c.log('Звук: у напарника звонит телефон, следом разговор. Под него музыку приглушат и подменят радио', 'ok', 'sound');
    },
  },
  wait_talk: {
    id: 'wait_talk',
    title: 'Жди конца разговора',
    stage: 5,
    ws: 'script',
    native: 'скрипт ждёт по кадру, пока разговор не закончится',
    args: [],
    *run(c: CmdCtx, _a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      while (S?.city?.talking()) {
        const left = S.city.speechUntil - S.time;
        cube.note = left > 0 ? `разговор · ещё ${Math.ceil(left)} с` : 'звонит телефон…';
        yield WAIT;
      }
      cube.note = '';
      c.log('Разговор закончился — музыка вернулась на свою громкость, но это уже радио', 'ok', 'sound');
    },
  },
  clap: {
    id: 'clap',
    title: 'Хлопни (громкий звук)',
    stage: 5,
    ws: 'sound',
    native: 'на громкий звук мир отвечает сам — птицы взлетают, насекомые затихают, железо гудит',
    args: [{ key: 'где', label: 'где', options: () => ['у контейнера', 'в парке'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      if (!(yield* soundOrder(c, `хлопок ${a.где}`, cube)) || !S?.city) return;
      S.city.loud(a.где === 'у контейнера' ? new THREE.Vector3(19.5, 1.4, 8.2) : new THREE.Vector3(-8, 1.4, 10.5), a.где);
    },
  },
});

PRESETS.push({
  name: 'Звонок',
  stage: 5,
  cubes: [
    { cmd: 'seat_peds', args: { за_руль: 'водитель', назад: 'напарник', машина: 'седан' } },
    { cmd: 'music_event', args: { событие: 'начало' } },
    { cmd: 'wait', args: { секунд: '5' } },
    { cmd: 'music_event', args: { событие: 'погоня' } },
    { cmd: 'phone_call', args: { кому: 'напарник' } },
    { cmd: 'drive_to', args: { машина: 'седан', место: 'у салона' } },
    { cmd: 'wait_talk', args: {} },
  ],
});
PRESETS.push({ name: 'Хлопок', stage: 5, cubes: [{ cmd: 'clap', args: { где: 'у контейнера' } }] });

// ───────── этап 7: тела ─────────
Object.assign(COMMANDS, {
  push_dummy: {
    id: 'push_dummy',
    title: 'Толкни манекена',
    stage: 7,
    ws: 'bodies',
    native: 'толчок отдают телу с мышцами, и оно само решает, устоять или упасть',
    args: [
      { key: 'кого', label: 'кого', options: () => ['куклу', 'с мышцами'] },
      { key: 'сила', label: 'сила', options: () => ['слабо', 'сильно'] },
    ],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      yield* c.send('exec', 'bodies');
      const d = B?.dummies.find((x) => (a.кого === 'куклу' ? x.limpOnPush : !x.limpOnPush));
      if (!d) {
        cube.status = 'fail';
        return;
      }
      const imp = a.сила === 'сильно' ? 70 : 25;
      d.push(new THREE.Vector3(0, 0, -1), imp);
      c.log(`Тела: толчок ${imp} Н·с в грудь — ${d.mode === 'кукла' ? 'у куклы мышц нет, она просто падает' : 'мышцы тянут суставы к позе «стоя», щиколотки держат равновесие'}`, 'info', 'bodies');
      for (let i = 0; i < 75; i++) {
        cube.note = `${d.state} · шагов ${d.steps}`;
        yield WAIT;
      }
      cube.note = '';
      c.log(`Тела: ${d.fallen ? 'упал' : 'устоял'}${d.steps ? `, шагов: ${d.steps}` : ''}`, d.fallen ? 'warn' : 'ok', 'bodies');
    },
  },
  play_clip: {
    id: 'play_clip',
    title: 'Сыграй запись: сесть и взять руль',
    stage: 7,
    ws: 'bodies',
    native: 'одна запись на любое тело; подгонка — по разметке касаний',
    args: [{ key: 'подгонка', label: 'подгонка', options: () => ['выкл', 'вкл'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      yield* c.send('exec', 'bodies');
      const R = B?.retarget;
      if (!R) {
        cube.status = 'fail';
        return;
      }
      R.play(a.подгонка === 'вкл');
      c.log(`Тела: запись «сесть и взять руль» (сделана на манекене 1,80 м) играет на низком и высоком, подгонка ${a.подгонка}`, 'info', 'bodies');
      while (R.playing) {
        cube.note = `кадр ${R.frame + 1} из 120`;
        yield WAIT;
      }
      cube.note = '';
      for (const r of R.report) c.log(`Тела: ${r.label} — до руля ${Math.round(r.handL * 100)} и ${Math.round(r.handR * 100)} см${r.head > 0 ? `, голова выше крыши на ${Math.round(r.head * 100)} см` : ', голова под крышей'} · догнуто: ${r.bent}`, r.handL < 0.035 && r.head <= 0 ? 'ok' : 'warn', 'bodies');
    },
  },
});

PRESETS.push({
  name: 'Толчок',
  stage: 7,
  cubes: [
    { cmd: 'push_dummy', args: { кого: 'куклу', сила: 'слабо' } },
    { cmd: 'push_dummy', args: { кого: 'с мышцами', сила: 'слабо' } },
    { cmd: 'push_dummy', args: { кого: 'с мышцами', сила: 'сильно' } },
  ],
});
PRESETS.push({
  name: 'Подгонка',
  stage: 7,
  cubes: [
    { cmd: 'play_clip', args: { подгонка: 'выкл' } },
    { cmd: 'wait', args: { секунд: '2' } },
    { cmd: 'play_clip', args: { подгонка: 'вкл' } },
  ],
});

// ───────── этап 8: предел ─────────
Object.assign(COMMANDS, {
  crowd_until_limit: {
    id: 'crowd_until_limit',
    title: 'Добавляй людей, пока кадр помещается',
    stage: 8,
    ws: 'exec',
    native: 'число прохожих обычно задаёт сам движок (бюджет населения); здесь — проверка нашего предела',
    args: [{ key: 'по', label: 'по', options: () => ['10', '20'] }],
    *run(c: CmdCtx, a: Record<string, string>, cube: Cube) {
      yield* c.send('script', 'exec');
      if (!LIM) {
        cube.status = 'fail';
        return;
      }
      const step = Number(a.по);
      let n = 0;
      for (let round = 0; round < 60; round++) {
        // секунду смотрим, сколько стоит такт при этом числе людей
        for (let i = 0; i < 40; i++) {
          cube.note = `людей ${n} · такт ${LIM.sample().total.toFixed(1).replace('.', ',')} мс`;
          yield WAIT;
        }
        const s = LIM.sample();
        if (s.total > 33.3) {
          // одиночный всплеск не в счёт: ещё секунду при том же числе людей
          for (let i = 0; i < 30; i++) {
            cube.note = `людей ${n} · проверяю ещё раз`;
            yield WAIT;
          }
          const s2 = LIM.sample();
          if (s2.total > 33.3) {
            LIM.overflow(n);
            c.log(`Предел: при ${n} людях такт ${s2.total.toFixed(1).replace('.', ',')} мс — кадр больше не помещается в 33,3 мс, картинка начинает дёргаться. Уместилось ${Math.max(0, n - step)}.`, 'err', 'exec');
            break;
          }
        }
        n = LIM.add(step);
      }
      cube.note = '';
    },
  },
});
PRESETS.push({ name: 'Толпа', stage: 8, cubes: [{ cmd: 'crowd_until_limit', args: { по: '10' } }] });
