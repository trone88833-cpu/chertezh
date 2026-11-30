// Панель «Скрипт»: кубики-приказы. Выполняемый кубик подсвечен, под ним видно, чего он ждёт.
// Кубики добавляются, удаляются, переставляются; аргументы выбираются из таблиц.
import { UI } from '../config';
import { COMMANDS, PRESETS, type Preset } from '../core/commands';
import type { Script, ScriptRunner } from '../core/script';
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

  constructor(
    parent: HTMLElement,
    private runner: ScriptRunner,
  ) {
    parent.innerHTML = '';
    const bar = h('div', 'sp-bar');
    const run = button('▶ Запустить', 'Запустить скрипт в текущем мире', 'btn accent');
    const stop = button('■', 'Остановить скрипт', 'btn icon');
    const reset = button('↺', 'Сбросить мир и память движка', 'btn icon');
    run.onclick = () => this.onRun?.();
    stop.onclick = () => this.onStop?.();
    reset.onclick = () => this.onReset?.();
    this.presetSel = select([['', 'Готовые скрипты…']]);
    this.presetSel.onchange = () => {
      const p = PRESETS.find((x) => x.name === this.presetSel.value);
      if (p) this.load(p);
      this.presetSel.value = '';
    };
    bar.append(run, stop, reset, this.presetSel);
    this.list = h('div', 'cubes');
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
    parent.append(bar, this.list, add);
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
    this.list.innerHTML = '';
    const head = h('div', 'sp-name', `<b>${this.name}</b> <span>${s ? (s.state === 'running' ? '· выполняется' : s.state === 'done' ? '· выполнен' : '') : '· не запущен'}</span>`);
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
