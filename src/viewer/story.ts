// «Первая неделя на студии» — история для зрителя. Маленькая выдуманная студия «Сосна»: старую основу
// для игр купили конкуренты, нужен свой движок. Пять рабочих дней = главы видео, коллеги присылают
// тикеты в чат студии, а движок сам видит, что тикет выполнен (по событиям мира).
// Студия, люди и игра выдуманные.
import * as THREE from 'three';
import type { App } from '../app';
import type { DockTab } from '../ui/editor';
import { PRESETS } from '../core/commands';
import { groupDigits, jenkins } from '../core/hash';
import { LIGHT } from '../config';

export type Who = 'шеф' | 'лиза' | 'гоша' | 'вера' | 'тимур' | 'олег';
/** gen — «от кого» (родительный падеж), задан прямо у человека, без правил склонения */
export const PEOPLE: Record<Who, { name: string; gen: string; role: string; color: string }> = {
  шеф: { name: 'Борис Аркадьевич', gen: 'Бориса Аркадьевича', role: 'шеф студии', color: '#e0a64a' },
  лиза: { name: 'Лиза', gen: 'Лизы', role: 'сценаристка', color: '#d9739a' },
  гоша: { name: 'Гоша', gen: 'Гоши', role: 'звук', color: '#4fb3d9' },
  вера: { name: 'Вера', gen: 'Веры', role: 'свет и кадр', color: '#b98ce0' },
  тимур: { name: 'Тимур', gen: 'Тимура', role: 'анимация', color: '#6fcf8e' },
  олег: { name: 'Олег', gen: 'Олега', role: 'продюсер', color: '#8fa3c7' },
};
export const STUDIO = 'Сосна';
export const GAME = 'Квартал';

export const DAYS = [
  { n: 1, title: 'Стол и первый приказ' },
  { n: 2, title: 'Миссия' },
  { n: 3, title: 'Звук' },
  { n: 4, title: 'Кадр и тела' },
  { n: 5, title: 'Релиз' },
];

export type Ctx = {
  a: App;
  /** время показа, когда тикет начался (performance.now, мс) */
  t0: number;
  /** время звукового цеха на старте (для заявок) */
  s0: number;
  ev: { name: string; data: unknown }[];
  f: Record<string, unknown>;
  name: string;
  phone: boolean;
};

export type Control = 'disk' | 'mass' | 'name' | 'cubes' | 'cubesRemove' | 'dogs' | 'weather' | 'fog';
export type Action = { label: string; run: (c: Ctx) => void; alt?: boolean };
export type Msg = { who: Who; text: string };
export type Ticket = {
  id: string;
  day: number;
  /** входит ли в «15 тикетов» */
  counted: boolean;
  short: string;
  from: Who;
  intro: string[];
  task: string;
  hint?: string;
  stage: number;
  cam?: string;
  tab?: DockTab;
  tabNote?: string;
  soundProg?: string;
  setup?: (c: Ctx) => void;
  controls?: Control[];
  actions: (c: Ctx) => Action[];
  check: (c: Ctx) => boolean;
  /** что пошло не так — сообщение коллеги (один раз на каждую причину) */
  fail?: (c: Ctx) => string | null;
  done: (c: Ctx) => Msg[];
};

const preset = (n: string) => PRESETS.find((p) => p.name === n)!;
const evs = (c: Ctx, name: string) => c.ev.filter((e) => e.name === name).map((e) => e.data as Record<string, unknown>);
const scriptDone = (c: Ctx, name: string) => c.a.runner.scripts.some((s) => s.name === name && s.state === 'done' && s.startTick >= ((c.f.tick0 as number) ?? 0));
const played = (c: Ctx, key: string) => c.a.sound.requests.some((r) => r.key === key && !r.cut && r.t >= c.s0);
/** перемешанный «Таран витрины» — неправильный порядок, который надо исправить */
const SHUFFLE = [6, 2, 0, 8, 4, 5, 1, 3, 7];

export const TICKETS: Ticket[] = [
  // ───────── День 1 ─────────
  {
    id: 'ball',
    day: 1,
    counted: false,
    short: 'Покажи хоть что-то к обеду',
    from: 'шеф',
    intro: ['Покажи хоть что-то к обеду. Вон стол для пинг-понга — пусть мяч полетает.'],
    task: 'Подай мяч и посмотри, кто считает его полёт.',
    stage: 1,
    cam: 'table',
    tab: 'systems',
    tabNote: 'окно «Системы»: блок «Физика» загорается каждый такт',
    actions: () => [{ label: 'Подать мяч', run: (c) => (c.a.level.pingpong?.serveNow(), (c.f.hits0 = c.a.level.pingpong?.stats.hits ?? 0)) }],
    // засчитываем, когда после твоей подачи мяч перелетел через сетку ещё три раза
    check: (c) => c.f.hits0 !== undefined && (c.a.level.pingpong?.stats.hits ?? 0) >= (c.f.hits0 as number) + 3,
    done: () => [{ who: 'шеф', text: 'Летает! Видишь блок «Физика»? Это он 30 раз в секунду решает, куда летит мяч. Сам мир ничего не умеет — его двигает движок.' }],
  },
  {
    id: 'car',
    day: 1,
    counted: false,
    short: 'Поставь машину у дома',
    from: 'лиза',
    intro: ['Привет, я Лиза, пишу миссии. Мне для сцены нужна машина у дома. Как мне её туда поставить?'],
    task: 'Нажми «Поставь машину» и следи, куда бежит приказ: от скрипта к исполнителю, в таблицы, к загрузчику.',
    stage: 2,
    cam: 'house',
    tab: 'systems',
    tabNote: 'окно «Системы»: приказ бежит от блока к блоку',
    setup: (c) => (c.f.tick0 = c.a.engine.tickNo),
    actions: () => [{ label: 'Поставь машину', run: (c) => c.a.runScript(preset('Поставь машину').name, preset('Поставь машину').cubes) }],
    check: (c) => scriptDone(c, 'Поставь машину') && !!c.a.findCar('седан'),
    done: () => [{ who: 'лиза', text: 'Ого. Я написала слово «седан», а движок искал число 1 926 779 070 в таблице и только потом достал модель с диска. Я думала, это просто кнопка.' }],
  },
  {
    id: 'disk',
    day: 1,
    counted: true,
    short: 'Заставь скрипт переспросить «загружено?» больше 100 раз',
    from: 'шеф',
    intro: ['Лиза говорит, машина появляется мгновенно. А на старых телефонах диск медленный. Давай посмотрим, как скрипт ждёт загрузку.'],
    task: 'Сделай так, чтобы скрипт переспросил «загружено?» больше 100 раз, пока грузится купе.',
    hint: 'Скорость диска — в таблице «движок». Чем медленнее диск, тем дольше ждать и тем чаще скрипт переспрашивает.',
    stage: 2,
    cam: 'street',
    tab: 'streaming',
    tabNote: 'окно «Загрузка и память»: купе въезжает в ячейки памяти',
    controls: ['disk'],
    actions: () => [
      {
        label: 'Поставь купе',
        run: (c) => {
          c.a.loader.unload('coupe.mdl');
          c.a.runScript('Купе', [{ cmd: 'spawn_car', args: { машина: 'купе', место: 'у салона' } }]);
        },
      },
    ],
    check: (c) => evs(c, 'loadPolls').some((d) => (d.polls as number) > 100),
    fail: (c) => {
      const p = evs(c, 'loadPolls').map((d) => d.polls as number);
      const last = p[p.length - 1];
      return last !== undefined && last <= 100 ? `${last} раз — мало. Сделай диск медленнее и поставь купе ещё раз.` : null;
    },
    done: (c) => {
      const p = Math.max(...evs(c, 'loadPolls').map((d) => d.polls as number));
      return [{ who: 'шеф', text: `${p} раз! Скрипт каждый такт спрашивает «готово?» и ждёт — в играх так и пишут: «подожди один кадр». Верни диск быстрым, а то игроки уснут.` }];
    },
  },
  {
    id: 'kitten',
    day: 1,
    counted: true,
    short: 'Сделай машину весом с котёнка и врежь её в купе',
    from: 'тимур',
    intro: ['Тимур, анимация. А на что вообще влияет масса машины? Поставь седану вес котёнка и пусти его в купе. Мне для науки.'],
    task: 'Сделай седан легче 10 кг и запусти «Проверку веса»: седан едет в купе на стоянке.',
    hint: 'Масса — в таблице «машины», строка «седан».',
    stage: 2,
    cam: 'street',
    tab: 'systems',
    controls: ['mass'],
    setup: (c) => (c.f.tick0 = c.a.engine.tickNo),
    actions: () => [{ label: 'Седан — в купе', run: (c) => c.a.runScript(preset('Проверка веса').name, preset('Проверка веса').cubes) }],
    check: (c) => scriptDone(c, 'Проверка веса') && c.a.tables.машины[0].масса <= 10,
    fail: (c) => (scriptDone(c, 'Проверка веса') && c.a.tables.машины[0].масса > 10 ? `Это не котёнок, это ${c.a.tables.машины[0].масса} кг. Поставь в таблице меньше 10.` : null),
    done: () => [{ who: 'тимур', text: 'Ха! Котёнок разогнался как обычно и отлетел от купе. В нашем движке масса влияет только на удары — разгон в таблице отдельной строчкой.' }],
  },
  {
    id: 'name',
    day: 1,
    counted: true,
    short: 'Узнай, под каким числом движок знает твоё имя',
    from: 'вера',
    intro: ['Пока вы машины кидаете: а ты знаешь, что движок не любит слова? Под каким числом он знает тебя?'],
    task: 'Впиши своё имя — движок превратит его в число той же формулой, что «седан».',
    stage: 2,
    cam: 'street',
    tab: 'systems',
    controls: ['name'],
    actions: () => [],
    check: (c) => !!c.f.nameNum,
    done: (c) => [{ who: 'вера', text: `${c.f.nameNum}. Теперь для движка ты — это число. В таблицах он ищет именно его. Звучит гордо.` }],
  },
  // ───────── День 2 ─────────
  {
    id: 'mission',
    day: 2,
    counted: true,
    short: 'Собери миссию из перемешанных кубиков',
    from: 'лиза',
    intro: ['Принесла миссию на бумаге: водитель и напарник садятся в машину и таранят витрину салона.', 'Только я уронила листы, и кубики перемешались. Поможешь?'],
    task: 'Расставь кубики по порядку и запусти. Сначала все в машине, потом поездка, потом витрина.',
    hint: 'Порядок в скрипте — это время: кубик ниже выполнится позже.',
    stage: 4,
    cam: 'house',
    tab: 'systems',
    tabNote: 'окно «Системы»: каждый кубик шлёт приказ в свой цех',
    controls: ['cubes'],
    setup: (c) => (c.f.cubes = SHUFFLE.map((i) => ({ ...preset('Таран витрины').cubes[i] }))),
    actions: () => [
      {
        label: 'Запустить миссию',
        run: (c) => {
          c.a.load(4, 'quarter', 'live');
          c.a.setTempo('real');
          c.f.tick0 = c.a.engine.tickNo;
          c.f.order = (c.f.cubes as { cmd: string }[]).map((x) => x.cmd);
          c.a.runScript('Твоя миссия', c.f.cubes as { cmd: string; args: Record<string, string> }[]);
        },
      },
    ],
    check: (c) => {
      const o = c.f.order as string[] | undefined;
      if (!o || !scriptDone(c, 'Твоя миссия')) return false;
      return o.indexOf('seat_peds') < o.indexOf('drive_window') && o.indexOf('drive_window') < o.indexOf('play_destruction');
    },
    fail: (c) => {
      const o = c.f.order as string[] | undefined;
      if (!o) return null;
      const running = c.a.runner.active?.script.name === 'Твоя миссия' || scriptDone(c, 'Твоя миссия');
      if (!running) return null;
      if (o.indexOf('play_destruction') < o.indexOf('drive_window') && c.a.anim.rec) return 'Стоп. Витрина разлетелась, а машины ещё нет — как будто стекло испугалось заранее. «Проиграй разрушение» должно идти после «Веди машину к витрине».';
      if (o.indexOf('seat_peds') > o.indexOf('drive_window') && scriptDone(c, 'Твоя миссия')) return 'Машина уехала пустой, а водитель сел в неё уже в салоне. Сначала посади, потом поезжай.';
      return null;
    },
    done: () => [{ who: 'лиза', text: 'Работает! Миссия — это просто список приказов движку. И порядок в нём — это время.' }],
  },
  {
    id: 'angry',
    day: 2,
    counted: true,
    short: 'Погазуй злым мотором',
    from: 'гоша',
    intro: ['Привет, я Гоша, звук. Для этой миссии у меня есть злой мотор. Проверишь?'],
    task: 'Посади водителя, поставь злой мотор и погазуй на месте. Послушай.',
    hint: 'Звук включается первым касанием экрана — если тихо, нажми 🔈 вверху.',
    stage: 4,
    cam: 'engine',
    tab: 'sound',
    soundProg: 'мотор',
    tabNote: 'окно «Звук»: оранжевая полоска — кусочек записи, который звучит сейчас',
    setup: (c) => (c.f.tick0 = c.a.engine.tickNo),
    actions: () => [
      {
        label: 'Погазовать злым мотором',
        run: (c) => {
          c.a.setTempo('real');
          c.a.runScript('Злой мотор', [
            { cmd: 'seat_peds', args: { за_руль: 'водитель', назад: 'напарник', машина: 'седан' } },
            { cmd: 'engine_sound', args: { машина: 'седан', мотор: 'злой' } },
            { cmd: 'rev_engine', args: { машина: 'седан' } },
          ]);
        },
      },
    ],
    check: (c) => scriptDone(c, 'Злой мотор') && c.a.sound.engines.some((e) => e.bank === 'engine_angry'),
    done: () => [{ who: 'гоша', text: 'Слышал? Это запись настоящего мотора, нарезанная на крошечные кусочки. Движок подаёт их один за другим по оборотам — поэтому звук плавный на любом газу.' }],
  },
  {
    id: 'noangry',
    day: 2,
    counted: true,
    short: 'Пусть машина врежется без злого мотора',
    from: 'лиза',
    intro: ['Режиссёр говорит, злой мотор слишком злой. Сделай так, чтобы машина врезалась в витрину без него.'],
    task: 'Убери из миссии лишний кубик и запусти.',
    stage: 4,
    cam: 'house',
    tab: 'systems',
    controls: ['cubesRemove'],
    setup: (c) => (c.f.cubes = preset('Таран витрины').cubes.map((x) => ({ ...x }))),
    actions: () => [
      {
        label: 'Запустить миссию',
        run: (c) => {
          c.a.load(4, 'quarter', 'live');
          c.a.setTempo('real');
          c.f.tick0 = c.a.engine.tickNo;
          c.f.order = (c.f.cubes as { cmd: string }[]).map((x) => x.cmd);
          c.a.runScript('Без злого мотора', c.f.cubes as { cmd: string; args: Record<string, string> }[]);
        },
      },
    ],
    check: (c) => {
      const o = c.f.order as string[] | undefined;
      return !!o && scriptDone(c, 'Без злого мотора') && !o.includes('engine_sound') && o.includes('play_destruction') && !c.a.sound.engines.some((e) => e.bank === 'engine_angry');
    },
    fail: (c) => ((c.f.order as string[] | undefined)?.includes('engine_sound') && scriptDone(c, 'Без злого мотора') ? 'Мотор всё ещё злой. Убери кубик «Поставь машине мотор».' : null),
    done: () => [{ who: 'лиза', text: 'Убрали один кубик — и миссия стала другой. Ничего не сломалось: просто этого приказа больше нет.' }],
  },
  // ───────── День 3 ─────────
  {
    id: 'dog',
    day: 3,
    counted: true,
    short: 'Сделай так, чтобы в городе залаяла собака',
    from: 'гоша',
    intro: ['Заказчик хочет лай собак во дворах. Звук у меня записан, а лая нет! Разберись.'],
    task: 'Посмотри в окно «Звук»: каждые несколько секунд приходит заявка «лай», и движок её отсекает — красная строка с ✗. Почини.',
    hint: 'Перед каждым звуком фона движок проверяет таблицу «мир»: есть ли там тот, кто так звучит.',
    stage: 5,
    cam: 'yards',
    tab: 'sound',
    soundProg: 'зоны',
    tabNote: 'окно «Звук»: справа заявки от звуковых зон',
    controls: ['dogs'],
    actions: () => [],
    check: (c) => played(c, 'лай'),
    done: () => [{ who: 'гоша', text: 'Залаяла! Собак в мире не было — и звуку не от кого было взяться. Правило простое: игрок не должен слышать того, чего нет.' }],
  },
  {
    id: 'silent',
    day: 3,
    counted: true,
    short: 'Найди звук, который движок держит, но не играет',
    from: 'гоша',
    intro: ['Знаешь, сколько звуков сейчас «играет» вокруг? Почти тысяча. А в колонках — сотня.'],
    task: 'Найди звук, который движок держит, но не играет: нажми на серый столбик в окне «Звук».',
    stage: 5,
    cam: 'park',
    tab: 'sound',
    soundProg: 'шаги',
    tabNote: 'окно «Звук»: столбик — громкость каждого звука там, где камера',
    actions: () => [],
    check: (c) => evs(c, 'soundPick').some((d) => d.live === false),
    fail: (c) => (evs(c, 'soundPick').some((d) => d.live === true) ? 'Этот как раз в колонках — он цветной. Нужен серый, справа от оранжевой черты.' : null),
    done: () => [{ who: 'гоша', text: 'Вот он: молчит, но движок помнит, с какого места его играть. Подойдёшь ближе — вступит ровно оттуда, а не с начала.' }],
  },
  {
    id: 'sign',
    day: 3,
    counted: true,
    short: 'Заставь вывеску скрипеть громче всех',
    from: 'гоша',
    intro: ['Вывеска «КАФЕ» скрипит сама — программист для неё ни строчки не писал. Ветер качает, движок слушает.'],
    task: 'Сделай так, чтобы её скрип стал самым громким звуком в городе.',
    hint: 'Громкость считается там, где камера. Подойди к вывеске и подожди порыва ветра.',
    stage: 5,
    cam: 'street',
    tab: 'sound',
    soundProg: 'вывеска',
    actions: () => [{ label: 'Камеру к вывеске', run: (c) => c.a.rig.goTo(CAM.signClose, 1.2), alt: true }],
    check: (c) => {
      const top = c.a.sound.sorted[0];
      if (top && top.key === 'вывеска') c.f.top = true;
      return !!c.f.top;
    },
    done: () => [{ who: 'гоша', text: 'Первая в очереди! Её звук рождается из движения: качнулась быстрее — скрипнула. Как парашют в больших играх.' }],
  },
  {
    id: 'radio',
    day: 3,
    counted: true,
    short: 'Подмени музыку радио так, чтобы никто не заметил',
    from: 'гоша',
    intro: ['Последнее на сегодня. Во время звонка надо подменить музыку на радио так, чтобы никто не заметил шва.'],
    task: 'Позвони напарнику: пока идёт разговор, движок сам приглушит музыку и подменит её радио. Смотри на дорожки.',
    stage: 5,
    cam: 'engine',
    tab: 'sound',
    soundProg: 'музыка',
    tabNote: 'окно «Звук»: 6 дорожек музыки и радио',
    actions: () => [
      {
        label: 'Позвонить напарнику',
        run: (c) => {
          c.a.setTempo('real');
          c.a.runScript(preset('Звонок').name, preset('Звонок').cubes);
        },
      },
    ],
    check: (c) => c.a.sound.city?.musicEvent === 'радио' && (c.a.sound.city?.radioDb ?? -120) > -3,
    done: () => [
      { who: 'гоша', text: 'Под разговор музыку приглушили, а пока тихо — подменили радио. Шва нет!' },
      { who: 'гоша', text: 'Погоди… А кто записал на радио Чехова? Чубуков с Ломовым у нас в эфире. Ладно, пусть будет.' },
    ],
  },
  // ───────── День 4 ─────────
  {
    id: 'reflect',
    day: 4,
    counted: false,
    short: 'Почему в отражении на двери нет людей?',
    from: 'вера',
    intro: ['Вера, свет и кадр. Почему в отражении на двери нет людей?! Водитель и напарник стоят прямо за камерой!', 'А, знаю. Движок фотографирует квартал в шесть сторон маленькими картинками — без людей и машин. Из этих картинок и отражения.'],
    task: 'Включи лучи, как в новых играх: из каждой точки двери движок пустит луч и увидит, во что он упёрся.',
    stage: 6,
    cam: 'door',
    tab: 'frame',
    tabNote: 'окно «Кадр»: полоска 33 мс разрезана по шагам',
    setup: (c) => c.a.raysSetup(),
    actions: (c) =>
      c.phone
        ? [{ label: 'Понятно', run: (cc) => (cc.f.ok = true) }]
        : [{ label: 'Включить лучи', run: (cc) => ((cc.f.raysAt = performance.now()), cc.a.frameOpts({ rays: true })) }],
    check: (c) => (c.phone ? !!c.f.ok : !!c.f.raysAt && c.a.pipeline.opts.rays && performance.now() - (c.f.raysAt as number) > 3000),
    done: (c) => [{ who: 'вера', text: c.phone ? 'На телефоне лучи мы не тянем — открой движок на компьютере, там люди в двери появятся.' : 'Вот они! Лучи летят из каждой точки двери — даже в тех, кто стоит у тебя за спиной. Зернисто, но честно.' }],
  },
  {
    id: 'fog',
    day: 4,
    counted: true,
    short: 'Выключи туман и найди картонные дома',
    from: 'вера',
    intro: ['Туман у нас не для красоты. Он кое-что прячет.'],
    task: 'Выключи туман и посмотри на дальние дома.',
    stage: 6,
    cam: 'road0',
    tab: 'frame',
    controls: ['fog'],
    setup: (c) => c.a.frameOpts({ fog: true, rays: false }),
    actions: () => [],
    check: (c) => {
      if (!c.a.pipeline.opts.fog) c.f.offFor = ((c.f.offFor as number) ?? 0) + 1;
      else c.f.offFor = 0;
      return (c.f.offFor as number) > 90;
    },
    done: () => [{ who: 'вера', text: 'Видишь? Картонные коробки. Туман прячет их простоту, а когда подъедешь ближе, движок подменит их подробными домами.' }],
  },
  {
    id: 'owl',
    day: 4,
    counted: true,
    short: 'Найди сову',
    from: 'вера',
    intro: ['Мне для ночной сцены нужна сова. Говорят, она живёт в парке.'],
    task: 'Найди сову. Слушай и смотри в окно «Звук».',
    hint: 'Днём сова спит.',
    stage: 6,
    cam: 'park',
    tab: 'sound',
    soundProg: 'зоны',
    controls: ['weather'],
    setup: (c) => c.a.setWeather('день', 'нет'),
    actions: () => [],
    check: (c) => played(c, 'сова'),
    done: () => [{ who: 'вера', text: 'Ухает! Ночью в парке звучит одно, днём другое. Это правило звуковой зоны — никто не включал сову вручную.' }],
  },
  {
    id: 'push',
    day: 4,
    counted: true,
    short: 'Толкни манекена так, чтобы он устоял',
    from: 'тимур',
    intro: ['У меня манекен из 14 кусков с мышцами. Каждая мышца тянет сустав к позе «стоя». Проверим?'],
    task: 'Толкни манекена «С мышцами» так, чтобы он устоял.',
    hint: 'Стрелки в суставах — силы мышц.',
    stage: 7,
    cam: 'dummies',
    tab: 'systems',
    setup: (c) => (c.a.view.setLayer('helpers', true), (c.f.tick0 = c.a.engine.tickNo)),
    actions: () => [
      { label: 'Толкнуть слабо', run: (c) => ((c.f.pushAt = performance.now()), c.a.runScript('Толчок', [{ cmd: 'push_dummy', args: { кого: 'с мышцами', сила: 'слабо' } }])) },
      { label: 'Толкнуть сильно', run: (c) => ((c.f.pushAt = performance.now()), c.a.runScript('Толчок', [{ cmd: 'push_dummy', args: { кого: 'с мышцами', сила: 'сильно' } }])), alt: true },
      { label: 'Поднять', run: (c) => (c.a.load(7, 'quarter', 'live'), c.a.rig.cut(CAM.dummies), c.a.view.setLayer('helpers', true), (c.f.pushAt = 0)), alt: true },
    ],
    check: (c) => {
      const d = c.a.bodies.dummies.find((x) => !x.limpOnPush);
      return !!c.f.pushAt && !!d && performance.now() - (c.f.pushAt as number) > 3200 && !d.fallen && d.steps === 0;
    },
    fail: (c) => (c.a.bodies.dummies.find((x) => !x.limpOnPush)?.fallen ? 'Упал. Сильный толчок он пока не держит — шагать, чтобы устоять, мы его ещё не научили. Нажми «Поднять» и толкни слабее.' : null),
    done: () => [{ who: 'тимур', text: 'Устоял! Он чуть качнулся на щиколотках и выпрямился. Это и есть мышцы с целью.' }],
  },
  {
    id: 'tall',
    day: 4,
    counted: true,
    short: 'Посади за руль самого высокого без подгонки',
    from: 'тимур',
    intro: ['Одна запись «сесть за руль» — а люди разные: метр пятьдесят пять и два метра. Что будет?'],
    task: 'Посади высокого за руль без подгонки.',
    stage: 7,
    cam: 'retarget',
    tab: 'console',
    tabNote: 'окно «Консоль»: движок пишет, сколько сантиметров не хватило',
    setup: (c) => c.a.view.setLayer('helpers', true),
    actions: () => [
      { label: 'Сесть без подгонки', run: (c) => ((c.f.off = true), c.a.runScript('Подгонка', [{ cmd: 'play_clip', args: { подгонка: 'выкл' } }])) },
      { label: 'С подгонкой', run: (c) => c.a.runScript('Подгонка', [{ cmd: 'play_clip', args: { подгонка: 'вкл' } }]), alt: true },
    ],
    check: (c) => {
      const R = c.a.bodies.retarget;
      // запись доиграла до конца без подгонки, и голова высокого выше крыши
      return !!c.f.off && !!R && !R.playing && R.t >= 3.9 && !R.retarget && (R.report.find((r) => r.label.startsWith('Высокий'))?.head ?? 0) > 0;
    },
    done: () => [{ who: 'тимур', text: 'Голова в крыше! Вот почему новые игры подгоняют запись под тело. Нажми «С подгонкой» — движок догнёт только руки и спину, и всё сядет.' }],
  },
  // ───────── День 5 ─────────
  {
    id: 'phone',
    day: 5,
    counted: true,
    short: LIGHT ? 'Найди предел своего телефона' : 'Найди предел своего компьютера',
    from: 'олег',
    intro: [LIGHT ? 'Я Олег, продюсер. Вопрос на миллион: на каком телефоне пойдёт наша игра? Проверь на своём.' : 'Я Олег, продюсер. Вопрос на миллион: на каком железе пойдёт наша игра? Начнём с твоего компьютера — проверь.'],
    task: 'Запусти проверку: в квартал по десять будут заходить люди, пока кадр помещается в 33 мс.',
    stage: 8,
    tab: 'limit',
    actions: () => [{ label: LIGHT ? 'Проверить телефон' : 'Проверить компьютер', run: (c) => (c.f.start = true) }],
    check: (c) => c.f.result !== undefined,
    done: (c) => [{ who: 'олег', text: c.f.result ? `${c.f.result} человек. А в больших городах в играх вокруг тебя сотни — нам есть куда расти. Но для «${GAME}» хватит.` : `Даже десяти не потянул? Значит, для «${GAME}» сделаем режим полегче. Так и выглядит предел движка.` }],
  },
  {
    id: 'release',
    day: 5,
    counted: false,
    short: 'Релиз',
    from: 'шеф',
    intro: ['Ну что. Неделю назад у нас не было ничего. Теперь есть свой движок. Нажимай.'],
    task: 'Выпусти игру.',
    stage: 8,
    tab: 'systems',
    actions: () => [{ label: 'Выпустить игру', run: (c) => (c.f.release = true) }],
    check: (c) => !!c.f.release,
    done: () => [],
  },
];

/** конец каждого дня — слово шефа */
export const DAY_END: Record<number, string> = {
  1: 'Неплохо для первого дня. Завтра Лиза принесёт миссию.',
  2: 'Миссия ездит. Завтра день звука — Гоша уже настраивает колонки.',
  3: 'Город звучит. Завтра свет и тела — Вера и Тимур спорят, кто первый.',
  4: 'Завтра релиз. Олег уже нервничает.',
};

/** первое сообщение — перекличка с началом видео */
export const OPENING: Msg[] = [
  { who: 'шеф', text: 'Доброе утро! Плохие новости: нашу старую основу, на которой мы делали игры, купили конкуренты. Пользоваться ей больше нельзя.' },
  { who: 'шеф', text: 'Нам нужен свой движок. Черновик уже есть — называется «ЧЕРТЁЖ». Разберись, как он устроен. У тебя неделя.' },
];

/** точки камеры, которые нужны тикетам */
import { CAM_POINTS } from '../director/camera';
export const CAM = CAM_POINTS;

export function nameNumber(name: string) {
  return groupDigits(jenkins(name.trim().toLowerCase()));
}

/** ехать за машиной, когда она в пути */
export const FOLLOW_OFFSET = new THREE.Vector3(-7, 4.2, 8);

/** если человек долго ничего не делает — коллега пишет сам (не больше двух раз за тикет) */
export const NUDGES: Record<string, string[]> = {
  ball: ['Обед через пять минут, а мяч лежит 🙂 Жми «Подать мяч».', 'Шеф ждёт. Одна кнопка — «Подать мяч».'],
  car: ['Машина сама не приедет. Нажми «Поставь машину» и смотри в окно «Системы»: приказ побежит по блокам.'],
  disk: ['Подсказка: в таблице «движок» поставь диск самым медленным, а потом снова «Поставь купе».', 'Чем меньше число у диска, тем дольше грузится купе и тем чаще скрипт спрашивает «готово?».'],
  kitten: ['Котёнок весит килограмма четыре. Поставь седану такую массу и жми «Седан — в купе».'],
  name: ['Впиши любое имя — своё, кота, шефа. Движку всё равно, он любит только числа.'],
  mission: ['Читай кубики сверху вниз — в таком порядке движок их и выполнит. Стрелками ↑↓ двигай их местами.', 'Сначала все садятся, потом машина едет к витрине, и только потом стекло бьётся.'],
  angry: ['Я жду рёва! Кнопка «Погазовать злым мотором». Звук включится, если коснуться экрана.'],
  noangry: ['Злой мотор — это кубик «Поставь машине мотор». Крестик справа — и запускай.'],
  dog: ['Лай отсекает таблица «мир»: собак в ней нет. Добавь их во дворы кнопкой «+ собаки».', 'Звук есть, заявка есть, а пропуска нет. Пропуск — строчка в таблице «мир».'],
  silent: ['Серые столбики в окне «Звук» — это звуки, которые движок держит, но в колонки не пускает. Нажми на любой.'],
  sign: ['Громкость считается там, где камера. Подведи её к вывеске — кнопка «Камеру к вывеске».', 'Ветер дует порывами. Подожди пару секунд у вывески.'],
  radio: ['Жми «Позвонить напарнику» и смотри на дорожки музыки: одна уйдёт вниз, другая подменит её.'],
  reflect: ['Лучи — это дорого, но красиво. Жми кнопку, а потом посмотри на дверь.'],
  fog: ['Выключи туман — и посмотри вдаль. Там есть секрет.'],
  owl: ['Днём сова спит. Переведи погоду на ночь и прислушайся.'],
  push: ['Толкни слабо — пусть мышцы покажут, на что способны.', 'Если упал — жми «Поднять» и толкни ещё раз, слабее.'],
  tall: ['Посади высокого без подгонки и смотри на крышу машины.'],
  phone: ['Жми «Проверить телефон» — это полминуты, и все узнают, сколько людей он потянет.'],
  release: ['Все ждут. Нажимай «Выпустить игру» 🎉'],
};
