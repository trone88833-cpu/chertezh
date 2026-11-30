// Звуки движка: записи (ogg) и заранее посчитанные огибающие громкости (envelopes.json,
// пик каждые 10 мс — считает tools/sound-build.py). Огибающая нужна цеху, чтобы знать, насколько
// звук громкий в эту секунду, ещё до того, как его играть.
import type { GrainBankData } from './grains';

export type Envelope = { dur: number; loop: boolean; peak: number[] };
export const ENGINE_BANKS = ['engine_sedan', 'engine_angry'] as const;
export type EngineBankId = (typeof ENGINE_BANKS)[number];

const base = import.meta.env.BASE_URL;

export class SoundBank {
  env: Record<string, Envelope> = {};
  readonly buffers = new Map<string, AudioBuffer>();
  readonly grains = new Map<string, GrainBankData>();
  /** размер файла на диске, байт */
  readonly bytes = new Map<string, number>();
  ready = false;
  error = '';

  async load() {
    try {
      this.env = await (await fetch(`${base}snd/envelopes.json`)).json();
      for (const id of ENGINE_BANKS) this.grains.set(id, await (await fetch(`${base}snd/${id}.json`)).json());
      // раскодировать можно и без разрешения на звук — в «офлайновом» звуковом движке браузера
      const oc = new OfflineAudioContext(1, 1, 44100);
      const names = [...Object.keys(this.env), ...ENGINE_BANKS];
      await Promise.all(
        names.map(async (n) => {
          const data = await (await fetch(`${base}snd/${n}.ogg`)).arrayBuffer();
          this.bytes.set(n, data.byteLength);
          this.buffers.set(n, await oc.decodeAudioData(data));
        }),
      );
      for (const id of ENGINE_BANKS) {
        const b = this.buffers.get(id)!;
        // у мотора огибающая — средний пик по записи (для очереди громкости)
        const x = b.getChannelData(0);
        let s = 0;
        for (let i = 0; i < x.length; i += 64) s += x[i] * x[i];
        const rms = Math.sqrt(s / (x.length / 64));
        this.env[id] = { dur: b.duration, loop: true, peak: [Math.round(20 * Math.log10(rms * 2.8 + 1e-6))] };
      }
      this.ready = true;
    } catch (e) {
      this.error = String(e);
    }
  }

  /** громкость записи в момент t (дБ по пику) */
  peakDb(name: string, t: number): number {
    const e = this.env[name];
    if (!e) return -20;
    const n = e.peak.length;
    if (n === 1) return e.peak[0];
    let i = Math.floor(t * 100);
    if (e.loop) i = ((i % n) + n) % n;
    return e.peak[Math.min(n - 1, Math.max(0, i))];
  }

  /** самый громкий момент записи, дБ */
  maxDb(name: string) {
    const e = this.env[name];
    return e ? Math.max(...e.peak) : -20;
  }

  dur(name: string) {
    return this.env[name]?.dur ?? 1;
  }

  /** сколько байт занимают записи (для диска) */
  sizeOf(names: string[]) {
    return names.reduce((s, n) => s + (this.bytes.get(n) ?? 0), 0);
  }
}
