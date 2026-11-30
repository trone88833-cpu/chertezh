// Цех «Тела» (этап 7): мышцы и равновесие манекенов из кусков, подгонка одной записи под разные тела.
import type { Engine, TickSystem } from './engine';
import { TICK } from '../config';
import type { PhysDummy } from '../world/ragdoll';
import type { RetargetDemo } from '../world/retarget';

export class BodiesSystem implements TickSystem {
  readonly ws = 'bodies' as const;
  readonly phase = 'anim' as const;
  dummies: PhysDummy[] = [];
  retarget: RetargetDemo | null = null;

  reset() {
    this.dummies = [];
    this.retarget = null;
  }

  tick(_e: Engine) {
    for (const d of this.dummies) d.tick(TICK);
    this.retarget?.tick(TICK);
  }
}
