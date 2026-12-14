// THROWAWAY (diag branch only, never merged): the week-51 fuzz gate on a GitHub runner. The harness is census
// v2's gate-chunk.mjs (copied from the Air's pd-fuzz-w51-air). main = 0c7385c7 (git archive), fix = this tree.
// Seeds 3109/9101 on shard 1, 4242/1234 on shard 2; 3 chunks at once; exact per-input maps.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(HERE, '..');
const shard = Number(/--shard=(\d)\//.exec(process.argv.join(' '))?.[1] ?? 1);
const seeds = shard === 1 ? [3109, 9101] : [4242, 1234];
const main = path.join(root, '.gate-main');
rmSync(main, { recursive: true, force: true });
mkdirSync(main);
execFileSync('sh', ['-c', `git archive 0c7385c78124d9c41cb4a45159409d976284e55b packages/text scripts/lib | tar -x -C "${main}"`], { cwd: root });
const OUT = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'gate');
rmSync(OUT, { recursive: true, force: true });
const gens = ['generateSEL:5000', 'generateRS:5000', 'generateRandomMarkdown:10000', 'generateReadme:10000', 'generateF:5000', 'generateHF:5000', 'generateH:5000',
  'generate:5000', 'generateDestinationClose:5000', 'generateTagClose:5000', 'generateLinkInRaw:5000', 'generateAlt:5000', 'generateMarks:5000', 'generateSplits:5000',
  'generatePage:5000', 'generateForeign:5000', 'generateTemplate:5000', 'generateEarlyEnds:5000', 'generateImgTemplateEarly:5000',
  'generateSelfClosedBlocks:5000', 'generateForeignBlocks:5000', 'generateBlocks:5000', 'generateTagAcross:5000', 'generateBogus:5000',
  'generateJ:5000', 'generateL:5000', 'generateJM:5000'];
const list = gens.flatMap((g) => seeds.map((s) => [g.split(':')[0], String(s), g.split(':')[1]]));
const env = { ...process.env, OUT, REPOS: `main=${main},fix=${root}` };
const t0 = Date.now();
console.log(`gate shard ${shard}: ${list.length} chunks, seeds ${seeds}, ${os.cpus().length} cpus`);
let fails = 0;
const one = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(HERE, 'harness/gate-chunk.mjs'), ...args], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  p.stderr.on('data', (d) => (err += d));
  p.on('close', (code) => {
    if (code !== 0) { fails++; console.log(`FAIL ${args.join(' ')} rc=${code} ${err.slice(-300)}`); }
    resolve();
  });
});
const queue = [...list];
await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await one(queue.shift()); }));
console.log(`gate shard ${shard}: done in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${fails} FAIL`);
console.log(execFileSync(process.execPath, [path.join(HERE, 'tools/pair-table.mjs'), OUT, 'main', 'fix'], { encoding: 'utf8' }));
const news = JSON.parse(readFileSync(path.join(OUT, 'new-words-main-fix.json'), 'utf8'));
console.log(`NEWWORDS ${JSON.stringify(news.map((x) => ({ g: x.g, k: x.k, kind: x.kind, words: x.words })))}`);
for (const label of ['main', 'fix']) for (const g of readdirSync(path.join(OUT, label)).sort()) for (const f of readdirSync(path.join(OUT, label, g)).filter((f) => f.endsWith('.jsonl')).sort())
  console.log(`MAP ${label}/${g}/${f} ${createHash('sha1').update(readFileSync(path.join(OUT, label, g, f))).digest('hex').slice(0, 12)}`);
rmSync(main, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
