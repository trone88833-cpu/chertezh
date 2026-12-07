// Скрипты из кубиков — верхний слой, как миссии в больших играх. Скрипт — это список приказов движку.
// Исполнитель каждый такт даёт скрипту поработать: скрипт выполняет кубики подряд, пока какой-то
// не скажет «подожди» (как «подожди кадр» в скриптах больших игр), — тогда исполнитель вернётся к нему в следующем
// такте. Каждый приказ показывает свой путь по цехам: имя → число, таблица, загрузчик, физика, кадр.
import type { WorkshopId } from '../config';
import type { Engine, ShowStep, TickSystem } from './engine';
import { groupDigits, jenkins } from './hash';

export const WAIT = { wait: true } as const;
export type CmdYield = ShowStep | typeof WAIT;
export type CmdGen = Generator<CmdYield, void, unknown>;

export type CubeStatus = 'idle' | 'run' | 'wait' | 'done' | 'skip' | 'fail';
export type Cube = { cmd: string; args: Record<string, string>; status: CubeStatus; note: string };
export type Script = { name: string; cubes: Cube[]; pc: number; gen: CmdGen | null; state: 'idle' | 'running' | 'done'; startTick: number };

export type ArgDef = { key: string; label: string; options: () => string[] };
/** подпись под кубиком: label — откуда строчка; code — код (моноширинный); text — объяснение (курсив); note — пометка */
export type CodeLine = { label: string; code?: string; text?: string; note?: string };
export type CommandDef = {
  id: string;
  title: string; // как читается кубик
  stage: number;
  ws: WorkshopId; // главный цех приказа — цвет полоски кубика
  args: ArgDef[];
  /** как то же самое делают большие игры — словами (подсказка и подпись под кубиком) */
  native?: string;
  /** строчка настоящего кода под кубиком: откуда она (label), сам код моноширинным или объяснение курсивом */
  codeLine?: CodeLine | ((args: Record<string, string>) => CodeLine);
  run: (c: CmdCtx, args: Record<string, string>, cube: Cube) => CmdGen;
};

/** Что видно на блоке «Имена → числа»: последние посчитанные имена. */
export class Hasher {
  last: { name: string; value: number }[] = [];
  reset() {
    this.last = [];
  }
}

/** Помощники, через которые приказ ходит по цехам и показывает свой путь. */
export class CmdCtx {
  constructor(
    readonly e: Engine,
    readonly hasher: Hasher,
  ) {}

  log(text: string, level: 'info' | 'ok' | 'warn' | 'err' = 'info', ws?: WorkshopId) {
    this.e.emit({ type: 'log', text, level, ws });
  }

  /** импульс по проводу и «шаг показа»: в режиме «приказы по шагам» движок ждёт, пока он добежит */
  *send(from: WorkshopId, to: WorkshopId, dur = 0.55, kind: 'command' | 'reply' = 'command'): CmdGen {
    this.e.emit({ type: 'pulse', from, to, kind, dur });
    yield { show: dur + 0.05, kind: 'cmd' };
  }

  /** пауза показа без импульса (например, чтобы прочитать строчку) */
  *hold(dur: number): CmdGen {
    yield { show: dur, kind: 'cmd' };
  }

  /** имена → числа: исполнитель отдаёт слова цеху, получает числа обратно */
  *hash(...names: string[]): Generator<CmdYield, number[], unknown> {
    yield* this.send('exec', 'hash');
    const out: number[] = [];
    for (const n of names) {
      const v = jenkins(n);
      out.push(v);
      this.hasher.last.unshift({ name: n, value: v });
      this.hasher.last.length = Math.min(this.hasher.last.length, 4);
      this.log(`Имена → числа: «${n}» = ${groupDigits(v)}`, 'info', 'hash');
    }
    yield* this.hold(0.35);
    yield* this.send('hash', 'exec', 0.45, 'reply');
    return out;
  }
}

/** Цех «Скрипты»: по очереди даёт поработать каждому скрипту до его «подожди». */
export class ScriptRunner implements TickSystem {
  readonly ws = 'script' as const;
  readonly phase = 'scripts' as const;
  scripts: Script[] = [];
  constructor(
    private ctx: CmdCtx,
    private commands: Record<string, CommandDef>,
  ) {}

  reset() {
    this.scripts = [];
  }

  start(name: string, cubes: { cmd: string; args: Record<string, string> }[]) {
    const s: Script = { name, cubes: cubes.map((c) => ({ ...c, args: { ...c.args }, status: 'idle', note: '' })), pc: 0, gen: null, state: 'running', startTick: this.ctx.e.tickNo };
    this.scripts = this.scripts.filter((x) => x.name !== name);
    this.scripts.push(s);
    this.ctx.log(`Скрипт «${name}» запущен: ${s.cubes.length} кубиков`, 'ok', 'script');
    return s;
  }

  stop(name: string) {
    const s = this.scripts.find((x) => x.name === name);
    if (s && s.state === 'running') {
      s.state = 'done';
      s.gen = null;
      this.ctx.log(`Скрипт «${name}» остановлен`, 'warn', 'script');
    }
  }

  get active(): { script: Script; cube: Cube } | null {
    for (const s of this.scripts) if (s.state === 'running' && s.pc < s.cubes.length) return { script: s, cube: s.cubes[s.pc] };
    return null;
  }

  *tick(): Generator<ShowStep, void, void> {
    for (const s of this.scripts) {
      if (s.state !== 'running') continue;
      for (let guard = 0; guard < 64; guard++) {
        if (s.pc >= s.cubes.length) {
          s.state = 'done';
          this.ctx.log(`Скрипт «${s.name}» выполнен за ${this.ctx.e.tickNo - s.startTick} тактов`, 'ok', 'script');
          break;
        }
        const cube = s.cubes[s.pc];
        if (!s.gen) {
          const def = this.commands[cube.cmd];
          cube.status = 'run';
          cube.note = '';
          s.gen = def.run(this.ctx, cube.args, cube);
        } else if (cube.status === 'wait') cube.status = 'run';
        const r = s.gen.next();
        if (r.done) {
          if (cube.status === 'run') cube.status = 'done';
          s.pc++;
          s.gen = null;
          continue;
        }
        if (r.value === WAIT) {
          cube.status = 'wait';
          break; // «подожди»: исполнитель вернётся к скрипту в следующем такте
        }
        yield r.value as ShowStep;
      }
    }
  }
}
