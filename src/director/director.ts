// Режиссёрский режим: сцена — это описание дубля (этап, мир, действия по времени, камера, слои).
// Время режиссёра идёт строго по шагам кадра, поэтому один и тот же дубль повторяется до кадра.
import type { App } from '../app';
import type { LevelKind } from '../world/level';

/** when — условие: кубик сработает в первый кадр после t, когда условие станет верным */
export type Cue = { t: number; run: (a: App) => void; when?: (a: App) => boolean; note?: string };
export type SceneDef = {
  id: string;
  title: string;
  stage: number;
  duration: number;
  /** что стоит в мире */
  world: LevelKind;
  /** зерно случайности — меняешь зерно, получаешь другой, но тоже повторяемый дубль */
  seed?: string;
  setup?: (a: App) => void;
  cues: Cue[];
};

export class Director {
  scene: SceneDef | null = null;
  t = 0;
  playing = false;
  private next = 0;
  onEnd: (() => void) | null = null;

  constructor(private app: App) {}

  play(s: SceneDef) {
    this.scene = s;
    this.t = 0;
    this.next = 0;
    this.playing = true;
    this.app.load(s.stage, s.world, s.seed ?? s.id);
    s.setup?.(this.app);
    this.update(0);
  }

  stop() {
    this.playing = false;
  }

  update(dt: number) {
    const s = this.scene;
    if (!s || !this.playing) return;
    this.t += dt;
    while (this.next < s.cues.length && s.cues[this.next].t <= this.t + 1e-9) {
      const c = s.cues[this.next];
      if (c.when && !c.when(this.app)) break;
      c.run(this.app);
      this.next++;
    }
    if (this.t >= s.duration) {
      this.playing = false;
      this.onEnd?.();
    }
  }
}
