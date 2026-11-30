// Настоящий замер времени такта по цехам — из него рисуется полоска 33 мс.
// Ничего не рисуется «для красоты»: только performance.now() вокруг работы каждого цеха.
// Отрисовку кадра (WebGL) мерим вокруг вызова рисования — это время процессора на подготовку и
// отправку команд видеокарте; саму работу видеокарты браузер не отдаёт.

import type { Phase } from './engine';

const sum = (r: Record<Phase, number>) => Object.values(r).reduce((a, b) => a + b, 0);

export type TickRecord = { n: number; ms: Record<Phase, number>; total: number };

const zero = (): Record<Phase, number> => ({ scripts: 0, loader: 0, physics: 0, anim: 0, sound: 0, render: 0 });

export class FrameStats {
  private cur = zero();
  private curN = 0;
  readonly history: TickRecord[] = [];
  readonly maxHistory = 600;
  /** последнее время отрисовки кадра, мс */
  lastRenderMs = 0;
  /** реальный интервал между кадрами показа (для счётчика к/с) */
  private frameTimes: number[] = [];

  reset() {
    this.cur = zero();
    this.history.length = 0;
    this.frameTimes.length = 0;
  }

  beginTick(n: number) {
    this.cur = zero();
    this.curN = n;
  }
  add(phase: Phase, ms: number) {
    this.cur[phase] += ms;
  }
  endTick() {
    this.cur.render += this.lastRenderMs;
    const total = sum(this.cur);
    this.history.push({ n: this.curN, ms: { ...this.cur }, total });
    if (this.history.length > this.maxHistory) this.history.shift();
  }

  /** Среднее за последние k тактов (сглаживает дрожание цифр, остаётся настоящим замером). */
  /** такт-середина за последние k тактов: одиночные провалы (загрузка, сборка шейдера) не решают за всю секунду */
  median(k = 30): TickRecord {
    const h = this.history.slice(-k);
    if (!h.length) return { n: 0, ms: zero(), total: 0 };
    const m = [...h].sort((a, b) => a.total - b.total)[Math.floor(h.length / 2)];
    return { n: m.n, ms: { ...m.ms }, total: m.total };
  }

  average(k = 15): TickRecord {
    const h = this.history.slice(-k);
    const ms = zero();
    if (!h.length) return { n: 0, ms, total: 0 };
    for (const r of h) for (const p of Object.keys(ms) as Phase[]) ms[p] += r.ms[p] / h.length;
    const total = sum(ms);
    return { n: h[h.length - 1].n, ms, total };
  }

  markFrame(now: number) {
    this.frameTimes.push(now);
    while (this.frameTimes.length > 2 && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
  }
  /** при покадровой записи кадры идут ровно с шагом 1/fps — показываем его */
  fpsOverride = 0;
  fps(): number {
    if (this.fpsOverride) return this.fpsOverride;
    const f = this.frameTimes;
    if (f.length < 2) return 0;
    return ((f.length - 1) * 1000) / (f[f.length - 1] - f[0]);
  }
}
