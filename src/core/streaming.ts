// Загрузчик, диск и память — подгрузка мира по ходу игры (docs/карта/загрузчик.md). Модели не лежат в памяти заранее:
// игра просит «загрузи», загрузчик ставит заявку в очередь и каждый такт дочитывает с диска кусок
// файла в ячейки памяти. Файл разрезан на две части, как ресурсы больших игр: для памяти процессора
// (описание) и для памяти видеокарты (вершины и индексы); адреса 0x50000000 и 0x60000000 — для наглядности.
// Наш диск нарочно медленный (скорость — в таблице «Движок»), чтобы загрузку было видно.
import { TICK } from '../config';
import type { Engine, TickSystem } from './engine';
import type { Tables } from './data';

export type DiskFile = { name: string; kind: string; sys: number; gfx: number };
export type Pool = 'sys' | 'gfx';
export const POOL_BASE: Record<Pool, number> = { sys: 0x50000000, gfx: 0x60000000 };
export const POOL_RU: Record<Pool, string> = { sys: 'процессор', gfx: 'видеокарта' };

export class Disk {
  files: DiskFile[] = [];
  add(f: DiskFile) {
    if (!this.files.find((x) => x.name === f.name)) this.files.push(f);
  }
  get(name: string) {
    return this.files.find((f) => f.name === name) ?? null;
  }
}

export type MemBlock = { file: string; pool: Pool; start: number; cells: number; bytes: number; filled: number };

export class Memory {
  readonly cells = 128;
  blocks: MemBlock[] = [];
  constructor(private tables: Tables) {}
  get cellBytes() {
    return this.tables.движок.ячейка_памяти_кб * 1024;
  }
  reset() {
    this.blocks = [];
  }
  /** первое свободное место подряд */
  alloc(file: string, pool: Pool, bytes: number): MemBlock | null {
    const need = Math.max(1, Math.ceil(bytes / this.cellBytes));
    const used = this.blocks.filter((b) => b.pool === pool).sort((a, b) => a.start - b.start);
    let at = 0;
    for (const b of used) {
      if (b.start - at >= need) break;
      at = b.start + b.cells;
    }
    if (at + need > this.cells) return null;
    const blk = { file, pool, start: at, cells: need, bytes, filled: 0 };
    this.blocks.push(blk);
    return blk;
  }
  used(pool: Pool) {
    return this.blocks.filter((b) => b.pool === pool).reduce((s, b) => s + b.cells, 0);
  }
}

export type Request = { file: DiskFile; read: number; state: 'queued' | 'reading' | 'done'; startTick: number; doneTick: number; sys: MemBlock | null; gfx: MemBlock | null };

export class Loader implements TickSystem {
  readonly ws = 'loader' as const;
  readonly phase = 'loader' as const;
  queue: Request[] = [];
  done: Request[] = [];
  readonly loaded = new Set<string>();
  /** что сейчас читается — для окна «Загрузка и память» */
  current: Request | null = null;
  constructor(
    readonly disk: Disk,
    readonly memory: Memory,
    private tables: Tables,
  ) {}

  reset() {
    this.queue = [];
    this.done = [];
    this.loaded.clear();
    this.current = null;
    this.memory.reset();
  }

  isLoaded(name: string) {
    return this.loaded.has(name);
  }
  progress(name: string) {
    const r = this.queue.find((q) => q.file.name === name);
    if (!r) return this.loaded.has(name) ? 1 : 0;
    return r.read / (r.file.sys + r.file.gfx);
  }

  /** Заявка от исполнителя. Возвращает false, если файла нет на диске. */
  request(e: Engine, name: string): boolean {
    if (this.loaded.has(name) || this.queue.find((q) => q.file.name === name)) return true;
    const f = this.disk.get(name);
    if (!f) {
      e.emit({ type: 'log', text: `Загрузчик: файла «${name}» нет на диске`, level: 'err', ws: 'loader' });
      return false;
    }
    this.queue.push({ file: f, read: 0, state: 'queued', startTick: e.tickNo, doneTick: 0, sys: null, gfx: null });
    e.emit({ type: 'log', text: `Загрузчик: заявка «${f.name}» — ${kb(f.sys)} для процессора + ${kb(f.gfx)} для видеокарты, в очереди ${this.queue.length}`, ws: 'loader' });
    return true;
  }

  /** Положить файл в память сразу (данные, загруженные заранее вместе с уровнем). */
  preload(e: Engine, name: string) {
    const f = this.disk.get(name);
    if (!f || this.loaded.has(name)) return;
    const sys = this.memory.alloc(f.name, 'sys', f.sys);
    const gfx = this.memory.alloc(f.name, 'gfx', f.gfx);
    if (sys) sys.filled = f.sys;
    if (gfx) gfx.filled = f.gfx;
    this.loaded.add(name);
    this.done.unshift({ file: f, read: f.sys + f.gfx, state: 'done', startTick: e.tickNo, doneTick: e.tickNo, sys, gfx });
  }

  tick(e: Engine) {
    let budget = this.tables.движок.скорость_диска_кб * 1024 * TICK;
    this.current = null;
    while (budget > 0 && this.queue.length) {
      const r = this.queue[0];
      this.current = r;
      if (r.state === 'queued') {
        r.sys = this.memory.alloc(r.file.name, 'sys', r.file.sys);
        r.gfx = this.memory.alloc(r.file.name, 'gfx', r.file.gfx);
        if (!r.sys || !r.gfx) {
          e.emit({ type: 'log', text: `Загрузчик: не хватает памяти для «${r.file.name}»`, level: 'err', ws: 'loader' });
          this.queue.shift();
          continue;
        }
        r.state = 'reading';
        e.emit({ type: 'log', text: `Загрузчик: читаю «${r.file.name}» с диска → ячейки ${hex(POOL_BASE.sys + r.sys.start * this.memory.cellBytes)} и ${hex(POOL_BASE.gfx + r.gfx.start * this.memory.cellBytes)}`, ws: 'loader' });
        e.emit({ type: 'pulse', from: 'loader', to: 'disk', kind: 'command', dur: 0.3 });
      }
      const total = r.file.sys + r.file.gfx;
      const take = Math.min(budget, total - r.read);
      r.read += take;
      budget -= take;
      r.sys!.filled = Math.min(r.file.sys, r.read);
      r.gfx!.filled = Math.max(0, r.read - r.file.sys);
      e.emit({ type: 'pulse', from: 'disk', to: 'loader', kind: 'reply', dur: 0.28 });
      e.emit({ type: 'pulse', from: 'loader', to: 'memory', kind: 'reply', dur: 0.32 });
      if (r.read >= total) {
        r.state = 'done';
        r.doneTick = e.tickNo;
        this.queue.shift();
        this.done.unshift(r);
        this.done.length = Math.min(this.done.length, 8);
        this.loaded.add(r.file.name);
        e.emit({ type: 'log', text: `Загрузчик: «${r.file.name}» загружен за ${r.doneTick - r.startTick + 1} тактов`, level: 'ok', ws: 'loader' });
      }
    }
  }
}

export const kb = (b: number) => (b < 1024 ? `${b} Б` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0).replace('.', ',')} КБ`);
export const hex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');
