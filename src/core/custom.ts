// Свои приказы и свои цеха — в одном файле. Положите файл в src/custom/ (например, src/custom/мой-приказ.ts),
// и движок подхватит его сам: при запущенном npm run dev страница перезагрузится после сохранения.
// Инструкции: docs/как-добавить-приказ.md и docs/как-добавить-цех.md. Примеры: src/custom/*.ts.
import * as THREE from 'three';
import { WORKSHOPS, type WorkshopId } from '../config';
import { COMMANDS, world } from './commands';
import type { Engine, Phase, TickSystem } from './engine';
import type { CommandDef } from './script';

export { WAIT } from './script';
export type { CmdCtx, CmdGen, Cube } from './script';

/** приказ: как в src/core/commands.ts, плюс text — имя в миссии текстом (подпрыгни("седан")) */
export type CustomCommand = Omit<CommandDef, 'ws'> & { ws: WorkshopId | string; text?: string };

/** добавить приказ: он появится в «+ Добавить кубик…» и в миссиях текстом */
export function defineCommand(def: CustomCommand) {
  if (COMMANDS[def.id] && !(COMMANDS[def.id] as CustomCommand & { custom?: boolean }).custom) throw new Error(`приказ «${def.id}» уже есть в движке — возьмите другое id`);
  COMMANDS[def.id] = { ...def, custom: true } as unknown as CommandDef;
}

/** что видит свой цех каждый такт */
export type WorkshopCtx = {
  engine: Engine;
  tick: number;
  /** машины в мире: имя, скорость (м/с) и положение */
  cars(): { name: string; speed: number; pos: THREE.Vector3 }[];
  /** строка в консоль редактора от имени цеха */
  log(text: string, level?: 'info' | 'ok' | 'warn' | 'err'): void;
};

export type CustomWorkshop = {
  /** латиницей, без пробелов: radar */
  id: string;
  /** как подписан блок на схеме «Системы» */
  title: string;
  sub?: string;
  /** с какого этапа цех построен */
  stage: number;
  /** в какой строке профайлера считать его время */
  phase: Phase;
  /** работа цеха — каждый такт (30 раз в секунду) */
  tick(c: WorkshopCtx): void;
  /** две строки на блоке схемы */
  info?(): string[];
};

/** свои цеха — на схеме для них четыре места слева от исполнителя */
export const CUSTOM_WORKSHOPS: CustomWorkshop[] = [];
export const MAX_CUSTOM_WORKSHOPS = 4;

export function defineWorkshop(w: CustomWorkshop) {
  if (CUSTOM_WORKSHOPS.some((x) => x.id === w.id)) return;
  if (w.id in WORKSHOPS) throw new Error(`цех «${w.id}» уже есть в движке — возьмите другое id`);
  if (CUSTOM_WORKSHOPS.length >= MAX_CUSTOM_WORKSHOPS) throw new Error(`на схеме место для ${MAX_CUSTOM_WORKSHOPS} своих цехов`);
  (WORKSHOPS as Record<string, { title: string; stage: number; sub?: string }>)[w.id] = { title: w.title, stage: w.stage, sub: w.sub };
  CUSTOM_WORKSHOPS.push(w);
}

/** обёртка, которую движок ставит в такт: импульс от исполнителя на схеме + работа цеха */
export function customSystem(w: CustomWorkshop): TickSystem {
  return {
    ws: w.id as WorkshopId,
    phase: w.phase,
    tick(e: Engine) {
      e.emit({ type: 'pulse', from: 'exec', to: w.id, kind: 'routine', dur: 0.42 });
      w.tick({
        engine: e,
        tick: e.tickNo,
        cars: () => world().cars.map((c) => ({ name: c.name, speed: Math.hypot(c.body.linvel().x, c.body.linvel().z), pos: c.root.position })),
        log: (text, level = 'info') => e.emit({ type: 'log', text, level, ws: w.id as WorkshopId }),
      });
    },
  };
}
