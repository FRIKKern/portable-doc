// SPDX-License-Identifier: Apache-2.0
// graph --from <doc> --max-depth N: each doc's clicks from a start page, the ones too deep and the ones
// no path reaches, each with its shortest path; --check fails on either, --json gives the rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-graph-reach-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['graph', ...args], io);
  return r;
}

const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const at = (name) => path.join(docs, name);
const link = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: href }] }] });
const write = (name, title, blocks) => fs.writeFileSync(at(name), JSON.stringify({ title, blocks }));
// index → a by a relative address with an #anchor, a → b by a wikilink, b → c and back to a; d is linked from nowhere.
write('index.json', 'Index', [link('./a.json#start')]);
write('a.json', 'A', [{ type: 'paragraph', content: [{ type: 'wikilink', target: 'B', children: [] }] }]);
write('b.json', 'B', [link('./c.json'), link('./a.json')]);
write('c.json', 'C', [link('./c.json#top')]);
write('d.json', 'D', [link('./index.json')]);

test('--from index --max-depth 2 gives depths 1, 2 and 3, c beyond with its path, d unreachable', async () => {
  const r = await call([docs, '--from', 'index.json', '--max-depth', '2']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    `${at('index.json')}  0  Index`,
    `${at('a.json')}  1  Index → A`,
    `${at('b.json')}  2  Index → A → B`,
    `${at('c.json')}  3  Index → A → B → C  (beyond 2)`,
    `${at('d.json')}  unreachable`,
    `1 beyond 2 clicks, 1 unreachable from ${at('index.json')}`,
    '',
  ].join('\n'));
  const open = await call([docs, '--from', 'index.json']);
  assert.equal(open.stdout.split('\n').at(-2), `1 unreachable from ${at('index.json')}`);
  assert.doesNotMatch(open.stdout, /beyond/);
});

test('--check exits 1 for a doc too deep or unreachable, 0 when every doc is within reach', async () => {
  assert.equal((await call([docs, '--from', 'index.json', '--max-depth', '2', '--check'])).status, 1);
  assert.equal((await call([docs, '--from', 'index.json', '--max-depth', '3', '--check'])).status, 1);
  const four = ['index.json', 'a.json', 'b.json', 'c.json'].map(at);
  assert.equal((await call([...four, '--from', 'index.json', '--max-depth', '2', '--check'])).status, 1);
  const ok = await call([...four, '--from', 'index.json', '--max-depth', '3', '--check']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /0 beyond 3 clicks, 0 unreachable from /);
});

test('--json gives { file, depth, path } rows, the docs beyond and the unreachable', async () => {
  const r = await call([docs, '--from', 'index.json', '--max-depth', '2', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.from, at('index.json'));
  assert.equal(out.maxDepth, 2);
  assert.deepEqual(out.rows, [
    { file: at('index.json'), depth: 0, path: [at('index.json')] },
    { file: at('a.json'), depth: 1, path: ['index.json', 'a.json'].map(at) },
    { file: at('b.json'), depth: 2, path: ['index.json', 'a.json', 'b.json'].map(at) },
    { file: at('c.json'), depth: 3, path: ['index.json', 'a.json', 'b.json', 'c.json'].map(at) },
  ]);
  assert.deepEqual(out.beyond, [at('c.json')]);
  assert.deepEqual(out.unreachable, [at('d.json')]);
  const checked = await call([docs, '--from', 'index.json', '--max-depth', '2', '--json', '--check']);
  assert.equal(checked.status, 1);
  assert.deepEqual(JSON.parse(checked.stdout), out);
});

test('--max-depth and --check need --from; --from takes no --to, --orphans or drawing; a bad value is exit 2', async () => {
  for (const [args, words] of [
    [['--max-depth', '2'], /--max-depth works only with --from/],
    [['--check'], /--check works only with --from/],
    [['--from', 'index.json', '--orphans'], /--from cannot be used with --orphans/],
    [['--from', 'index.json', '--to', 'a.json'], /--from cannot be used with --to/],
    [['--from', 'index.json', '--dot'], /--from cannot be used with --dot/],
    [['--from', 'index.json', '--max-depth', 'two'], /--max-depth takes a whole number/],
    [['--from', 'indx.json'], /--from indx\.json is not a doc in the graph; did you mean index\.json\?/],
  ]) {
    const r = await call([docs, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
  }
});
