// Цех «Анимация»: каждый такт ставит кости людей по позе (из загруженного клипа), держит предметы,
// прикреплённые к костям, и проигрывает заранее записанные анимации — например, разрушение витрины.
import type { Engine, TickSystem } from './engine';
import { TICK } from '../config';
import type { MissionActors } from '../world/mission';
import type { GlassRecording, GlassShards } from '../world/glassbreak';
import type { Walker } from '../world/walker';

export type Attachment = { item: string; ped: string; bone: string; boneHash: number };

export class AnimSystem implements TickSystem {
  readonly ws = 'anim' as const;
  readonly phase = 'anim' as const;
  actors: MissionActors | null = null;
  attachments: Attachment[] = [];
  rec: { name: string; data: GlassRecording; shards: GlassShards; startTick: number; frame: number } | null = null;
  posedTicks = 0;
  /** прохожие (этап 4): ходьба по фазе шага */
  walkers: Walker[] = [];

  reset() {
    this.walkers = [];
    this.actors = null;
    this.attachments = [];
    this.rec = null;
    this.posedTicks = 0;
  }

  /** начать проигрывать запись с текущего такта */
  play(name: string, data: GlassRecording, shards: GlassShards, tickNo: number) {
    shards.group.visible = true;
    this.rec = { name, data, shards, startTick: tickNo, frame: 0 };
    shards.apply(data, 0);
  }

  tick(e: Engine) {
    for (const w of this.walkers) w.update(TICK);
    if (this.actors) {
      this.actors.pose(TICK);
      if (this.actors.seated) this.posedTicks++;
    }
    const r = this.rec;
    if (r) {
      r.frame = Math.min(r.data.frames.length - 1, (e.tickNo - r.startTick) * (r.data.fps * TICK));
      r.shards.apply(r.data, r.frame);
    }
  }

  /** доля проигранной записи 0…1 */
  recProgress() {
    return this.rec ? this.rec.frame / (this.rec.data.frames.length - 1) : 0;
  }
}
