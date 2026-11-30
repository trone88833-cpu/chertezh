// Всё, что меняется «в одном месте»: имя движка, цвета интерфейса, такт, список цехов и этапов.

/** Имя движка. Задаётся здесь и меняется везде сразу (интерфейс, заголовок, записи). */
export const ENGINE_NAME = 'ЧЕРТЁЖ';
export const ENGINE_NAME_NOTE = '';

/** Такт исполнителя: 30 раз в секунду, как кадр больших игр на консоли (33,3 мс). */
export const TICK_HZ = 30;
export const TICK = 1 / TICK_HZ;
export const FRAME_BUDGET_MS = 1000 / TICK_HZ;

/**
 * Цвета инструментов редактора — спокойная тёмно-серая тема, как у рабочих движков.
 * Акцент выполнения (что сейчас работает) — оранжевый; выделение — синий; ошибка — красный.
 */
export const UI = {
  bg: '#16181c',
  panel: '#1e2126',
  panel2: '#252930',
  line: '#30353d',
  text: '#d6d9de',
  dim: '#8a919b',
  faint: '#5b626c',
  exec: '#f0a43a', // выполняется сейчас (импульс, блок скрипта)
  select: '#4c9bff', // выделение
  ok: '#5cc98a', // готово, загружено
  err: '#e5534b', // ошибка, нет цеха
  node: '#2b3038', // фон узла в окне «Системы»
} as const;

/** Цвета цехов на профайлере и в окне «Системы» — различимые, но не кричащие. */
export const PHASE_COLORS = {
  scripts: '#e0a64a',
  loader: '#b98ce0',
  physics: '#4fb3d9',
  anim: '#6fcf8e',
  sound: '#d9739a',
  render: '#8fa3c7',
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
  exec: { title: 'Исполнитель', stage: 0, sub: '30 тактов в секунду' },
  render: { title: 'Кадр', stage: 0, sub: 'рисует мир' },
  physics: { title: 'Физика', stage: 1, sub: 'тела и столкновения' },
  script: { title: 'Скрипты', stage: 2, sub: 'приказы из кубиков' },
  hash: { title: 'Имена → числа', stage: 2, sub: 'формула Дженкинса' },
  tables: { title: 'Таблицы', stage: 2, sub: 'данные игры' },
  loader: { title: 'Загрузчик', stage: 2, sub: 'достаёт с диска' },
  disk: { title: 'Диск', stage: 2, sub: 'файлы игры' },
  memory: { title: 'Память', stage: 2, sub: 'процессор · видеокарта' },
  anim: { title: 'Анимация', stage: 3, sub: 'позы, кости, записи' },
  sound: { title: 'Звук', stage: 4, sub: 'звуковой цех' },
  bodies: { title: 'Тела', stage: 7, sub: 'мышцы и подгонка' },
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
export const MAX_BUILT_STAGE = 8;

/** Лёгкий режим для телефона (и Telegram): меньше точек на экране, меньше звуков, без лучей и пруда. ?light=1 — включить на ПК. */
export const LIGHT = typeof location !== 'undefined' && (new URLSearchParams(location.search).get('light') === '1' || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches));

export const FONT_UI = '"Inter", system-ui, sans-serif';
export const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';
