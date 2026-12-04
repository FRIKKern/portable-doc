// SPDX-License-Identifier: Apache-2.0
// stats --by tag, kind and owner sum the docs per tag (meta.tags and #tags), doc kind and owner with the same counters
// as stats; a doc with several tags counts under each, with a note, and a doc with none goes under (none).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stats-by-tag-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (n) => ({ type: 'paragraph', text: Array.from({ length: n }, (_, i) => `word${i}`).join(' ') });
const doc = (n, meta) => ({ title: 'Doc', meta, blocks: [para(n)] });
const tagged = (n, name) => ({ title: 'Doc', blocks: [{ type: 'paragraph', content: [{ type: 'tag', name }] }, para(n)] });
// Five docs: start and boats share onboarding, boats also has boats; tides is tagged inline; keys has nothing.
const TREE = {
  'start.json': doc(10, { tags: ['onboarding'], kind: 'guide', owner: 'docs-team' }),
  'boats.json': doc(30, { tags: ['onboarding', 'boats'], kind: 'guide', owner: 'harbour' }),
  'tides.json': tagged(20, 'boats'),
  'rfc.json': doc(40, { tags: ['boats'], kind: 'rfc', owner: 'harbour' }),
  'keys.json': doc(5),
};

let n = 0;
function tree() {
  const root = path.join(tmp, `docs-${n++}`);
  fs.mkdirSync(root);
  for (const [name, d] of Object.entries(TREE)) fs.writeFileSync(path.join(root, name), `${JSON.stringify(d, null, 2)}\n`);
  return root;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['stats', ...args], io);
  return r;
}

// What plain stats --json counts for these docs of the tree: the total of more than one, or the one doc.
const subset = async (root, names) => {
  const out = JSON.parse((await call([...names.map((f) => path.join(root, f)), '--json'])).stdout);
  return { docs: names.length, ...(out.total ?? out) };
};
const pick = ({ docs, words, headings, links, images, minutes }) => ({ docs, words, headings, links, images, minutes });

test('--by tag lists each tag, most words first, and notes the overlap', async () => {
  const root = tree();
  const r = await call([root, '--by', 'tag']);
  assert.equal(r.status, 0, r.stderr);
  // Each group's words are what stats counts for its docs (a #tag's own word too).
  const boats = await subset(root, ['boats.json', 'tides.json', 'rfc.json']);
  const onboarding = await subset(root, ['start.json', 'boats.json']);
  const none = await subset(root, ['keys.json']);
  const lines = r.stdout.split('\n');
  assert.match(lines[0], new RegExp(`^boats: 3 docs, ${boats.words} words, `));
  assert.match(lines[1], new RegExp(`^onboarding: 2 docs, ${onboarding.words} words, `));
  assert.match(lines[2], new RegExp(`^\\(none\\): 1 doc, ${none.words} words, `));
  assert.match(lines[3], /^total: 5 docs, /);
  assert.equal(lines[4], 'note: a doc with more than one tag counts under each, so the groups add up to more than the total');
});

test('--json gives { by, groups, total, overlap } with the numbers stats gives each subset', async () => {
  const root = tree();
  const out = JSON.parse((await call([root, '--by', 'tag', '--json'])).stdout);
  assert.equal(out.by, 'tag');
  assert.equal(out.overlap, true);
  assert.deepEqual(out.groups.map((g) => g.group), ['boats', 'onboarding', '(none)']);
  assert.deepEqual(pick(out.groups[0]), pick(await subset(root, ['boats.json', 'tides.json', 'rfc.json'])));
  assert.deepEqual(pick(out.groups[1]), pick(await subset(root, ['start.json', 'boats.json'])));
  assert.deepEqual(Object.keys(out.groups[0]), ['group', 'docs', 'words', 'headings', 'links', 'images', 'minutes']);
  assert.equal(out.total.docs, 5);
});

test('--by kind groups by meta.kind, (none) for a doc without one; --markdown heads the column Kind', async () => {
  const root = tree();
  const out = JSON.parse((await call([root, '--by', 'kind', '--json'])).stdout);
  const none = await subset(root, ['tides.json', 'keys.json']);
  assert.deepEqual(out.groups.map((g) => g.group), ['guide', 'rfc', '(none)']);
  assert.deepEqual(out.groups.map(pick), [await subset(root, ['start.json', 'boats.json']), await subset(root, ['rfc.json']), none].map(pick));
  assert.equal(out.overlap, false);
  const md = await call([root, '--by', 'kind', '--markdown']);
  assert.match(md.stdout, /^\| Kind \| Docs \| Words \|/);
  assert.doesNotMatch(md.stdout, /note:/);
});

test('--by kind takes the portable-doc.json kind whose match takes a doc without meta.kind', async () => {
  const root = tree();
  fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify({ root: true, kinds: { reference: { match: 'keys.json', sections: [{ heading: 'Keys' }] } } }));
  const was = process.cwd();
  process.chdir(root);
  try {
    const out = JSON.parse((await call([root, '--by', 'kind', '--json'])).stdout);
    assert.deepEqual(out.groups.find((g) => g.group === 'reference')?.docs, 1);
    assert.deepEqual(out.groups.find((g) => g.group === '(none)')?.docs, 1); // tides: no meta, no match
  } finally {
    process.chdir(was);
  }
});

test('--by owner uses meta.owner', async () => {
  const root = tree();
  const out = JSON.parse((await call([root, '--by', 'owner', '--json'])).stdout);
  assert.deepEqual(out.groups.map((g) => g.group), ['harbour', '(none)', 'docs-team']);
  assert.deepEqual(out.groups.map(pick), [await subset(root, ['boats.json', 'rfc.json']), await subset(root, ['tides.json', 'keys.json']), await subset(root, ['start.json'])].map(pick));
});

test('--by tag with --depth, --since or stdin is a usage error', async () => {
  const root = tree();
  for (const args of [[root, '--by', 'tag', '--depth', '2'], [root, '--by', 'owner', '--since', 'HEAD'], [root, '--by', 'kind', '--csv'], ['-', '--by', 'tag']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});
