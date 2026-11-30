// Имена → числа. Формула Дженкинса «по одному байту» (one-at-a-time) — та же, по
// которой большие игры превращают имена в числа (docs/карта/таблицы.md): байты UTF-8 в нижнем регистре.
// Проверки: «купе» = 3 469 732 026, «водитель» = 1 536 895 066, «седан» = 1 926 779 070.

const enc = new TextEncoder();

export function jenkins(name: string): number {
  const bytes = enc.encode(name.toLowerCase());
  let h = 0;
  for (let i = 0; i < bytes.length; i++) {
    h = (h + bytes[i]) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return h;
}

/** 1926779070 → «1 926 779 070» (узкий неразрывный пробел между тройками). */
export function groupDigits(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export const HASH_CHECKS: [string, number][] = [
  ['купе', 3469732026],
  ['водитель', 1536895066],
  ['седан', 1926779070],
];

export function selfTestHash(): string[] {
  const bad: string[] = [];
  for (const [name, want] of HASH_CHECKS) {
    const got = jenkins(name);
    if (got !== want) bad.push(`${name}: ${got} ≠ ${want}`);
  }
  return bad;
}
