// Мотор из зёрен — правила выбора зерна. Те же правила работают в звуковом потоке
// (public/worklets/granular.js), а здесь — в цехе, чтобы окно «Звук» показывало, какое зерно звучит.
//
// Запись мотора заранее разрезана на зёрна (tools/engine-grains.py): одно зерно — один рабочий цикл,
// у каждого свои обороты. Физика машины сообщает обороты, цех подаёт зёрна одно за другим:
//   • если следующее зерно записи подходит по оборотам — берём его (запись звучит как есть);
//   • иначе прыгаем к зерну с нужными оборотами;
//   • на ровных оборотах крутим размеченные «спокойные куски» и чередуем их;
//   • у машины прохожего («петли») есть только спокойные куски — так меньше памяти.

export type Grain = { s: number; d: number; rpm: number };
export type GLoop = { g0: number; g1: number; rpm: number; dur: number };
export type GrainBankData = {
  name: string;
  cylinders: number;
  source_seconds: [number, number];
  grains: Grain[];
  loops: GLoop[];
  rpmMin: number;
  rpmMax: number;
};
export type GrainMode = 'петли' | 'полный';

/** Обороты машины 0,2…1,0 (холостые…предел) → обороты, которые искать в записи. */
export function recRpm(bank: GrainBankData, n: number) {
  const k = Math.min(1, Math.max(0, (n - 0.2) / 0.8));
  return bank.rpmMin + k * (bank.rpmMax - bank.rpmMin);
}

export class GrainPicker {
  g = -1;
  loop = -1;
  pos = 0;
  rate = 1;
  /** сколько раз прыгнули к другому зерну (не продолжение записи) */
  jumps = 0;
  private byRpm: number[];
  constructor(
    readonly bank: GrainBankData,
    public mode: GrainMode,
    private rnd: () => number,
  ) {
    this.byRpm = bank.grains.map((_, i) => i).sort((a, b) => bank.grains[a].rpm - bank.grains[b].rpm);
  }

  private pickLoop(target: number, within: number | null, avoid = -1) {
    const L = this.bank.loops;
    if (!L.length) return -1;
    const order = L.map((l, i) => ({ i, d: Math.abs(l.rpm - target) / target })).sort((a, b) => a.d - b.d);
    if (within !== null && order[0].d > within) return -1;
    const near = order.filter((o) => o.d <= Math.max(within ?? 0, order[0].d + 0.02));
    const pool = near.length > 1 ? near.filter((o) => o.i !== avoid) : near;
    return pool[Math.floor(this.rnd() * pool.length) % pool.length].i;
  }

  private nearest(target: number) {
    const G = this.bank.grains;
    const s = this.byRpm;
    let lo = 0,
      hi = s.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (G[s[m]].rpm < target) lo = m + 1;
      else hi = m;
    }
    const k = Math.min(s.length - 1, Math.max(0, lo - 1 + Math.floor(this.rnd() * 3)));
    return s[k];
  }

  /** выбрать следующее зерно */
  next(target: number, steady: boolean) {
    const G = this.bank.grains;
    const L = this.bank.loops;
    if (this.mode === 'петли' || steady) {
      if (this.loop >= 0 && (this.mode === 'петли' || Math.abs(L[this.loop].rpm - target) / target < 0.06)) {
        if (this.g < L[this.loop].g1) this.g++;
        else {
          const li = this.pickLoop(target, this.mode === 'петли' ? null : 0.06, this.loop);
          this.loop = li >= 0 ? li : this.loop;
          this.g = L[this.loop].g0;
        }
        this.rate = clamp(target / L[this.loop].rpm, 0.6, 1.8);
        return;
      }
      const li = this.pickLoop(target, this.mode === 'петли' ? null : 0.06);
      if (li >= 0) {
        this.loop = li;
        this.g = L[li].g0;
        this.rate = clamp(target / L[li].rpm, 0.6, 1.8);
        this.jumps++;
        return;
      }
    }
    this.loop = -1;
    const n = this.g + 1;
    if (this.g >= 0 && n < G.length && Math.abs(G[n].rpm - target) / target < 0.03 && Math.abs(G[n].s - G[this.g].s - G[this.g].d) < 0.002) this.g = n;
    else {
      this.g = this.nearest(target);
      this.jumps++;
    }
    this.rate = clamp(target / G[this.g].rpm, 0.5, 2);
  }

  /** продвинуться на dt секунд звучания */
  advance(dt: number, target: number, steady: boolean) {
    if (this.g < 0) this.next(target, steady);
    this.pos += dt * this.rate;
    for (let guard = 0; guard < 64 && this.pos >= this.bank.grains[this.g].d; guard++) {
      this.pos -= this.bank.grains[this.g].d;
      this.next(target, steady);
    }
  }
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
