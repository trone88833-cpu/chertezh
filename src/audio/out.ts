// Колонки: настоящий звук браузера (Web Audio). Цех решает, какие сто звуков играть, а здесь они
// превращаются в звучащие «голоса»: запись → громкость → лево/право → шина → общая громкость.
// Браузер разрешает звук только после нажатия, поэтому колонки включаются кнопкой «Звук».
import { BUSES, type Bus } from './programs';
import type { GrainBankData } from './grains';

export type Phys = { kind: 'buf' | 'gran'; src: AudioScheduledSourceNode | AudioWorkletNode; gain: GainNode; pan: StereoPannerNode; rate: number };

const base = import.meta.env.BASE_URL;

export class AudioOut {
  readonly ctx: BaseAudioContext;
  readonly master: GainNode;
  readonly buses = {} as Record<Bus, GainNode>;
  workletReady = false;
  running = true;
  muted = false;
  private sentBanks = new WeakMap<AudioWorkletNode, Set<string>>();

  /** ctx — свой (для записи звука сцены в файл — офлайновый) или настоящий звук браузера */
  constructor(ctx?: BaseAudioContext) {
    this.ctx = ctx ?? new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = 1.6;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(this.ctx.destination);
    for (const b of BUSES) {
      const g = this.ctx.createGain();
      g.connect(this.master);
      this.buses[b] = g;
    }
  }

  async init() {
    await this.ctx.audioWorklet.addModule(`${base}worklets/granular.js`);
    this.workletReady = true;
  }

  /** пауза движка — пауза колонок */
  setRunning(on: boolean) {
    if (on === this.running || !(this.ctx instanceof AudioContext)) return;
    this.running = on;
    if (on) void this.ctx.resume();
    else void this.ctx.suspend();
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.master.gain.setTargetAtTime(m ? 0 : 1.6, this.ctx.currentTime, 0.05);
  }

  setBus(b: Bus, db: number) {
    this.buses[b].gain.setTargetAtTime(Math.pow(10, db / 20), this.ctx.currentTime, 0.04);
  }

  /** запустить запись с нужного места (виртуальный голос стал настоящим) */
  startBuffer(buf: AudioBuffer, loop: boolean, offset: number, rate: number, bus: Bus, gain: number, pan: number): Phys {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.012);
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(this.buses[bus]);
    src.start(this.ctx.currentTime + 0.002, Math.max(0, loop ? offset % buf.duration : offset));
    return { kind: 'buf', src, gain: g, pan: p, rate };
  }

  startGranular(bus: Bus): Phys | null {
    if (!this.workletReady) return null;
    const node = new AudioWorkletNode(this.ctx, 'granular-engine', { numberOfInputs: 0, outputChannelCount: [1] });
    const g = this.ctx.createGain();
    g.gain.value = 1;
    const p = this.ctx.createStereoPanner();
    node.connect(g).connect(p).connect(this.buses[bus]);
    this.sentBanks.set(node, new Set());
    return { kind: 'gran', src: node, gain: g, pan: p, rate: 1 };
  }

  /** отдать зёрна потоку один раз и выбрать запись */
  useBank(ph: Phys, bank: GrainBankData, buf: AudioBuffer, mode: string) {
    const node = ph.src as AudioWorkletNode;
    const sent = this.sentBanks.get(node)!;
    if (!sent.has(bank.name)) {
      node.port.postMessage({
        type: 'bank',
        id: bank.name,
        pcm: buf.getChannelData(0).slice(),
        sr: buf.sampleRate,
        grains: bank.grains.map((g) => [g.s, g.d, g.rpm]),
        loops: bank.loops.map((l) => [l.g0, l.g1, l.rpm]),
      });
      sent.add(bank.name);
    }
    node.port.postMessage({ type: 'use', id: bank.name, mode });
  }

  setGranular(ph: Phys, rpm: number, steady: boolean, gain: number, speed: number) {
    (ph.src as AudioWorkletNode).port.postMessage({ type: 'set', rpm, steady, gain, speed });
  }

  update(ph: Phys, gain: number, pan: number, rate: number) {
    const t = this.ctx.currentTime;
    if (ph.kind === 'buf') {
      ph.gain.gain.setTargetAtTime(gain, t, 0.03);
      if (Math.abs(ph.rate - rate) > 1e-3) {
        (ph.src as AudioBufferSourceNode).playbackRate.setTargetAtTime(rate, t, 0.03);
        ph.rate = rate;
      }
    }
    ph.pan.pan.setTargetAtTime(pan, t, 0.05);
  }

  stop(ph: Phys) {
    const t = this.ctx.currentTime;
    ph.gain.gain.setTargetAtTime(0, t, 0.012);
    if (ph.kind === 'buf') {
      const s = ph.src as AudioBufferSourceNode;
      s.stop(t + 0.08);
      s.onended = () => {
        s.disconnect();
        ph.gain.disconnect();
        ph.pan.disconnect();
      };
    } else {
      (ph.src as AudioWorkletNode).port.postMessage({ type: 'set', rpm: 800, steady: false, gain: 0, speed: 1 });
      setTimeout(() => {
        ph.src.disconnect();
        ph.gain.disconnect();
        ph.pan.disconnect();
      }, 150);
    }
  }
}
