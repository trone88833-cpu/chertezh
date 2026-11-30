// Консоль — журнал движка: что сделал каждый цех и в каком такте. Строки пишут сами цеха.
import type { Engine } from '../core/engine';
import { h } from './dom';

export class ConsoleView {
  private list: HTMLElement;
  private pending: HTMLElement[] = [];
  private max = 600;
  constructor(
    parent: HTMLElement,
    private engine: Engine,
  ) {
    this.list = h('div', 'console');
    parent.appendChild(this.list);
    engine.on((ev) => {
      if (ev.type === 'log') this.add(ev.text, ev.level ?? 'info');
    });
  }

  add(text: string, level: 'info' | 'ok' | 'warn' | 'err' = 'info') {
    const row = h('div', `ln ${level}`);
    const t = h('span', 't', `такт ${String(this.engine.tickNo).padStart(6, '0')}`);
    const m = h('span', 'm');
    m.textContent = text;
    row.append(t, m);
    this.pending.push(row);
  }

  clear() {
    this.list.innerHTML = '';
    this.pending = [];
  }

  /** строки добавляем пачкой раз в кадр */
  flush() {
    if (!this.pending.length) return;
    const atBottom = this.list.scrollTop + this.list.clientHeight >= this.list.scrollHeight - 30;
    for (const r of this.pending) this.list.appendChild(r);
    this.pending = [];
    while (this.list.childElementCount > this.max) this.list.firstElementChild!.remove();
    if (atBottom) this.list.scrollTop = this.list.scrollHeight;
  }
}
