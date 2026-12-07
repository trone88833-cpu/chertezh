// Проверка чистоты открытой версии — по ВСЕЙ истории, а не только по последнему коммиту:
// каждый файл каждого коммита, пути файлов, тексты коммитов и меток. Нашла чужое — печатает, где, и
// падает с кодом 1. Сами запрещённые слова лежат здесь закодированными (base64), чтобы проверка
// не находила саму себя.
//   node tools/check-clean.mjs [папка-репозитория]
import { execFileSync, spawnSync } from 'node:child_process';

const ENCODED = {"all":[{"s":"W9Ck0YRd0YDQsNC90LrQu9C40L0=","f":""},{"s":"W9Cc0Lxd0LDQudC60Ls=","f":""},{"s":"XGJbRmZdcmFua2xpblxi","f":""},{"s":"XGJbTW1daWNoYWVsXGI=","f":""},{"s":"YXJtZW5pYW4=","f":"i"},{"s":"QkpYTHxBUk1fPzN8bWlzc2FybXxERVNfU2hvd3Jvb218Q0FSU0hPV1JPT00=","f":"i"},{"s":"CChJU19QT0lOVF9JTl9BTkdMRURfQVJFQXxHRVRfT0ZGU0VUX0ZST01fRU5USVRZX0lOX1dPUkxEX0NPT1JEU3xHRVRfV0VBUE9OVFlQRV9NT0RFTHxDUkVBVEVfTkVXX1NDUklQVEVEX0NPTlZFUlNBVElPTnxBRERfTElORV9UT19DT05WRVJTQVRJT058U1RBUlRfU0NSSVBUX1BIT05FX0NPTlZFUlNBVElPTnxTRVRfUEVEX0lOX1ZFSElDTEVfQ09OVEVYVHxTRVRfUEVEX1RPX1JBR0RPTEwpCA==","f":""},{"s":"0JIg0LrQvtC00LUgR1RBfNCyIEdUQSA1INGC0LDQug==","f":"i"},{"s":"XlxzKmNvZGVMaW5lOg==","f":""},{"s":"XGIocHJlbWllcnxhZGRlcilcYg==","f":""},{"s":"XGIoUkVRVUVTVF9NT0RFTHxIQVNfTU9ERUxfTE9BREVEfENSRUFURV9WRUhJQ0xFfEdFVF9IQVNIX0tFWXxSRVFVRVNUX0NMSVBfU0VUfEhBU19DTElQX1NFVF9MT0FERUR8U0VUX1BFRF9bQS1aX10rfFRBU0tfW0EtWl9dK3xTVEFSVF9BVURJT19TQ0VORXxUUklHR0VSX01VU0lDX0VWRU5UfFBSRVBBUkVfTVVTSUNfRVZFTlR8Q1JFQVRFX0NPTlZFUlNBVElPTnxJU19TQ1JJUFRFRF9DT05WRVJTQVRJT05fT05HT0lOR3xBUFBMWV9GT1JDRV9UT19FTlRJVFl8U0VUX1NUQVRFX09GX1JBWUZJUkVfTUFQX09CSkVDVHxHRVRfUkFZRklSRV9NQVBfT0JKRUNUfEZPUkNFX1VTRV9BVURJT19HQU1FX09CSkVDVHxTRVRfUE9SVEFMX1NFVFRJTkdTX09WRVJSSURFfFNFVF9DT05UUk9MX1NIQUtFfEFUVEFDSF9FTlRJVFlfVE9fRU5USVRZfEdFVF9QRURfQk9ORV9JTkRFWHxQTEFZRVJfUEVEX0lEKVxi","f":""},{"s":"XGJXQUlUXChcZCtcKQ==","f":""},{"s":"W9Ce0L5d0YHQu9C+0LbQvdC10L3QuA==","f":""},{"s":"W9CX0Ldd0LDRgtGA0YPQtNC90LXQvdC4","f":""},{"s":"b3Nsb3pobnxvc2xvem5lbg==","f":"i"},{"s":"emF0cnVkbg==","f":"i"},{"s":"W9Cg0YBd0LDQsdC+0Yco0LXQtXzQtdC1INC40LzRj3zQtdC1INC90LDQt9Cy0LDQvdC40LUpXGIuezAsM30o0LjQvNGPfNC90LDQt9Cy0LDQvdC40LUpfNCf0L7QutCwINGA0LDQsdC+0YfQtdC1fFvQmNC4XdC80Y8g0LTQstC40LbQutCwIOKAlCDRgNCw0LHQvtGH0LXQtXzRgNCw0LHQvtGH0LXQtSDQuNC80Y8=","f":""},{"s":"0KfQldCg0KLQgdCWIGF1dGhvcnM=","f":""},{"s":"ZnJbYWVdbmtsW2l5XW58ZnJlbmts","f":"i"},{"s":"XGJtYVtpeV1rbA==","f":"i"},{"s":"W9CU0LRd0LDQvdC40LjQu3xkYW5paWw=","f":"i"},{"s":"d29ya2NsYXVkZXxbVXVdc2Vyc1tcXC9dVVNFUlxifFvQnNC8XdC+0Y8g0YHQtdGC0LrQsA==","f":""},{"s":"W9CQ0LBd0YDQtdC90LTQvXxbR2ddb29nbGUgP1vQlNC0XdC40YHQug==","f":""},{"s":"W1x3ListXStAKD8hZXhhbXBsZVwuaW52YWxpZFxiKVtBLVphLXowLTktXStcLltBLVphLXowLTkuLV0r","f":""}],"code":[{"s":"XGJHVEFcYg==","f":"i"},{"s":"W1JyXW9ja3N0YXI=","f":""},{"s":"XGJSQUdFXGI=","f":""},{"s":"W1R0XWFrZS0/W1R0XXdv","f":""},{"s":"W0VlXXVwaG9yaWE=","f":""},{"s":"W1JyXWF5ZmlyZQ==","f":""},{"s":"W05uXWF0dXJhbCA/W01tXW90aW9u","f":""},{"s":"W9CS0LJd0LDQudGBLT9b0KHRgV3QuNGC0Lg=","f":""},{"s":"W9Cb0Ltd0L7RgS1b0KHRgV3QsNC90YLQvtGB","f":""},{"s":"W0NjXW9kZVtXd11hbGtlcg==","f":""},{"s":"XGJqb2FhdFxi","f":""},{"s":"TW9kdWxhclN5bnRo","f":""}],"docs":[{"s":"XlJFQURNRShcLmVuKT9cLm1kJA==","f":""},{"s":"XmRvY3NcLw==","f":""},{"s":"XkNIQUxMRU5HRVNcLm1kJA==","f":""},{"s":"Xk5PVElDRVwubWQk","f":""},{"s":"XlwuZ2l0aHViXC9JU1NVRV9URU1QTEFURVwv","f":""}],"allow":["aHR0cHM6Ly9naXRodWIuY29tL3Ryb25lODg4MzMtY3B1L2NoZXJ0ZXpo","aHR0cHM6Ly90Lm1lL2NoZXJ0ZXpoX2VuZ2luZV9ib3QvbXlhcHA="]};

async function patterns() {
  if (ENCODED) {
    const d = (s) => Buffer.from(s, 'base64').toString('utf8');
    const re = (x) => new RegExp(d(x.s), x.f);
    return { all: ENCODED.all.map(re), code: ENCODED.code.map(re), docs: ENCODED.docs.map(re), allow: (ENCODED.allow ?? []).map(d) };
  }
  const r = await import('./rules.mjs');
  return { all: r.FORBIDDEN_EVERYWHERE, code: r.FORBIDDEN_IN_CODE, docs: r.DOCS_ALLOWED, allow: [] };
}

const dir = process.argv[2] || '.';
const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
const P = await patterns();
const bad = [];
const test = (where, text, inDocs) => {
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    // адреса автора (репозиторий, бот, канал, видео) — не чужое: их убираем из строки перед проверкой
    let l = raw;
    for (const a of P.allow) l = l.split(a).join('');
    for (const re of P.all) if (re.test(l)) bad.push(`${where}:${i + 1}: ${l.trim().slice(0, 140)}`);
    if (!inDocs) for (const re of P.code) if (re.test(l)) bad.push(`${where}:${i + 1}: ${l.trim().slice(0, 140)}`);
  });
};

// 1. все файлы всех коммитов (каждое содержимое — один раз)
const objs = git('rev-list', '--all', '--objects')
  .split('\n')
  .filter(Boolean)
  .map((l) => {
    const k = l.indexOf(' ');
    return k < 0 ? null : { id: l.slice(0, k), path: l.slice(k + 1) };
  })
  .filter(Boolean);
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|md|html|css|py|sh|yml|yaml|txt|glsl|svg)$|(^|\/)(LICENSE|\.gitignore)$/i;
let files = 0;
for (const o of objs) {
  test(`путь ${o.path}`, o.path, false);
  if (!TEXT.test(o.path)) continue;
  const r = spawnSync('git', ['-C', dir, 'cat-file', '-p', o.id], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) continue; // это папка, а не файл
  files++;
  test(o.path, r.stdout, P.docs.some((re) => re.test(o.path)));
}
// 2. тексты коммитов, имена и тексты меток
test('текст коммита', git('log', '--all', '--format=%H %an <%ae>%n%B'), false);
test('метки', git('tag', '-l', '-n99'), false);

const uniq = [...new Set(bad)];
if (uniq.length) {
  console.log(`✗ чужое найдено в ${uniq.length} местах:`);
  for (const b of uniq.slice(0, 80)) console.log('  ' + b);
  process.exit(1);
}
const commits = git('rev-list', '--all').split('\n').filter(Boolean).length;
console.log(`✓ чисто: ${commits} коммитов, ${files} файлов (каждое содержимое по разу), тексты коммитов и меток`);
