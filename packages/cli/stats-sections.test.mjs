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

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
// An intro of 4 words, then two h2 sections of 10 and 500 words, heading text included.
const doc = {
  blocks: [
    { type: 'paragraph', text: 'Welcome to the harbour.' },
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', text: words(9) },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'paragraph', text: words(499) },
  ],
};
const flat = { blocks: [{ type: 'paragraph', text: 'No headings here.' }] };

test('stats --sections gives words, minutes and blocks for each top-level section', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-sections-'));
  const file = path.join(dir, 'harbour.json');
  const other = path.join(dir, 'flat.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(other, JSON.stringify(flat));

  const text = await call(['stats', '--sections', file]);
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.split('\n');
  assert.match(lines[0], /^.*harbour\.json: 5 blocks/);
  assert.deepEqual(lines.slice(1), [
    '  (intro): 4 words, 1 min read, 1 block',
    '  Tides: 10 words, 1 min read, 2 blocks',
    '  Moorings: 500 words, 3 min read, 2 blocks',
    '',
  ]);

  const json = await call(['stats', '--sections', '--json', file]);
  assert.equal(json.status, 0, json.stderr);
  const got = JSON.parse(json.stdout);
  assert.equal(got.words, 514);
  assert.deepEqual(got.sections, [
    { heading: null, path: '/blocks/0', words: 4, minutes: 1, blocks: 1 },
    { heading: 'Tides', path: '/blocks/1', words: 10, minutes: 1, blocks: 2 },
    { heading: 'Moorings', path: '/blocks/3', words: 500, minutes: 3, blocks: 2 },
  ]);

  const none = await call(['stats', '--sections', '--json'], JSON.stringify(flat));
  assert.equal(none.status, 0, none.stderr);
  assert.deepEqual(JSON.parse(none.stdout).sections, [{ heading: null, path: '/blocks/0', words: 3, minutes: 1, blocks: 1 }]);

  // The shallowest heading level present is the cut: an h3 before the first h2 is intro.
  const mixed = { blocks: [{ type: 'h3', text: 'Aside' }, { type: 'h2', text: 'Main' }, { type: 'h3', text: 'Detail' }] };
  const cut = await call(['stats', '--sections', '--json'], JSON.stringify(mixed));
  assert.deepEqual(
    JSON.parse(cut.stdout).sections.map((s) => [s.heading, s.path, s.blocks]),
    [[null, '/blocks/0', 1], ['Main', '/blocks/1', 2]],
  );

  // More than one doc: each doc's sections under its own line, then the total.
  const many = await call(['stats', '--sections', file, other]);
  assert.equal(many.status, 0, many.stderr);
  const rows = many.stdout.split('\n');
  assert.equal(rows.length, 8);
  assert.match(rows[0], /harbour\.json: /);
  assert.equal(rows[3], '  Moorings: 500 words, 3 min read, 2 blocks');
  assert.match(rows[4], /flat\.json: /);
  assert.equal(rows[5], '  (intro): 3 words, 1 min read, 1 block');
  assert.match(rows[6], /^total: 2 docs/);
  const manyJson = JSON.parse((await call(['stats', '--sections', '--json', dir])).stdout);
  assert.equal(manyJson.docs.length, 2);
  for (const d of manyJson.docs) assert.ok(Array.isArray(d.sections), d.file);
  assert.equal(manyJson.total.sections, undefined);

  // Without the flag nothing changes.
  const plain = await call(['stats', '--json', file]);
  assert.equal(JSON.parse(plain.stdout).sections, undefined);
  fs.rmSync(dir, { recursive: true });
});
