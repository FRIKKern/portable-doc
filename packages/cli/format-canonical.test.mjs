import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Keys written in any order: blocks with text before type and id, a section holding more, inline nodes value first.
const doc = {
  blocks: [
    { text: 'Tides.', type: 'paragraph', id: 'p1' },
    {
      blocks: [
        { text: 'Boats.', id: 'p2', type: 'paragraph' },
        { content: [{ value: 'Moorings', type: 'text' }], type: 'paragraph', id: 'p3' },
      ],
      title: 'Harbour',
      type: 'section',
      id: 's1',
    },
  ],
  meta: { lang: 'en' },
  title: 'Guide',
};

test('format --canonical puts type and id first in every block, nested too, and the envelope title, meta, blocks', async () => {
  const r = await call(['format', '--canonical'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out, doc, 'values unchanged');
  assert.deepEqual(Object.keys(out), ['title', 'meta', 'blocks']);
  assert.deepEqual(Object.keys(out.blocks[0]), ['type', 'id', 'text']);
  assert.deepEqual(Object.keys(out.blocks[1]), ['type', 'id', 'blocks', 'title']);
  assert.deepEqual(Object.keys(out.blocks[1].blocks[0]), ['type', 'id', 'text']);
  assert.deepEqual(Object.keys(out.blocks[1].blocks[1]), ['type', 'id', 'content']);
  assert.deepEqual(Object.keys(out.blocks[1].blocks[1].content[0]), ['value', 'type'], 'inline nodes untouched');
  assert.deepEqual(Object.keys(out.meta), ['lang']);
  const plain = await call(['format'], JSON.stringify(doc));
  assert.equal(plain.stdout, `${JSON.stringify(doc, null, 2)}\n`, 'without --canonical keys stay in their order');
});

test('format --check --canonical fails a file whose keys are out of order, and passes it after --write --canonical', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-canonical-'));
  const file = path.join(dir, 'guide.json');
  const laid = `${JSON.stringify(doc, null, 2)}\n`;
  fs.writeFileSync(file, laid);
  assert.equal((await call(['format', '--check', file])).status, 0, 'laid out, so plain --check passes');
  const before = await call(['format', '--check', '--canonical', file]);
  assert.deepEqual([before.status, before.stdout], [1, `${file}: not formatted\n  line 2: has   "blocks": [, want   "title": "Guide",\n`]);
  assert.equal(fs.readFileSync(file, 'utf8'), laid, '--check changes nothing');
  const write = await call(['format', '--write', '--canonical', file]);
  assert.deepEqual([write.status, write.stdout], [0, `${file}: formatted\n`]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), doc);
  const after = await call(['format', '--check', '--canonical', file]);
  assert.deepEqual([after.status, after.stdout, after.stderr], [0, '', '']);
});
