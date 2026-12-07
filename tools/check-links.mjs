// Ссылки в документации: каждая относительная ссылка [текст](путь) в .md ведёт на существующий файл.
//   node tools/check-links.mjs [папка]
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(process.argv[2] || '.');
const SKIP = new Set(['node_modules', '.git', 'dist', 'reports', '_backups', '_records', '_downloads', 'public']);
const md = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    if (SKIP.has(n)) continue;
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith('.md')) md.push(p);
  }
};
walk(root);
const bad = [];
let links = 0;
for (const f of md) {
  const text = readFileSync(f, 'utf8').replace(/```[\s\S]*?```/g, '');
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const href = m[1];
    if (/^(https?:|mailto:|#)/.test(href)) continue;
    links++;
    const target = decodeURIComponent(href.split('#')[0]);
    if (!target) continue;
    if (!existsSync(resolve(dirname(f), target))) bad.push(`${f.slice(root.length + 1)} → ${href}`);
  }
}
if (bad.length) {
  console.log(`✗ битых ссылок: ${bad.length}`);
  for (const b of bad) console.log('  ' + b);
  process.exit(1);
}
console.log(`✓ ссылки в документации: ${links} в ${md.length} файлах — все ведут на файлы`);
