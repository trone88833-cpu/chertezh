// Скачать файлы с Wikimedia Commons по имени (по очереди, с паузой — иначе сервер отвечает ошибкой).
//   node tools/commons-get.mjs <папка> "Имя файла.ogg" ["Ещё.ogg" ...]
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, ...names] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const UA = { 'User-Agent': 'mini-engine-asset-search/1.0 (educational project)' };
for (const [i, n] of names.entries()) {
  if (i) await new Promise((r) => setTimeout(r, 7000));
  const f = n.replace(/ /g, '_');
  const h = createHash('md5').update(f).digest('hex');
  const url = `https://upload.wikimedia.org/wikipedia/commons/${h[0]}/${h.slice(0, 2)}/${encodeURIComponent(f)}`;
  const r = await fetch(url, { headers: UA });
  const buf = Buffer.from(await r.arrayBuffer());
  const type = r.headers.get('content-type') ?? '';
  if (!r.ok || type.includes('html')) {
    console.log(`✗ ${n}: ${r.status} ${type}`);
    continue;
  }
  writeFileSync(join(dir, f), buf);
  console.log(`✓ ${n}: ${(buf.length / 1024).toFixed(0)} КБ`);
}
