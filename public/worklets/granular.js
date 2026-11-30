// Мотор из зёрен — звуковой поток. Работает рядом со звуковой картой и каждые 128 отсчётов
// дописывает звук: подаёт зёрна записи одно за другим по оборотам, которые прислал цех.
// Правила выбора зерна — те же, что в src/audio/grains.ts (там их видит окно «Звук»).
const XF = 96; // отсчётов на стык двух зёрен

class GranularEngine extends AudioWorkletProcessor {
  constructor() {
    super();
    this.banks = new Map();
    this.bank = null;
    this.mode = 'петли';
    this.target = 800;
    this.steady = false;
    this.gain = 0;
    this.cur = 0;
    this.speed = 1;
    this.g = -1;
    this.loop = -1;
    this.start = 0; // начало зерна в отсчётах записи
    this.len = 0; // длина зерна в отсчётах записи
    this.pos = 0; // где внутри зерна
    this.rate = 1;
    this.tail = -1; // хвост прошлого зерна — дозвучивает на стыке
    this.tailRate = 1;
    this.xf = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'bank') {
        const byRpm = m.grains.map((_, i) => i).sort((a, b) => m.grains[a][2] - m.grains[b][2]);
        this.banks.set(m.id, { pcm: m.pcm, sr: m.sr, grains: m.grains, loops: m.loops, byRpm });
      } else if (m.type === 'use') {
        this.bank = this.banks.get(m.id) || null;
        this.mode = m.mode;
        this.g = -1;
        this.loop = -1;
      } else if (m.type === 'set') {
        this.target = m.rpm;
        this.steady = m.steady;
        this.gain = m.gain;
        this.speed = m.speed;
      }
    };
  }

  pickLoop(target, within, avoid) {
    const L = this.bank.loops;
    if (!L.length) return -1;
    const order = L.map((l, i) => ({ i, d: Math.abs(l[2] - target) / target })).sort((a, b) => a.d - b.d);
    if (within !== null && order[0].d > within) return -1;
    const lim = Math.max(within || 0, order[0].d + 0.02);
    let near = order.filter((o) => o.d <= lim);
    if (near.length > 1) near = near.filter((o) => o.i !== avoid);
    return near[Math.floor(Math.random() * near.length) % near.length].i;
  }

  nearest(target) {
    const G = this.bank.grains;
    const s = this.bank.byRpm;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (G[s[m]][2] < target) lo = m + 1;
      else hi = m;
    }
    return s[Math.min(s.length - 1, Math.max(0, lo - 1 + Math.floor(Math.random() * 3)))];
  }

  next() {
    const b = this.bank;
    const G = b.grains;
    const L = b.loops;
    const t = this.target;
    const clamp = (v, a, c) => Math.min(c, Math.max(a, v));
    let done = false;
    if (this.mode === 'петли' || this.steady) {
      if (this.loop >= 0 && (this.mode === 'петли' || Math.abs(L[this.loop][2] - t) / t < 0.06)) {
        if (this.g < L[this.loop][1]) this.g++;
        else {
          const li = this.pickLoop(t, this.mode === 'петли' ? null : 0.06, this.loop);
          if (li >= 0) this.loop = li;
          this.g = L[this.loop][0];
        }
        this.rate = clamp(t / L[this.loop][2], 0.6, 1.8);
        done = true;
      } else {
        const li = this.pickLoop(t, this.mode === 'петли' ? null : 0.06, -1);
        if (li >= 0) {
          this.loop = li;
          this.g = L[li][0];
          this.rate = clamp(t / L[li][2], 0.6, 1.8);
          done = true;
        }
      }
    }
    if (!done) {
      this.loop = -1;
      const n = this.g + 1;
      if (this.g >= 0 && n < G.length && Math.abs(G[n][2] - t) / t < 0.03 && Math.abs(G[n][0] - G[this.g][0] - G[this.g][1]) < 0.002) this.g = n;
      else this.g = this.nearest(t);
      this.rate = clamp(t / G[this.g][2], 0.5, 2);
    }
    const gr = G[this.g];
    this.start = gr[0] * b.sr;
    this.len = gr[1] * b.sr;
    this.pos = 0;
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    const b = this.bank;
    if (!b) {
      out.fill(0);
      return true;
    }
    const pcm = b.pcm;
    const n = pcm.length - 2;
    const k = (b.sr / sampleRate) * this.speed;
    for (let i = 0; i < out.length; i++) {
      if (this.g < 0 || this.pos >= this.len) {
        // стык: прошлое зерно дозвучивает своё продолжение, новое плавно входит
        if (this.g >= 0) {
          this.tail = this.start + this.pos;
          this.tailRate = this.rate;
          this.xf = XF;
        }
        this.next();
      }
      let idx = this.start + this.pos;
      let i0 = idx | 0;
      let v = i0 < n ? pcm[i0] + (pcm[i0 + 1] - pcm[i0]) * (idx - i0) : 0;
      if (this.xf > 0) {
        const w = this.xf / XF;
        const t0 = this.tail | 0;
        const tv = t0 < n ? pcm[t0] + (pcm[t0 + 1] - pcm[t0]) * (this.tail - t0) : 0;
        v = v * (1 - w) + tv * w;
        this.tail += this.tailRate * k;
        this.xf--;
      }
      this.pos += this.rate * k;
      this.cur += (this.gain - this.cur) * 0.0015;
      out[i] = v * this.cur;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

registerProcessor('granular-engine', GranularEngine);
