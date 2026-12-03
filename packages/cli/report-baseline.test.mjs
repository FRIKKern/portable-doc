// SPDX-License-Identifier: Apache-2.0
// report --baseline and watch --report --baseline: the problems check's baseline holds are left out of the
// lists and counted apart, by check's own fingerprints; --show-baselined lists them in their own section.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { watchFolder } from './commands/watch.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-baseline-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Three docs, one lint problem each (an image with no alt text); the baseline holds a's and b's, not c's.
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const noAlt = (n) => ({ title: `Doc ${n}`, blocks: [{ type: 'image', src: `https://example.com/${n}.png` }] });
for (const n of ['a', 'b', 'c']) fs.writeFileSync(path.join(docs, `${n}.json`), JSON.stringify(noAlt(n)));
const all = path.join(tmp, 'all-baseline.json');
// Kept inside the reported folder: it must not be reported as a doc.
const baseline = path.join(docs, 'check-baseline.json');

test('the fixture: check finds three lint problems, and a baseline of two hides two', async () => {
  const found = JSON.parse((await call(['check', docs, '--json', '--no-config'])).stdout);
  assert.deepEqual(found.map((p) => [path.basename(p.file), p.check]), [['a.json', 'lint'], ['b.json', 'lint'], ['c.json', 'lint']]);
  await call(['check', docs, '--no-config', '--write-baseline', all]);
  const entries = JSON.parse(fs.readFileSync(all, 'utf8'));
  fs.writeFileSync(baseline, JSON.stringify(entries.filter((e) => path.basename(e.file) !== 'c.json')));
  const held = JSON.parse((await call(['check', docs, '--json', '--no-config', '--baseline', baseline])).stdout);
  assert.deepEqual([held.problems.length, held.baselined], [1, 2]);
});

test('--json: one new problem listed, two counted as baselined, per doc and in the summary', async () => {
  const r = await call(['report', docs, '--json', '--no-config', '--baseline', baseline]);
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  assert.equal(data.summary.docs, 3, 'the baseline file is not a doc');
  assert.deepEqual(data.summary.problems, { validate: 0, lint: 1, links: 0 });
  assert.equal(data.summary.baselined, 2);
  assert.deepEqual(data.docs.map((d) => [path.basename(d.file), d.problems.length, d.baselined]), [['a.json', 0, 1], ['b.json', 0, 1], ['c.json', 1, 0]]);
  assert.equal(data.baselined, undefined, 'the list only with --show-baselined');
  const shown = JSON.parse((await call(['report', docs, '--json', '--no-config', '--baseline', baseline, '--show-baselined'])).stdout);
  assert.deepEqual(shown.baselined.map((p) => [path.basename(p.file), p.check]), [['a.json', 'lint'], ['b.json', 'lint']]);
  assert.equal((await call(['report', docs, '--json', '--no-config', '--baseline', baseline, '--fail-on', 'problems'])).status, 1, 'c is new');
});

test('the page lists only the new problem; --show-baselined adds the two in their own closed section', async () => {
  const page = (await call(['report', docs, '--no-config', '--baseline', baseline])).stdout;
  assert.ok(page.includes('3 docs; new problems: validate 0, lint 1, links 0; 2 baselined problems; '), page);
  assert.equal(page.match(/<li><code>lint /g).length, 1);
  assert.equal(page.match(/<p>1 baselined problem not listed\.<\/p>/g).length, 2);
  assert.ok(!page.includes('Baselined problems'));
  const full = (await call(['report', docs, '--no-config', '--baseline', baseline, '--show-baselined'])).stdout;
  const section = full.slice(full.indexOf('<h2>Baselined problems</h2>'));
  assert.match(section, /^<h2>Baselined problems<\/h2>\n<details class="baselined"><summary>2 problems the baseline accepts<\/summary>/);
  assert.equal(section.match(/<li><code>[^<]*(?:a|b)\.json<\/code>: <code>lint /g).length, 2);
});

test('with no baseline the report is unchanged; a bad baseline is exit 2; --show-baselined needs one', async () => {
  const data = JSON.parse((await call(['report', docs, '--json', '--no-config'])).stdout);
  assert.equal(data.summary.problems.lint, 3);
  assert.ok(!('baselined' in data.summary) && data.docs.every((d) => !('baselined' in d)));
  const page = (await call(['report', path.join(docs, 'c.json'), '--no-config'])).stdout;
  assert.ok(page.includes('1 doc; problems: validate 0, lint 1, links 0; ') && !page.includes('baselined'), page);
  const bad = path.join(tmp, 'bad.json');
  fs.writeFileSync(bad, '{"not": "a baseline"}');
  const r = await call(['report', docs, '--no-config', '--baseline', bad]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /a baseline is a list of/);
  assert.equal((await call(['report', docs, '--no-config', '--show-baselined'])).status, 2);
});

test('watch --report passes the baseline to the page', async () => {
  const report = path.join(tmp, 'watch.html');
  const out = [];
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (_folder, _options) => (watching(), { close() {}, on() {} });
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr: (t) => void out.push(t) };
  const done = watchFolder(docs, { noConfig: true, report, baseline, showBaselined: true }, io, { watch, clock: globalThis, stopped });
  await Promise.race([ready, done]);
  stop();
  assert.equal(await done, 0, out.join(''));
  const page = fs.readFileSync(report, 'utf8');
  assert.ok(page.includes('3 docs; new problems: validate 0, lint 1, links 0; 2 baselined problems; '), page);
  assert.ok(page.includes('<h2>Baselined problems</h2>'));
  assert.ok(out.join('').includes('total: 3 problems in 3 of 3 docs'), 'watch still prints every problem, and not the baseline as a doc');
  await assert.rejects(watchFolder(docs, { noConfig: true, baseline }, io, { watch, clock: globalThis, stopped }), /--baseline goes with --report/);
});
