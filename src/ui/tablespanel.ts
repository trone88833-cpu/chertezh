// Панель «Таблицы»: данные игры, которые можно менять прямо в редакторе. У каждой строки видно
// число её имени — по нему движок и ищет строку. Последняя найденная строка подсвечена.
import { LIFE_CATALOG, type Tables, type TableName } from '../core/data';
import { groupDigits, jenkins } from '../core/hash';
import { button, h } from './dom';

type Col = { key: string; label: string; type: 'text' | 'number' | 'color' | 'ro'; step?: number };
const COLS: Record<Exclude<TableName, 'движок' | 'мир'>, Col[]> = {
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
    for (const t of ['машины', 'места', 'люди', 'мир', 'движок'] as TableName[]) {
      const b = button(t, '', 'tt-tab');
      b.onclick = () => {
        this.tab = t;
        this.sig = '';
      };
      this.tabsEl.appendChild(b);
    }
  }

  /** этап 5: погода и кто живёт в мире */
  private renderWorld() {
    const T = this.tables;
    const w = T.погода;
    const sel = (label: string, key: 'время' | 'дождь', opts: string[]) => {
      const r = h('div', 'prop');
      r.appendChild(h('span', 'k', label));
      const s = h('select', 'ti') as HTMLSelectElement;
      for (const o of opts) s.appendChild(new Option(o, o));
      s.value = w[key];
      s.onchange = () => {
        (w as Record<string, string>)[key] = s.value;
        T.touch();
        this.onChange?.('мир', -1, key);
      };
      r.appendChild(s);
      this.body.appendChild(r);
    };
    sel('время суток', 'время', ['день', 'ночь']);
    sel('дождь', 'дождь', ['нет', 'да']);
    this.body.appendChild(h('div', 'tt-note', 'Кто живёт в мире. Перед каждым звуком фона цех ищет здесь того, кто так звучит.'));
    const hitOn = this.hit && performance.now() - this.hit.at < 2500 && this.hit.table === 'мир' ? this.hit : null;
    const table = h('table', 'tt');
    const head = h('tr');
    for (const c of ['число имени', 'кто', 'звучит', '']) head.appendChild(h('th', '', c));
    table.appendChild(head);
    T.мир.forEach((row, i) => {
      const tr = h('tr', hitOn && hitOn.index === i ? 'hit' : '');
      tr.appendChild(h('td', 'hash', groupDigits(jenkins(row.имя))));
      tr.appendChild(h('td', '', row.имя));
      tr.appendChild(h('td', '', row.звучит));
      const td = h('td');
      const del = button('×', 'Убрать из мира', 'btn icon tiny');
      del.onclick = () => {
        T.мир.splice(i, 1);
        T.touch();
        this.onChange?.('мир', i, 'убрать');
      };
      td.appendChild(del);
      tr.appendChild(td);
      table.appendChild(tr);
    });
    this.body.appendChild(table);
    const missing = LIFE_CATALOG.filter((c) => !T.мир.some((r) => r.имя === c.имя));
    if (missing.length) {
      const add = h('select', 'ti') as HTMLSelectElement;
      add.appendChild(new Option('+ добавить в мир…', ''));
      for (const m of missing) add.appendChild(new Option(m.имя, m.имя));
      add.onchange = () => {
        const c = LIFE_CATALOG.find((x) => x.имя === add.value);
        if (!c) return;
        T.мир.push({ ...c });
        T.touch();
        this.onChange?.('мир', T.мир.length - 1, 'добавить');
      };
      this.body.appendChild(add);
    }
  }

  /** таблица «мир» появляется на этапе 5 */
  setStage(n: number) {
    this.tabsEl.querySelectorAll('.tt-tab').forEach((b) => ((b as HTMLElement).style.display = b.textContent === 'мир' && n < 5 ? 'none' : ''));
    if (n < 5 && this.tab === 'мир') this.tab = 'машины';
    this.sig = '';
  }

  render() {
    const now = performance.now();
    const hitOn = this.hit && now - this.hit.at < 2500 ? this.hit : null;
    const sig = `${this.tab}|${this.tables.version}|${hitOn ? hitOn.table + hitOn.index : ''}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.tabsEl.querySelectorAll('.tt-tab').forEach((b) => b.classList.toggle('on', b.textContent === this.tab));
    this.body.innerHTML = '';
    if (this.tab === 'мир') {
      this.renderWorld();
      return;
    }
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
