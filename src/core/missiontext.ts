// Миссия текстом: те же кубики, записанные строками —
//   поставь_машину("седан", "у дома")
//   подожди("1")
// Кубики и текст — два вида одной миссии: текст → кубики → текст даёт то же самое.
//
// Безопасность. Миссии приходят от незнакомых людей по ссылкам и из папки missions/, поэтому текст
// НЕ выполняется как код: никакого eval, Function, import. Свой маленький разборщик читает только
// вызовы разрешённых приказов (список — COMMANDS) со строками-значениями из списка вариантов приказа.
// Всё остальное — ошибка с номером строки и места, по-русски.
import { COMMANDS } from './commands';
import type { CommandDef } from './script';

export type MissionCube = { cmd: string; args: Record<string, string> };
export type MissionError = { line: number; col: number; text: string };
export type MissionMeta = Record<string, string>;
export type ParsedMission = { cubes: MissionCube[]; errors: MissionError[]; meta: MissionMeta; name: string | null };

/** имена приказов в тексте; у своего приказа — поле text в описании (см. docs/как-добавить-приказ.md) */
const TEXT_NAMES: Record<string, string> = {
  spawn_car: 'поставь_машину',
  drive_to: 'веди_машину',
  wait: 'подожди',
  load_pose: 'загрузи_позу',
  seat_peds: 'посади',
  give_item: 'дай_предмет',
  engine_sound: 'поставь_мотор',
  audio_scene: 'звуковая_сцена',
  drive_window: 'веди_к_витрине',
  play_destruction: 'проиграй_разрушение',
  portal_broken: 'окно_разбито',
  shake: 'тряхни_экран',
  rev_engine: 'погазуй',
  music_event: 'музыка',
  phone_call: 'позвони',
  wait_talk: 'жди_разговор',
  clap: 'хлопни',
  push_dummy: 'толкни',
  play_clip: 'сядь_за_руль',
  crowd_until_limit: 'толпа_до_предела',
};

/** предел длины — миссия должна влезать в ссылку и не вешать разборщик */
export const MAX_TEXT = 8000;
export const MAX_LINES_CUBES = 60;

export function textName(def: CommandDef): string {
  return (def as CommandDef & { text?: string }).text ?? TEXT_NAMES[def.id] ?? def.id;
}
function byText(): Map<string, CommandDef> {
  const m = new Map<string, CommandDef>();
  for (const d of Object.values(COMMANDS)) m.set(textName(d), d);
  return m;
}

const q = (s: string) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

/** кубики → текст */
export function missionToText(cubes: MissionCube[], name?: string): string {
  const out: string[] = [];
  if (name) out.push(`миссия ${q(name)}`, '');
  for (const c of cubes) {
    const def = COMMANDS[c.cmd];
    if (!def) {
      out.push(`// неизвестный приказ «${c.cmd}» пропущен`);
      continue;
    }
    out.push(`${textName(def)}(${def.args.map((a) => q(c.args[a.key] ?? '')).join(', ')})`);
  }
  return out.join('\n') + '\n';
}

// ── разбор ──────────────────────────────────────────────────────────────────────────────────────
type Tok = { t: 'name' | 'str' | 'p' | 'eol'; v: string; line: number; col: number };
const NAME0 = /[A-Za-zА-Яа-яЁё_]/;
const NAMEN = /[A-Za-zА-Яа-яЁё_0-9]/;

function lex(src: string, errors: MissionError[], meta: MissionMeta): Tok[] {
  const toks: Tok[] = [];
  let line = 1,
    col = 1,
    i = 0;
  let seenCode = false;
  const err = (text: string) => errors.push({ line, col, text });
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      toks.push({ t: 'eol', v: '', line, col });
      line++;
      col = 1;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }
    // комментарий до конца строки: // или #. В шапке файла «// ключ: значение» — описание миссии
    if ((ch === '/' && src[i + 1] === '/') || ch === '#') {
      let j = i;
      while (j < src.length && src[j] !== '\n') j++;
      const body = src.slice(i + (ch === '#' ? 1 : 2), j).trim();
      const m = /^([А-Яа-яЁёA-Za-z_ ]{2,20}):\s*(.+)$/.exec(body);
      if (m && !seenCode) meta[m[1].trim().toLowerCase()] = m[2].trim();
      col += j - i;
      i = j;
      continue;
    }
    if (ch === '"' || ch === '«') {
      const close = ch === '"' ? '"' : '»';
      const l0 = line,
        c0 = col;
      let j = i + 1,
        v = '';
      while (j < src.length && src[j] !== close && src[j] !== '\n') {
        if (src[j] === '\\' && close === '"' && j + 1 < src.length && src[j + 1] !== '\n') {
          v += src[j + 1];
          j += 2;
        } else v += src[j++];
      }
      if (src[j] !== close) {
        errors.push({ line: l0, col: c0, text: `строка не закрыта: нет ${close === '"' ? 'второй кавычки "' : 'закрывающей »'}` });
        col += j - i;
        i = j;
        continue;
      }
      toks.push({ t: 'str', v, line: l0, col: c0 });
      seenCode = true;
      col += j + 1 - i;
      i = j + 1;
      continue;
    }
    if ('(),:='.includes(ch)) {
      toks.push({ t: 'p', v: ch, line, col });
      i++;
      col++;
      continue;
    }
    if (NAME0.test(ch)) {
      let j = i;
      while (j < src.length && NAMEN.test(src[j])) j++;
      toks.push({ t: 'name', v: src.slice(i, j), line, col });
      seenCode = true;
      col += j - i;
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      // число без кавычек — тоже значение: подожди(1)
      let j = i;
      while (j < src.length && /[0-9,.]/.test(src[j])) j++;
      toks.push({ t: 'str', v: src.slice(i, j), line, col });
      col += j - i;
      i = j;
      continue;
    }
    err(`непонятный знак «${ch}»: в миссии бывают только приказы вида имя("значение", "значение")`);
    i++;
    col++;
  }
  toks.push({ t: 'eol', v: '', line, col });
  return toks;
}

/** расстояние Левенштейна — чтобы подсказать «может, вы имели в виду…» */
function dist(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function closest(word: string, list: string[]) {
  let best = '',
    bd = Infinity;
  for (const w of list) {
    const k = dist(word.toLowerCase(), w.toLowerCase());
    if (k < bd) ((bd = k), (best = w));
  }
  return bd <= Math.max(2, Math.floor(word.length / 3)) ? best : '';
}

/** текст → кубики (+ ошибки). maxStage — приказы старше этапа считаются ещё не построенными */
export function textToMission(src: string, maxStage = 99): ParsedMission {
  const errors: MissionError[] = [];
  const meta: MissionMeta = {};
  const cubes: MissionCube[] = [];
  let name: string | null = null;
  if (src.length > MAX_TEXT) return { cubes, meta, name, errors: [{ line: 1, col: 1, text: `миссия длиннее ${MAX_TEXT} знаков — так много не нужно` }] };
  const toks = lex(src, errors, meta);
  const cmds = byText();
  let k = 0;
  const peek = () => toks[k];
  const skipLine = () => {
    while (toks[k] && toks[k].t !== 'eol') k++;
  };
  while (k < toks.length) {
    const t = peek();
    if (t.t === 'eol') {
      k++;
      continue;
    }
    if (t.t !== 'name') {
      errors.push({ line: t.line, col: t.col, text: `строка должна начинаться с имени приказа, а здесь «${t.v}»` });
      skipLine();
      continue;
    }
    // «миссия "Название"» — имя миссии
    if (t.v === 'миссия' && toks[k + 1]?.t === 'str') {
      name = toks[k + 1].v.trim().slice(0, 60) || null;
      k += 2;
      if (peek().t !== 'eol') errors.push({ line: peek().line, col: peek().col, text: 'после имени миссии на этой строке ничего не нужно' });
      skipLine();
      continue;
    }
    const def = cmds.get(t.v);
    if (!def) {
      const hint = closest(t.v, [...cmds.keys()]);
      errors.push({ line: t.line, col: t.col, text: `нет приказа «${t.v}»${hint ? `. Может быть, «${hint}»?` : '. Список приказов — в docs/миссии-текстом.md'}` });
      skipLine();
      continue;
    }
    if (def.stage > maxStage) {
      errors.push({ line: t.line, col: t.col, text: `приказ «${t.v}» появится на этапе ${def.stage}, а сейчас этап ${maxStage}` });
      skipLine();
      continue;
    }
    k++;
    if (peek().v !== '(') {
      errors.push({ line: t.line, col: t.col + t.v.length, text: `после «${t.v}» нужна скобка: ${t.v}(${def.args.map((a) => `"${a.label}"`).join(', ')})` });
      skipLine();
      continue;
    }
    k++;
    // значения: по порядку или «ключ: "значение"»
    const vals: { key?: string; v: string; line: number; col: number }[] = [];
    let bad = false;
    while (peek().v !== ')' && peek().t !== 'eol') {
      let key: string | undefined;
      if (peek().t === 'name' && (toks[k + 1]?.v === ':' || toks[k + 1]?.v === '=')) {
        key = peek().v;
        k += 2;
      }
      const v = peek();
      if (v.t !== 'str') {
        errors.push({ line: v.line, col: v.col, text: v.t === 'name' ? `значение пишется в кавычках: "${v.v}"` : `здесь ждал значение в кавычках, а встретил «${v.v || 'конец строки'}»` });
        bad = true;
        break;
      }
      vals.push({ key, v: v.v, line: v.line, col: v.col });
      k++;
      if (peek().v === ',') k++;
      else if (peek().t === 'eol') break; // ниже скажем «не закрыта скобка»
      else if (peek().v !== ')') {
        errors.push({ line: peek().line, col: peek().col, text: 'между значениями нужна запятая' });
        bad = true;
        break;
      }
    }
    if (!bad && peek().v !== ')') {
      errors.push({ line: peek().line, col: peek().col, text: `не закрыта скобка у «${t.v}»` });
      bad = true;
    }
    if (bad) {
      skipLine();
      continue;
    }
    k++;
    if (peek().t !== 'eol') errors.push({ line: peek().line, col: peek().col, text: 'на строке — один приказ; остальное перенесите на новую строку' });
    skipLine();
    // проверка значений по списку вариантов приказа
    const args: Record<string, string> = {};
    let pos = 0;
    let ok = true;
    for (const v of vals) {
      const a = v.key ? def.args.find((x) => x.key === v.key || x.label === v.key) : def.args[pos++];
      if (!a) {
        errors.push({ line: v.line, col: v.col, text: v.key ? `у «${t.v}» нет значения «${v.key}»; есть: ${def.args.map((x) => x.key).join(', ') || 'ничего'}` : `у «${t.v}» ${def.args.length ? `только ${def.args.length} ${def.args.length === 1 ? 'значение' : 'значения'}` : 'нет значений'}` });
        ok = false;
        continue;
      }
      const opts = a.options();
      const val = opts.find((o) => o.toLowerCase() === v.v.trim().toLowerCase());
      if (!val) {
        const hint = closest(v.v, opts);
        errors.push({ line: v.line, col: v.col, text: `«${v.v}» не подходит для «${a.label}»${hint ? `. Может быть, «${hint}»?` : ''} Можно: ${opts.map((o) => `«${o}»`).join(', ')}` });
        ok = false;
        continue;
      }
      args[a.key] = val;
    }
    for (const a of def.args) if (!(a.key in args) && ok) args[a.key] = a.options()[0] ?? '';
    if (ok) {
      if (cubes.length >= MAX_LINES_CUBES) {
        errors.push({ line: t.line, col: t.col, text: `в миссии больше ${MAX_LINES_CUBES} приказов — столько не влезет в ссылку` });
        break;
      }
      cubes.push({ cmd: def.id, args });
    }
  }
  return { cubes, errors, meta, name };
}

/** справка: все приказы текстом — для docs и подсказки в редакторе */
export function commandList(maxStage = 99) {
  return Object.values(COMMANDS)
    .filter((d) => d.stage <= maxStage)
    .map((d) => ({ name: textName(d), title: d.title, stage: d.stage, args: d.args.map((a) => ({ key: a.key, label: a.label, options: a.options() })) }));
}
