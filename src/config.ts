// Всё, что меняется «в одном месте»: имя движка, палитра, такт, список цехов и этапов.

/** Имя движка. Задаётся здесь и меняется везде сразу (интерфейс, заголовок, записи). */
export const ENGINE_NAME = 'ЧЕРТЁЖ';
export const ENGINE_NAME_NOTE = '';

/** Такт исполнителя: 30 раз в секунду, как кадр больших игр на консоли (33,3 мс). */
export const TICK_HZ = 30;
export const TICK = 1 / TICK_HZ;
export const FRAME_BUDGET_MS = 1000 / TICK_HZ;

/**
 * Палитра чертежа. Один холодный цвет — мир и провода. Один тёплый — активный импульс и
 * выполняемый кубик. Красный — только ошибка и пустой цех. Серый — то, чего ещё нет.
 */
export const PAL = {
  bg: '#03060c', // почти чёрный с синевой
  bg2: '#071426', // низ градиента
  gridMinor: '#0b2238',
  gridMajor: '#123a5c',
  cold: '#5ee1ff', // основной холодный: контуры мира, провода, цеха
  coldDim: '#2b7fa6', // приглушённый холодный: второстепенные линии
  warm: '#ffb23e', // тёплый акцент: импульс, выполняемый кубик
  red: '#ff4458', // ошибка, пустой цех
  grey: '#4a5868', // не построено
  paper: '#e6f6ff', // основной текст
  hint: '#7d97ad', // подписи второго плана
} as const;

export type WorkshopId =
  | 'script'
  | 'exec'
  | 'hash'
  | 'tables'
  | 'loader'
  | 'disk'
  | 'memory'
  | 'physics'
  | 'anim'
  | 'sound'
  | 'render'
  | 'bodies';

/** Цех и этап, на котором он появляется (= глава видео). */
export const WORKSHOPS: Record<WorkshopId, { title: string; stage: number; sub?: string }> = {
  exec: { title: 'ИСПОЛНИТЕЛЬ', stage: 0, sub: '30 тактов в секунду' },
  render: { title: 'КАДР', stage: 0, sub: 'рисует мир' },
  physics: { title: 'ФИЗИКА', stage: 1, sub: 'тела и столкновения' },
  script: { title: 'СКРИПТ', stage: 2, sub: 'приказы из кубиков' },
  hash: { title: 'ИМЕНА → ЧИСЛА', stage: 2, sub: 'формула Дженкинса' },
  tables: { title: 'ТАБЛИЦЫ', stage: 2, sub: 'данные' },
  loader: { title: 'ЗАГРУЗЧИК', stage: 2, sub: 'достаёт с диска' },
  disk: { title: 'ДИСК', stage: 2, sub: 'файлы' },
  memory: { title: 'ПАМЯТЬ', stage: 2, sub: 'процессор · видеокарта' },
  anim: { title: 'АНИМАЦИЯ', stage: 3, sub: 'позы, кости, записи' },
  sound: { title: 'ЗВУК', stage: 4, sub: 'звуковой цех' },
  bodies: { title: 'ТЕЛА', stage: 7, sub: 'мышцы и подгонка' },
};

export const STAGES: { n: number; tag: string; title: string }[] = [
  { n: 0, tag: 'stage-0-osnova', title: 'Каркас' },
  { n: 1, tag: 'stage-1-pingpong', title: 'Стол для пинг-понга' },
  { n: 2, tag: 'stage-2-prikaz', title: 'Игра — это приказы движку' },
  { n: 3, tag: 'stage-3-taran', title: 'Миссия глазами движка' },
  { n: 4, tag: 'stage-4-zvuk', title: 'Звуковой цех' },
  { n: 5, tag: 'stage-5-gorod', title: 'Город и музыка' },
  { n: 6, tag: 'stage-6-kadr', title: 'Кадр за 33 мс' },
  { n: 7, tag: 'stage-7-tela', title: 'Тела' },
  { n: 8, tag: 'stage-8-predel', title: 'Предел' },
];

/** Сколько этапов построено в этой версии кода. Выше — переключатель не пускает. */
export const MAX_BUILT_STAGE = 0;

export const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';
export const FONT_HEAD = '"Unbounded", "JetBrains Mono", sans-serif';
