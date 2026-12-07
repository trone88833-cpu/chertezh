// «Миссии от зрителей»: файлы missions/*.txt попадают в приложение при сборке (как текст, не как код).
// Каждая миссия разбирается тем же безопасным разборщиком, что и миссия текстом в редакторе.
import { textToMission, type MissionCube } from '../core/missiontext';

export type CommunityMission = { file: string; name: string; author: string; about: string; stage: number; cubes: MissionCube[]; errors: string[] };

const FILES = import.meta.glob('/missions/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function communityMissions(): CommunityMission[] {
  return Object.entries(FILES)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, text]) => {
      const file = path.split('/').pop() ?? path;
      const head = textToMission(text, 99).meta;
      const stage = Math.min(8, Math.max(0, Number(head['этап']) || 8));
      const r = textToMission(text, stage);
      const errors = r.errors.map((e) => `строка ${e.line}: ${e.text}`);
      if (!head['название']) errors.push('нет «// название: …»');
      if (!head['автор']) errors.push('нет «// автор: …»');
      if (!r.cubes.length) errors.push('в миссии нет ни одного приказа');
      return { file, name: head['название'] ?? file, author: head['автор'] ?? '—', about: head['описание'] ?? '', stage, cubes: r.cubes, errors };
    });
}
