import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Lines 1-4 are front matter; the split item `c` is line 4 of the rest, so line 8 of the note.
const note = '---\ntitle: My note\ntags: draft, ideas\n---\n- a\n  - b\n\n  c\n';

test('a note\'s front matter title becomes the doc\'s title, other keys go under meta (tags as a list), and no divider is left for it', async () => {
  const r = await call(['import'], note);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'My note');
  assert.deepEqual(doc.meta, { tags: ['draft', 'ideas'] });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['list']);
  assert.equal(JSON.stringify(doc).includes('divider'), false);
  assert.equal((await call(['validate'], r.stdout)).status, 0);
});

test('a notice past the front matter still names its line in the note', async () => {
  const r = await call(['import'], note);
  assert.equal(r.stderr, '<stdin>:8: list_item_split at /blocks/0/items/1\n');
  const json = JSON.parse((await call(['import', '--json'], note)).stdout);
  assert.deepEqual(json.notices.map((n) => [n.code, n.line]), [['list_item_split', 8]]);
});

test('front matter that is not all plain strings imports as before, with a front_matter_kept notice', async () => {
  const odd = '---\ntitle: My note\ntags: [1, 2]\n---\nText\n';
  const json = JSON.parse((await call(['import', '--json'], odd)).stdout);
  assert.equal(json.doc.title, undefined);
  assert.equal(json.doc.blocks[0].type, 'divider');
  assert.deepEqual(json.notices[0], { code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: 4, fix: 'write each key as key: plain text' });
  assert.deepEqual(Object.keys(JSON.parse((await call(['import'], 'Text\n')).stdout)), ['blocks']);
});
