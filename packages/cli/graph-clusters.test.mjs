// SPDX-License-Identifier: Apache-2.0
// graph --clusters: the groups of docs that link only among themselves, largest first, the root doc's
// marked main, a bridge for each other one; --check fails on a second group, --json gives them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-graph-clusters-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['graph', ...args], io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [] }] });
function folder(name, docs) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  for (const [file, title, blocks] of docs) fs.writeFileSync(path.join(dir, file), JSON.stringify({ title, blocks }));
  return dir;
}

// index → a, a → b by wikilink; c and d link only each other, d by a wikilink to c's title. "Tide tables" and
// "Tide clocks" share "tide", so a is c's bridge. b links to nothing yet joins a's group (links count both
// ways). A folder reads its docs in name order, so index comes after a and b.
const split = folder('split', [
  ['index.json', 'Harbour', [link('./a.json')]],
  ['a.json', 'Tide tables', [wiki('Moorings')]],
  ['b.json', 'Moorings', []],
  ['c.json', 'Tide clocks', [link('./d.json#top')]],
  ['d.json', 'Clock care', [wiki('tide clocks')]],
]);
const at = (name) => path.join(split, name);

test('two clusters: a, b and index (folder order) marked main first, then c and d with a bridge from a to c', async () => {
  const r = await call([split, '--clusters']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    'cluster 1 (main)  3 docs',
    `  ${at('a.json')}`,
    `  ${at('b.json')}`,
    `  ${at('index.json')}`,
    'cluster 2  2 docs',
    `  ${at('c.json')}`,
    `  ${at('d.json')}`,
    `  bridge: link ${at('a.json')} to ${at('c.json')} (shared: tide)`,
    '2 clusters',
    '',
  ].join('\n'));
});

test('--check exits 1 with two clusters; --json gives { root, clusters } with the bridge', async () => {
  assert.equal((await call([split, '--clusters', '--check'])).status, 1);
  const r = await call([split, '--clusters', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    root: at('index.json'),
    clusters: [
      { main: true, files: ['a.json', 'b.json', 'index.json'].map(at), bridge: null },
      { main: false, files: ['c.json', 'd.json'].map(at), bridge: { from: at('a.json'), to: at('c.json'), words: ['tide'] } },
    ],
  });
});

test('--root-doc picks the main cluster even when it is smaller; no shared words bridges from the root', async () => {
  const r = await call([split, '--clusters', '--root-doc', 'c.json', '--json']);
  const { clusters } = JSON.parse(r.stdout);
  assert.deepEqual(clusters.map((c) => c.main), [false, true]);
  assert.deepEqual(clusters[0].bridge, { from: at('c.json'), to: at('a.json'), words: ['tide'] });
  const lone = folder('lone', [['index.json', 'Home', [link('./x.json')]], ['x.json', 'Start', []], ['y.json', 'Weather', []]]);
  const out = JSON.parse((await call([lone, '--clusters', '--json'])).stdout);
  assert.deepEqual(out.clusters[1].bridge, { from: path.join(lone, 'index.json'), to: path.join(lone, 'y.json'), words: [] });
});

test('a fully linked folder is one main cluster and --check exits 0', async () => {
  const whole = folder('whole', [['index.json', 'Home', [link('./a.json')]], ['a.json', 'A', [link('./b.json')]], ['b.json', 'B', [wiki('Home')]]]);
  const r = await call([whole, '--clusters', '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^cluster 1 \(main\) {2}3 docs\n/);
  assert.match(r.stdout, /\n1 cluster\n$/);
  assert.doesNotMatch(r.stdout, /bridge/);
});

test('--clusters takes no --to, --orphans, --from or drawing', async () => {
  for (const [args, words] of [
    [['--to', 'a.json'], /--clusters cannot be used with --to/],
    [['--orphans'], /--clusters cannot be used with --orphans/],
    [['--from', 'index.json'], /--from cannot be used with|--clusters cannot be used with --from/],
    [['--dot'], /--clusters cannot be used with --dot/],
  ]) {
    const r = await call([split, '--clusters', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
  }
});
