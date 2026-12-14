// Per generator: leaked/lost words for A → B, B's new leaks/losses vs A (per input, exact word sets), fixed,
// throws. Args: dataDir [A=main] [B=fix]. Writes <dataDir>/new-words-<A>-<B>.json.
import fs from 'node:fs'; import path from 'node:path';
const [D, A = 'main', B = 'fix'] = process.argv.slice(2);
const load = (label, g) => { const m = new Map(); const gd = path.join(D, label, g); let thr = 0, inputs = 0;
  for (const f of fs.readdirSync(gd)) { if (f.endsWith('.summary.json')) { const s = JSON.parse(fs.readFileSync(path.join(gd, f))); thr += s.throws; inputs += s.inputs; continue; }
    if (!f.endsWith('.jsonl')) continue; for (const x of fs.readFileSync(path.join(gd, f), 'utf8').split('\n')) if (x) { const o = JSON.parse(x); m.set(`${f.split('.')[0]}|${o.i}`, o); } }
  return { m, thr, inputs }; };
const count = (m, kind) => { let n = 0; for (const o of m.values()) n += (o[kind] ?? []).length; return n; };
const diff = (a, b, kind, g, out) => { let n = 0; for (const [k, y] of b) { const xa = new Set(a.get(k)?.[kind] ?? []); const nu = (y[kind] ?? []).filter((w) => !xa.has(w)); if (nu.length) { n += nu.length; out.push({ g, k, kind, words: nu, src: y.src }); } } return n; };
const rows = []; const news = []; const tot = Array(8).fill(0); let totIn = 0, totThr = 0;
for (const g of fs.readdirSync(path.join(D, B)).sort()) {
  const [a, b] = [A, B].map((l) => load(l, g));
  const r = [count(a.m, 'leak'), count(b.m, 'leak'), count(a.m, 'loss'), count(b.m, 'loss'),
    diff(a.m, b.m, 'leak', g, news), diff(a.m, b.m, 'loss', g, news), diff(b.m, a.m, 'leak', g, []), diff(b.m, a.m, 'loss', g, [])];
  r.forEach((v, i) => (tot[i] += v)); totIn += b.inputs; totThr += a.thr + b.thr; rows.push([g, b.inputs, r, a.thr + b.thr]);
}
const fmt = ([g, n, r, thr]) => `| ${g} | ${n.toLocaleString('en')} | ${r[0]} → **${r[1]}** | ${r[2]} → **${r[3]}** | **${r[4]}** / **${r[5]}** | ${r[6]} / ${r[7]} | ${thr} |`;
console.log(`| generator | inputs | leaked ${A} → ${B} | lost ${A} → ${B} | new leaks / new losses | leaks / losses fixed | throws |`);
console.log('|---|---:|---:|---:|---:|---:|---:|');
for (const r of rows) console.log(fmt(r));
console.log(fmt(['**all**', totIn, tot, totThr]));
fs.writeFileSync(path.join(D, `new-words-${A}-${B}.json`), JSON.stringify(news, null, 1));
