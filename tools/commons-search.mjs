// Поиск свободных звуков на Wikimedia Commons (там только свободные лицензии: CC0, CC BY, CC BY-SA, PD).
//   node tools/commons-search.mjs "footsteps" [максимум секунд]
const q = process.argv[2];
const maxLen = Number(process.argv[3] ?? 120);
const UA = { 'User-Agent': 'mini-engine-asset-search/1.0 (educational project)' };
const api = (p) => fetch('https://commons.wikimedia.org/w/api.php?format=json&' + p, { headers: UA }).then((r) => r.json());
const s = await api(`action=query&list=search&srsearch=${encodeURIComponent(q + ' filetype:audio')}&srnamespace=6&srlimit=40`);
const titles = s.query.search.map((r) => r.title);
for (let i = 0; i < titles.length; i += 20) {
  const part = titles.slice(i, i + 20);
  const info = await api(`action=query&prop=imageinfo&iiprop=url|size|extmetadata|metadata&titles=${encodeURIComponent(part.join('|'))}`);
  for (const p of Object.values(info.query.pages)) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const m = ii.extmetadata ?? {};
    const len = Number((ii.metadata ?? []).find((x) => x.name === 'length')?.value ?? 0);
    if (len > maxLen) continue;
    const lic = m.LicenseShortName?.value ?? '?';
    const artist = (m.Artist?.value ?? '').replace(/<[^>]+>/g, '').trim().slice(0, 50);
    const desc = (m.ImageDescription?.value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').slice(0, 110);
    console.log(`${p.title.replace('File:', '')} | ${lic} | ${len.toFixed(1)} с | ${(ii.size / 1024).toFixed(0)} КБ | ${artist}\n    ${desc}\n    ${ii.url}`);
  }
}
