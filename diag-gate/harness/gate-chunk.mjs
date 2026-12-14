// Gate chunk (week 51): generator G at seed S, N inputs, read by one browser oracle and by each importer
// in REPOS ("label=path,label=path"). Writes OUT/<label>/<G>/<S>.jsonl (inputs with a leak, a loss or a
// throw) and .summary.json, the census format, so compare.mjs diffs any two. A finished chunk is a no-op.
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const REPOS = process.env.REPOS.split(',').map((x) => x.split('='));
const OUT = process.env.OUT;
const REPO = REPOS.at(-1)[1];
const require = createRequire(path.join(REPO, 'packages/text/package.json'));
const MarkdownIt = require('markdown-it');
const { parseFragment } = require('parse5');
const importers = [];
for (const [label, repo] of REPOS) importers.push({ label, fromMarkdown: (await import(path.join(repo, 'packages/text/index.js'))).fromMarkdown });
const HERE = path.dirname(new URL(import.meta.url).pathname);
const GEN = path.join(HERE, '..', process.env.GENDIR ?? 'gen-w50');
const sources = {
  'raw-html-fuzz': ['generate', 'generateDestinationClose', 'generateTagClose', 'generateLinkInRaw', 'generateAlt', 'generateMarks', 'generateSplits'],
  'raw-text-foreign': ['generatePage', 'generateForeign'],
  'template-content': ['generateTemplate', 'generateEarlyEnds', 'generateImgTemplateEarly'],
  'self-closed-raw': ['generateSelfClosedBlocks', 'generateForeignBlocks'],
  'raw-text-blocks': ['generateBlocks', 'generateTagAcross', 'generateBogus'],
};
const [gname, seedArg, countArg] = process.argv.slice(2);
let generate;
if (gname === 'generateRandomMarkdown' || gname === 'generateReadme') generate = (await import(path.join(HERE, 'extra-gens.mjs')))[gname];
else if (['generateJ', 'generateH', 'generateL', 'generateJM', 'generateHF', 'generateF', 'generateRS', 'generateSEL'].includes(gname)) generate = (await import(path.join(HERE, 'targeted-gens.mjs')))[gname];
else for (const [file, names] of Object.entries(sources)) if (names.includes(gname)) generate = (await import(path.join(GEN, `${file}.mjs`)))[gname];
if (!generate) throw new Error(`no generator ${gname}`);
const { seeded } = await import(path.join(REPO, 'packages/text/import-work-cases.mjs'));
const seed = Number(seedArg);
const count = Number(countArg);

const browserMarkdown = new MarkdownIt({ html: true });
// The repo oracle (raw-html-fuzz and friends): text, img alt; script and style hidden; template content
// is in .content, not childNodes, so it is hidden too.
// "gray": words a real browser also hides though the repo oracle counts them (title, noscript with
// scripting on, iframe/noembed/noframes raw text, [hidden], <head>-ish). Tagged, not counted separately.
const GRAY = new Set(['title', 'noscript', 'iframe', 'noembed', 'noframes', 'select']);
function browserWords(node, gray, acc, grayAcc) {
  if (node.nodeName === '#text') {
    for (const w of node.value.match(/w[0-9]+x/g) ?? []) (gray ? grayAcc : acc).add(w);
    return;
  }
  if (node.tagName === 'script' || node.tagName === 'style') return;
  const g = gray || GRAY.has(node.tagName) || node.attrs?.some((a) => a.name === 'hidden');
  if (node.tagName === 'img') {
    const alt = node.attrs.find((a) => a.name === 'alt')?.value ?? '';
    for (const w of alt.match(/w[0-9]+x/g) ?? []) (g ? grayAcc : acc).add(w);
    return;
  }
  for (const c of node.childNodes ?? []) browserWords(c, g, acc, grayAcc);
}
const SKIP = new Set(['type', 'href', 'src', 'url', 'lang', 'language', 'id', 'anchor', 'slug', 'ordered', 'level', 'align', 'checked', 'start']);
function importWords(value, nodeType, key, acc) {
  if (typeof value === 'string') {
    if (SKIP.has(key)) return;
    if (key === 'title' && (nodeType === 'link' || nodeType === 'image')) return;
    for (const w of value.match(/w[0-9]+x/g) ?? []) if (!acc.has(w)) acc.set(w, `${nodeType ?? '?'}.${key}`);
    return;
  }
  if (Array.isArray(value)) { for (const v of value) importWords(v, nodeType, key, acc); return; }
  if (value && typeof value === 'object') {
    const t = typeof value.type === 'string' ? value.type : nodeType;
    for (const [k, v] of Object.entries(value)) importWords(v, t, k, acc);
  }
}

const next = seeded(seed);
const dirOf = (label) => path.join(OUT, label, gname);
const summaryOf = (label) => path.join(dirOf(label), `${seed}.summary.json`);
if (importers.every(({ label }) => existsSync(summaryOf(label)))) process.exit(0);
for (const { label } of importers) mkdirSync(dirOf(label), { recursive: true });
const state = importers.map(() => ({ lines: [], sum: { gen: gname, seed, count, inputs: 0, visibleWords: 0, grayWords: 0, importedWords: 0, leakWords: 0, lossWords: 0, grayLossWords: 0,
  leakInputs: 0, lossInputs: 0, throws: 0, maxMs: 0, ms: 0 } }));
for (let i = 0; i < count; i++) {
  const src = generate(next);
  const vis = new Set();
  const gray = new Set();
  browserWords(parseFragment(browserMarkdown.render(src)), false, vis, gray);
  for (const w of vis) gray.delete(w);
  importers.forEach(({ fromMarkdown }, k) => {
    const { lines, sum } = state[k];
    sum.inputs++;
    const t = performance.now();
    let imp;
    try {
      imp = new Map();
      importWords(fromMarkdown(src), undefined, undefined, imp);
    } catch (e) {
      sum.throws++;
      lines.push(JSON.stringify({ i, src, throw: String(e?.stack ?? e).slice(0, 400) }));
      return;
    }
    const dt = performance.now() - t;
    sum.ms += dt;
    if (dt > sum.maxMs) sum.maxMs = dt;
    sum.visibleWords += vis.size;
    sum.grayWords += gray.size;
    sum.importedWords += imp.size;
    const leak = [...imp.keys()].filter((w) => !vis.has(w) && !gray.has(w));
    const grayShown = [...imp.keys()].filter((w) => gray.has(w));
    const loss = [...vis].filter((w) => !imp.has(w));
    const grayLoss = [...gray].filter((w) => !imp.has(w));
    sum.leakWords += leak.length;
    sum.lossWords += loss.length;
    sum.grayLossWords += grayLoss.length;
    if (leak.length) sum.leakInputs++;
    if (loss.length) sum.lossInputs++;
    if (leak.length || loss.length || grayLoss.length) {
      const rec = { i, src };
      if (leak.length) { rec.leak = leak; rec.leakAt = Object.fromEntries(leak.map((w) => [w, imp.get(w)])); }
      if (loss.length) rec.loss = loss;
      if (grayLoss.length) rec.grayLoss = grayLoss;
      if (grayShown.length) rec.grayShown = grayShown;
      lines.push(JSON.stringify(rec));
    }
  });
}
importers.forEach(({ label }, k) => {
  const { lines, sum } = state[k];
  sum.ms = Math.round(sum.ms);
  const dir = dirOf(label);
  writeFileSync(path.join(dir, `${seed}.jsonl.tmp`), lines.join('\n') + (lines.length ? '\n' : ''));
  renameSync(path.join(dir, `${seed}.jsonl.tmp`), path.join(dir, `${seed}.jsonl`));
  writeFileSync(summaryOf(label), JSON.stringify(sum));
});
