// Миссия в ссылке — без сервера: каждый кубик — номер приказа и номера выбранных вариантов,
// по одному знаку из 64 (буквы, цифры, «_», «-»). Так ссылка короткая и годится для параметра
// startapp в Telegram (там до 512 знаков). Предел — 60 кубиков.
import { COMMANDS } from '../core/commands';

/** порядок приказов в коде ссылки — менять нельзя, только дописывать в конец */
const CMDS = ['spawn_car', 'drive_to', 'wait', 'load_pose', 'seat_peds', 'give_item', 'engine_sound', 'audio_scene', 'drive_window', 'play_destruction', 'portal_broken', 'shake', 'rev_engine', 'music_event', 'phone_call', 'wait_talk', 'clap', 'push_dummy', 'play_clip', 'crowd_until_limit'];
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
export const MAX_CUBES = 60;

export type MissionCube = { cmd: string; args: Record<string, string> };

export function encodeMission(stage: number, cubes: MissionCube[]): string | null {
  if (cubes.length > MAX_CUBES) return null;
  let s = '1' + ABC[stage];
  for (const c of cubes) {
    const ci = CMDS.indexOf(c.cmd);
    const def = COMMANDS[c.cmd];
    if (ci < 0 || !def) return null;
    s += ABC[ci];
    for (const a of def.args) {
      const opts = a.options();
      const k = Math.max(0, opts.indexOf(c.args[a.key]));
      s += ABC[k];
    }
  }
  return s;
}

export function decodeMission(code: string): { stage: number; cubes: MissionCube[] } | null {
  if (!code || code[0] !== '1' || code.length < 2) return null;
  const stage = ABC.indexOf(code[1]);
  if (stage < 0 || stage > 8) return null;
  const cubes: MissionCube[] = [];
  let i = 2;
  while (i < code.length && cubes.length < MAX_CUBES) {
    const cmd = CMDS[ABC.indexOf(code[i++])];
    const def = cmd ? COMMANDS[cmd] : null;
    if (!def) return null;
    const args: Record<string, string> = {};
    for (const a of def.args) {
      const opts = a.options();
      const k = ABC.indexOf(code[i++] ?? 'A');
      args[a.key] = opts[Math.min(opts.length - 1, Math.max(0, k))];
    }
    cubes.push({ cmd, args });
  }
  return { stage, cubes };
}
