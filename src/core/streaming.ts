// Загрузчик, диск и память — подгрузка мира по ходу игры (docs/карта/загрузчик.md). Модели не лежат в памяти заранее:
// игра просит «загрузи», загрузчик ставит заявку в очередь и каждый такт дочитывает с диска кусок
// файла в ячейки памяти. Файл разрезан на две части, как ресурсы больших игр: для памяти процессора
// (описание) и для памяти видеокарты (вершины и индексы); адреса 0x50000000 и 0x60000000 — для наглядности.
// Наш диск нарочно медленный (скорость — в таблице «Движок»), чтобы загрузку было видно.
import { TICK } from '../config';
import type { Engine, TickSystem } from './engine';
import type { Tables } from './data';

/** snd — звуковые записи: их загрузчик кладёт в память звукового цеха (свои ячейки). */
export type DiskFile = { name: string; kind: string; sys: number; gfx: number; snd?: number };
export type Pool = 'sys' | 'gfx' | 'snd';
export const fileBytes = (f: DiskFile) => f.sys + f.gfx + (f.snd ?? 0);
export const POOL_BASE: Record<Pool, number> = { sys: 0x50000000, gfx: 0x60000000, snd: 0x70000000 };
export const POOL_RU: Record<Pool, string> = { sys: 'процессор', gfx: 'видеокарта', snd: 'звук' };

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
  /** у звука своя память: 5 МБ, ячейки те же */
  cellsOf(pool: Pool) {
    return pool === 'snd' ? 1280 : this.cells;
  }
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
    if (at + need > this.cellsOf(pool)) return null;
    const blk = { file, pool, start: at, cells: need, bytes, filled: 0 };
    this.blocks.push(blk);
    return blk;
  }
  used(pool: Pool) {
    return this.blocks.filter((b) => b.pool === pool).reduce((s, b) => s + b.cells, 0);
  }
}

export type Request = { file: DiskFile; read: number; state: 'queued' | 'reading' | 'done'; startTick: number; doneTick: number; sys: MemBlock | null; gfx: MemBlock | null; snd?: MemBlock | null };

export class Loader implements TickSystem {
  readonly ws = 'loader' as const;
  readonly phase = 'loader' as const;
  queue: Request[] = [];
  done: Request[] = [];
  readonly loaded = new Set<string>();
  /** что сейчас читается — для окна «Загрузка и память» */
  current: Request | null = null;
  /** нужен ли файл прямо сейчас (машина в мире, запись играет…) — такие загрузчик не выгружает.
   *  Не задано — не выгружаем ничего. */
  inUse: ((file: string) => boolean) | null = null;
  /** когда файл оказался в памяти — выгружаем сначала самые давние */
  private loadedAt = new Map<string, number>();
  constructor(
    readonly disk: Disk,
    readonly memory: Memory,
    private tables: Tables,
  ) {}

  reset() {
    this.queue = [];
    this.done = [];
    this.loaded.clear();
    this.loadedAt.clear();
    this.current = null;
    this.memory.reset();
  }

  isLoaded(name: string) {
    return this.loaded.has(name);
  }
  progress(name: string) {
    const r = this.queue.find((q) => q.file.name === name);
    if (!r) return this.loaded.has(name) ? 1 : 0;
    return r.read / fileBytes(r.file);
  }

  /** Заявка от исполнителя. Возвращает false, если файла нет на диске. */
  /** выгрузить файл из памяти (чтобы загрузку можно было посмотреть ещё раз) */
  unload(name: string) {
    this.loaded.delete(name);
    this.loadedAt.delete(name);
    this.memory.blocks = this.memory.blocks.filter((b) => b.file !== name);
    this.done = this.done.filter((r) => r.file.name !== name);
  }

  /** Места нет: выгрузить из этой памяти самый давний файл, который сейчас не нужен (так делают
   *  большие движки — в памяти держат то, что нужно рядом с игроком, остальное уступает место). */
  private evictOne(e: Engine, pool: Pool, forFile: string): boolean {
    if (!this.inUse || pool === 'snd') return false;
    const names = [...new Set(this.memory.blocks.filter((b) => b.pool === pool).map((b) => b.file))].filter(
      (n) => n !== forFile && this.loaded.has(n) && !this.queue.some((q) => q.file.name === n) && !this.inUse!(n),
    );
    if (!names.length) return false;
    names.sort((a, b) => (this.loadedAt.get(a) ?? 0) - (this.loadedAt.get(b) ?? 0));
    const n = names[0];
    const cells = this.memory.blocks.filter((b) => b.file === n).reduce((s, b) => s + b.cells, 0);
    this.unload(n);
    e.emit({ type: 'log', text: `Загрузчик: для «${forFile}» нет места (память: ${POOL_RU[pool]}) — выгружаю «${n}», сейчас он не нужен (${cells} яч.)`, level: 'warn', ws: 'loader' });
    e.emit({ type: 'pulse', from: 'loader', to: 'memory', kind: 'command', dur: 0.3 });
    return true;
  }

  /** Найти место под заявку; не хватает — выгрузить ненужное и попробовать ещё. */
  private place(e: Engine, r: Request): boolean {
    for (let tries = 0; tries < 32; tries++) {
      r.sys = r.file.sys ? this.memory.alloc(r.file.name, 'sys', r.file.sys) : null;
      r.gfx = r.file.gfx ? this.memory.alloc(r.file.name, 'gfx', r.file.gfx) : null;
      r.snd = r.file.snd ? this.memory.alloc(r.file.name, 'snd', r.file.snd) : null;
      const miss: Pool | null = r.file.sys && !r.sys ? 'sys' : r.file.gfx && !r.gfx ? 'gfx' : r.file.snd && !r.snd ? 'snd' : null;
      if (!miss) return true;
      // то, что уже заняли под эту заявку, возвращаем — иначе ячейки повиснут занятыми
      this.memory.blocks = this.memory.blocks.filter((b) => b.file !== r.file.name);
      r.sys = r.gfx = r.snd = null;
      if (!this.evictOne(e, miss, r.file.name)) return false;
    }
    return false;
  }

  request(e: Engine, name: string): boolean {
    if (this.loaded.has(name) || this.queue.find((q) => q.file.name === name)) return true;
    const f = this.disk.get(name);
    if (!f) {
      e.emit({ type: 'log', text: `Загрузчик: файла «${name}» нет на диске`, level: 'err', ws: 'loader' });
      return false;
    }
    this.queue.push({ file: f, read: 0, state: 'queued', startTick: e.tickNo, doneTick: 0, sys: null, gfx: null, snd: null });
    const what = f.snd ? `${kb(f.snd)} в память звука` : `${kb(f.sys)} для процессора + ${kb(f.gfx)} для видеокарты`;
    e.emit({ type: 'log', text: `Загрузчик: заявка «${f.name}» — ${what}, в очереди ${this.queue.length}`, ws: 'loader' });
    return true;
  }

  /** Положить файл в память сразу (данные, загруженные заранее вместе с уровнем). */
  preload(e: Engine, name: string) {
    const f = this.disk.get(name);
    if (!f || this.loaded.has(name)) return;
    const sys = f.sys ? this.memory.alloc(f.name, 'sys', f.sys) : null;
    const gfx = f.gfx ? this.memory.alloc(f.name, 'gfx', f.gfx) : null;
    const snd = f.snd ? this.memory.alloc(f.name, 'snd', f.snd) : null;
    if (sys) sys.filled = f.sys;
    if (gfx) gfx.filled = f.gfx;
    if (snd) snd.filled = f.snd!;
    this.loaded.add(name);
    this.loadedAt.set(name, e.tickNo);
    this.done.unshift({ file: f, read: fileBytes(f), state: 'done', startTick: e.tickNo, doneTick: e.tickNo, sys, gfx, snd });
  }

  tick(e: Engine) {
    let budget = this.tables.движок.скорость_диска_кб * 1024 * TICK;
    this.current = null;
    while (budget > 0 && this.queue.length) {
      const r = this.queue[0];
      this.current = r;
      if (r.state === 'queued') {
        if (!this.place(e, r)) {
          e.emit({ type: 'log', text: `Загрузчик: не хватает памяти для «${r.file.name}» — всё, что в ней лежит, сейчас нужно`, level: 'err', ws: 'loader' });
          this.queue.shift();
          continue;
        }
        r.state = 'reading';
        const at = [r.sys && hex(POOL_BASE.sys + r.sys.start * this.memory.cellBytes), r.gfx && hex(POOL_BASE.gfx + r.gfx.start * this.memory.cellBytes), r.snd && hex(POOL_BASE.snd + r.snd.start * this.memory.cellBytes)].filter(Boolean).join(' и ');
        e.emit({ type: 'log', text: `Загрузчик: читаю «${r.file.name}» с диска → ячейки ${at}`, ws: 'loader' });
        e.emit({ type: 'pulse', from: 'loader', to: 'disk', kind: 'command', dur: 0.3 });
      }
      const total = fileBytes(r.file);
      const take = Math.min(budget, total - r.read);
      r.read += take;
      budget -= take;
      if (r.sys) r.sys.filled = Math.min(r.file.sys, r.read);
      if (r.gfx) r.gfx.filled = Math.min(r.file.gfx, Math.max(0, r.read - r.file.sys));
      if (r.snd) r.snd.filled = Math.max(0, r.read - r.file.sys - r.file.gfx);
      e.emit({ type: 'pulse', from: 'disk', to: 'loader', kind: 'reply', dur: 0.28 });
      e.emit({ type: 'pulse', from: 'loader', to: 'memory', kind: 'reply', dur: 0.32 });
      if (r.read >= total) {
        r.state = 'done';
        r.doneTick = e.tickNo;
        this.queue.shift();
        this.done.unshift(r);
        this.done.length = Math.min(this.done.length, 8);
        this.loaded.add(r.file.name);
        this.loadedAt.set(r.file.name, e.tickNo);
        e.emit({ type: 'log', text: `Загрузчик: «${r.file.name}» загружен за ${r.doneTick - r.startTick + 1} тактов`, level: 'ok', ws: 'loader' });
      }
    }
  }
}

export const kb = (b: number) => (b < 1024 ? `${b} Б` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0).replace('.', ',')} КБ`);
export const hex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');
