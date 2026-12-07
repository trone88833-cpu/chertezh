// Панель «Скрипт»: кубики-приказы. Выполняемый кубик подсвечен, под ним видно, чего он ждёт.
// Кубики добавляются, удаляются, переставляются; аргументы выбираются из таблиц.
import { UI } from '../config';
import { COMMANDS, PRESETS, type Preset } from '../core/commands';
import type { Script, ScriptRunner } from '../core/script';
import { missionToText, textToMission, type MissionError } from '../core/missiontext';
import { button, h, select } from './dom';

export type Draft = { cmd: string; args: Record<string, string> }[];

export class ScriptPanel {
  private list: HTMLElement;
  private presetSel: HTMLSelectElement;
  private addSel: HTMLSelectElement;
  draft: Draft = [];
  name = 'миссия';
  private sig = '';
  stage = 0;
  onRun: (() => void) | null = null;
  onStop: (() => void) | null = null;
  onReset: (() => void) | null = null;
  /** вид миссии: кубики или текст (docs/миссии-текстом.md) — одно и то же, переключается без потерь */
  mode: 'cubes' | 'text' = 'cubes';
  private textBox: HTMLElement;
  private area: HTMLTextAreaElement;
  private errBox: HTMLElement;
  private addBox: HTMLElement;
  private modeBtn: HTMLButtonElement;
  private codeBtn: HTMLButtonElement;
  /** показывать строчку кода под кубиками */
  showCode = true;
  private typing = 0;

  constructor(
    parent: HTMLElement,
    private runner: ScriptRunner,
  ) {
    parent.innerHTML = '';
    const bar = h('div', 'sp-bar');
    const run = button('▶ Запустить', 'Запустить скрипт в текущем мире', 'btn accent');
    const stop = button('■', 'Остановить скрипт', 'btn icon');
    const reset = button('↺', 'Сбросить мир и память движка', 'btn icon');
    run.onclick = () => {
      // в текстовом виде сначала разбираем текст: с ошибками не запускаем
      if (this.mode === 'text' && !this.applyText()) return;
      this.onRun?.();
    };
    stop.onclick = () => this.onStop?.();
    reset.onclick = () => this.onReset?.();
    this.presetSel = select([['', 'Готовые скрипты…']]);
    this.presetSel.onchange = () => {
      const p = PRESETS.find((x) => x.name === this.presetSel.value);
      if (p) this.load(p);
      this.presetSel.value = '';
    };
    this.modeBtn = button('Текст', 'Показать миссию текстом: поставь_машину("седан", "у дома")', 'btn');
    this.modeBtn.onclick = () => this.setMode(this.mode === 'cubes' ? 'text' : 'cubes');
    // строчка кода под каждым кубиком (за приказом стоит настоящий код); по умолчанию видна
    this.codeBtn = button('Подсказки', 'Подсказка под каждым кубиком — как это делают большие игры: показать или спрятать', 'btn on');
    this.codeBtn.onclick = () => {
      this.showCode = !this.showCode;
      this.codeBtn.classList.toggle('on', this.showCode);
      this.list.closest('.editor')?.classList.toggle('sp-code', this.showCode);
      this.sig = '';
    };
    bar.append(run, stop, reset, this.modeBtn, this.codeBtn, this.presetSel);
    this.list = h('div', 'cubes');
    this.textBox = h('div', 'sp-text');
    this.area = document.createElement('textarea');
    this.area.spellcheck = false;
    this.area.className = 'sp-area';
    this.area.oninput = () => {
      clearTimeout(this.typing);
      this.typing = window.setTimeout(() => this.applyText(), 250);
    };
    this.errBox = h('div', 'sp-errs');
    this.textBox.append(this.area, this.errBox);
    this.textBox.style.display = 'none';
    const add = h('div', 'sp-add');
    this.addSel = select([['', '+ Добавить кубик…']]);
    this.addSel.onchange = () => {
      const def = COMMANDS[this.addSel.value];
      if (def) {
        const args: Record<string, string> = {};
        for (const a of def.args) args[a.key] = a.options()[0] ?? '';
        this.draft.push({ cmd: def.id, args });
        this.sig = '';
      }
      this.addSel.value = '';
    };
    add.appendChild(this.addSel);
    this.addBox = add;
    parent.append(bar, this.list, this.textBox, add);
  }

  /** кубики ⇄ текст. Из текста с ошибками в кубики не переключаемся — ошибки видны под текстом */
  setMode(m: 'cubes' | 'text') {
    if (m === this.mode) return;
    if (m === 'cubes' && !this.applyText()) return;
    this.mode = m;
    if (m === 'text') {
      this.area.value = missionToText(this.draft, this.name);
      this.showErrors([]);
    }
    // в текстовом виде панель скрипта шире — строки приказов не рвутся посередине
    this.list.closest('.editor')?.classList.toggle('sp-wide', m === 'text');
    this.list.style.display = m === 'cubes' ? '' : 'none';
    this.addBox.style.display = m === 'cubes' ? '' : 'none';
    this.textBox.style.display = m === 'text' ? '' : 'none';
    this.modeBtn.textContent = m === 'cubes' ? 'Текст' : 'Кубики';
    this.modeBtn.title = m === 'cubes' ? 'Показать миссию текстом' : 'Показать миссию кубиками';
    this.sig = '';
  }

  /** разобрать текст; без ошибок — он и становится миссией. Возвращает, получилось ли */
  applyText(): boolean {
    if (this.mode !== 'text') return true;
    const r = textToMission(this.area.value, this.stage);
    this.showErrors(r.errors);
    if (r.errors.length) return false;
    this.draft = r.cubes;
    if (r.name) this.name = r.name;
    this.sig = '';
    return true;
  }

  private showErrors(errs: MissionError[]) {
    this.errBox.innerHTML = '';
    this.errBox.classList.toggle('ok', !errs.length);
    if (!errs.length) {
      this.errBox.textContent = this.area.value.trim() ? `✓ приказов: ${textToMission(this.area.value, this.stage).cubes.length}` : 'пусто — напишите приказ, например: поставь_машину("седан", "у дома")';
      return;
    }
    for (const e of errs.slice(0, 8)) {
      const row = h('div', 'sp-err', `<b>строка ${e.line}, место ${e.col}:</b> `);
      row.appendChild(document.createTextNode(e.text));
      // щелчок по ошибке — курсор на это место в тексте
      row.onclick = () => {
        const lines = this.area.value.split(String.fromCharCode(10));
        let at = 0;
        for (let i = 0; i < e.line - 1 && i < lines.length; i++) at += lines[i].length + 1;
        at += Math.max(0, e.col - 1);
        this.area.focus();
        this.area.setSelectionRange(at, Math.min(this.area.value.length, at + 1));
      };
      this.errBox.appendChild(row);
    }
    if (errs.length > 8) this.errBox.appendChild(h('div', 'sp-err', `…и ещё ${errs.length - 8}`));
  }

  setStage(stage: number) {
    this.stage = stage;
    this.presetSel.length = 1;
    for (const p of PRESETS.filter((p) => p.stage <= stage)) this.presetSel.appendChild(new Option(p.name, p.name));
    this.addSel.length = 1;
    for (const c of Object.values(COMMANDS).filter((c) => c.stage <= stage)) this.addSel.appendChild(new Option(c.title, c.id));
    const def = PRESETS.find((p) => p.stage === stage) ?? [...PRESETS].reverse().find((p) => p.stage <= stage);
    if (def) this.load(def);
    else this.draft = [];
    this.sig = '';
  }

  load(p: Preset) {
    this.name = p.name;
    this.draft = p.cubes.map((c) => ({ cmd: c.cmd, args: { ...c.args } }));
    this.sig = '';
    if (this.mode === 'text') {
      this.area.value = missionToText(this.draft, this.name);
      this.showErrors([]);
    }
  }

  private script(): Script | null {
    return this.runner.scripts.find((s) => s.name === this.name) ?? null;
  }

  /** перерисовать, если что-то поменялось (раз в кадр) */
  render() {
    const s = this.script();
    const running = s && s.state === 'running';
    const sig = JSON.stringify(this.draft) + '|' + (s ? s.state + s.pc + s.cubes.map((c) => c.status + c.note).join(',') : '');
    if (sig === this.sig) return;
    this.sig = sig;
    // со строчками кода колонка «Скрипт» на компьютере шире (стиль .sp-code)
    this.list.closest('.editor')?.classList.toggle('sp-code', this.showCode && this.mode === 'cubes');
    if (this.mode === 'text') {
      // в текстовом виде показываем, какой приказ сейчас выполняется
      if (running && s) this.errBox.textContent = `выполняется приказ ${Math.min(s.pc + 1, s.cubes.length)} из ${s.cubes.length}: ${COMMANDS[s.cubes[Math.min(s.pc, s.cubes.length - 1)]?.cmd]?.title ?? ''}`;
      return;
    }
    this.list.innerHTML = '';
    // имя миссии приходит от людей (миссия текстом, ссылка, missions/) — только как текст, не как разметка
    const head = h('div', 'sp-name');
    const nb = h('b');
    nb.textContent = this.name;
    const ns = h('span');
    ns.textContent = ` ${s ? (s.state === 'running' ? '· выполняется' : s.state === 'done' ? '· выполнен' : '') : '· не запущен'}`;
    head.append(nb, ns);
    this.list.appendChild(head);
    this.draft.forEach((c, i) => {
      const def = COMMANDS[c.cmd];
      const live = s && s.cubes.length === this.draft.length ? s.cubes[i] : null;
      const st = live?.status ?? 'idle';
      const row = h('div', `cube st-${st}`);
      row.style.setProperty('--stripe', stripe(def.ws));
      const num = h('span', 'cn', String(i + 1));
      const body = h('div', 'cb');
      const title = h('div', 'ct');
      title.textContent = def.title;
      body.appendChild(title);
      const args = h('div', 'ca');
      for (const a of def.args) {
        const sel = select(a.options().map((o) => [o, o] as [string, string]));
        sel.value = c.args[a.key];
        sel.disabled = !!running;
        sel.title = a.label;
        sel.onchange = () => {
          c.args[a.key] = sel.value;
          this.sig = '';
        };
        args.appendChild(sel);
      }
      body.appendChild(args);
      // строчка кода (или объяснение) под кубиком: подпись — откуда она; текст — только как текст
      let lineBox: HTMLElement | null = null;
      if (this.showCode) {
        const g = typeof def.codeLine === 'function' ? def.codeLine(c.args) : def.codeLine;
        const line = g ?? (def.native ? { label: 'В больших играх:', text: def.native } : null);
        if (line) {
          const box = h('div', 'cline');
          const lb = h('span', 'cline-l');
          lb.textContent = line.label + ' ';
          box.appendChild(lb);
          const tx = h('span', line.code ? 'cline-c' : 'cline-t');
          tx.textContent = line.code ?? line.text ?? '';
          box.appendChild(tx);
          if (line.note) {
            const nt = h('span', 'cline-n');
            nt.textContent = ' — ' + line.note;
            box.appendChild(nt);
          }
          lineBox = box;
        }
      }
      if (live?.note) body.appendChild(h('div', 'cnote', live.note));
      if (st === 'skip') body.appendChild(h('div', 'cnote err', 'цех не построен — приказ некому выполнить'));
      if (st === 'fail') body.appendChild(h('div', 'cnote err', 'приказ не выполнен — подробности в консоли'));
      if (def.native) row.title = 'В больших играх: ' + def.native;
      const tools = h('div', 'ctools');
      if (!running) {
        const up = button('↑', 'Выше', 'mini');
        up.onclick = () => this.move(i, -1);
        const dn = button('↓', 'Ниже', 'mini');
        dn.onclick = () => this.move(i, 1);
        const del = button('×', 'Убрать кубик', 'mini');
        del.onclick = () => {
          this.draft.splice(i, 1);
          this.sig = '';
        };
        tools.append(up, dn, del);
      }
      row.append(num, body, tools);
      if (lineBox) row.appendChild(lineBox); // на всю ширину кубика, под названием и кнопками
      this.list.appendChild(row);
    });
  }

  private move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= this.draft.length) return;
    [this.draft[i], this.draft[j]] = [this.draft[j], this.draft[i]];
    this.sig = '';
  }
}

function stripe(ws: string) {
  switch (ws) {
    case 'physics':
      return '#4fb3d9';
    case 'anim':
      return '#6fcf8e';
    case 'sound':
      return '#d9739a';
    case 'render':
      return '#8fa3c7';
    case 'loader':
      return '#b98ce0';
    default:
      return UI.exec;
  }
}
