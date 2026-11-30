// Панель «Таблицы»: данные игры, которые можно менять прямо в редакторе. У каждой строки видно
// число её имени — по нему движок и ищет строку. Последняя найденная строка подсвечена.
import type { Tables, TableName } from '../core/data';
import { groupDigits, jenkins } from '../core/hash';
import { button, h } from './dom';

type Col = { key: string; label: string; type: 'text' | 'number' | 'color' | 'ro'; step?: number };
const COLS: Record<Exclude<TableName, 'движок'>, Col[]> = {
  машины: [
    { key: 'имя', label: 'имя', type: 'ro' },
    { key: 'масса', label: 'масса, кг', type: 'number', step: 100 },
    { key: 'разгон', label: 'разгон, м/с²', type: 'number', step: 0.1 },
    { key: 'сцепление', label: 'сцепление', type: 'number', step: 0.1 },
    { key: 'модель', label: 'модель', type: 'ro' },
    { key: 'мотор', label: 'звук мотора', type: 'text' },
    { key: 'цвет', label: 'цвет', type: 'color' },
  ],
  места: [
    { key: 'имя', label: 'имя', type: 'ro' },
    { key: 'x', label: 'x, м', type: 'number', step: 1 },
    { key: 'z', label: 'z, м', type: 'number', step: 1 },
    { key: 'курс', label: 'курс, °', type: 'number', step: 15 },
  ],
  люди: [
    { key: 'имя', label: 'имя', type: 'ro' },
    { key: 'рост', label: 'рост, м', type: 'number', step: 0.01 },
    { key: 'модель', label: 'модель', type: 'ro' },
  ],
};

export class TablesPanel {
  private tabsEl: HTMLElement;
  private body: HTMLElement;
  tab: TableName = 'машины';
  /** подсветка найденной строки: таблица и индекс */
  hit: { table: TableName; index: number; at: number } | null = null;
  private sig = '';
  onChange: ((table: TableName, row: number, key: string) => void) | null = null;

  constructor(
    parent: HTMLElement,
    private tables: Tables,
  ) {
    parent.innerHTML = '';
    this.tabsEl = h('div', 'tt-tabs');
    this.body = h('div', 'tt-body');
    parent.append(this.tabsEl, this.body);
    for (const t of ['машины', 'места', 'люди', 'движок'] as TableName[]) {
      const b = button(t, '', 'tt-tab');
      b.onclick = () => {
        this.tab = t;
        this.sig = '';
      };
      this.tabsEl.appendChild(b);
    }
  }

  render() {
    const now = performance.now();
    const hitOn = this.hit && now - this.hit.at < 2500 ? this.hit : null;
    const sig = `${this.tab}|${this.tables.version}|${hitOn ? hitOn.table + hitOn.index : ''}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.tabsEl.querySelectorAll('.tt-tab').forEach((b) => b.classList.toggle('on', b.textContent === this.tab));
    this.body.innerHTML = '';
    if (this.tab === 'движок') {
      const t = this.tables.движок;
      const rows: [keyof typeof t, string, number][] = [
        ['скорость_диска_кб', 'скорость диска, КБ/с (нарочно медленно)', 50],
        ['ячейка_памяти_кб', 'ячейка памяти, КБ', 1],
      ];
      for (const [k, label, step] of rows) {
        const r = h('div', 'prop');
        const a = h('span', 'k', label);
        const inp = h('input', 'ti') as HTMLInputElement;
        inp.type = 'number';
        inp.step = String(step);
        inp.value = String(t[k]);
        inp.onchange = () => {
          t[k] = Math.max(step, Number(inp.value) || step);
          this.tables.touch();
          this.onChange?.('движок', 0, k);
        };
        r.append(a, inp);
        this.body.appendChild(r);
      }
      return;
    }
    const cols = COLS[this.tab];
    const rows = this.tables[this.tab] as unknown as Record<string, string | number>[];
    const table = h('table', 'tt');
    const thead = h('tr');
    thead.appendChild(h('th', '', 'число имени'));
    for (const c of cols) thead.appendChild(h('th', '', c.label));
    table.appendChild(thead);
    rows.forEach((row, i) => {
      const tr = h('tr', hitOn && hitOn.table === this.tab && hitOn.index === i ? 'hit' : '');
      tr.appendChild(h('td', 'hash', groupDigits(jenkins(String(row.имя)))));
      for (const c of cols) {
        const td = h('td');
        if (c.type === 'ro') td.textContent = String(row[c.key]);
        else {
          const inp = h('input', 'ti') as HTMLInputElement;
          inp.type = c.type === 'number' ? 'number' : c.type === 'color' ? 'color' : 'text';
          if (c.step) inp.step = String(c.step);
          inp.value = String(row[c.key]);
          inp.onchange = () => {
            row[c.key] = c.type === 'number' ? Number(inp.value) : inp.value;
            this.tables.touch();
            this.onChange?.(this.tab, i, c.key);
          };
          td.appendChild(inp);
        }
        tr.appendChild(td);
      }
      table.appendChild(tr);
    });
    this.body.appendChild(table);
  }
}
