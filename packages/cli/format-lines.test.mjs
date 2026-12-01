import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { linesText } from './format-lines.js';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [
    { type: 'heading', id: 'h1', level: 2, text: 'Tides' },
    { type: 'paragraph', id: 'p1', text: 'High water at noon.' },
    { type: 'section', id: 's1', title: 'Harbour', blocks: [{ type: 'paragraph', id: 'p2', text: 'Boats.' }] },
  ],
};

test('format --lines writes title and meta first, then one line per top-level block in the blocks array', async () => {
  const r = await call(['format', '--lines'], JSON.stringify(doc, null, 2));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), doc);
  const lines = r.stdout.split('\n');
  assert.deepEqual(lines.slice(0, 3), ['{', '  "title": "Guide",', '  "meta": {"lang":"en"},']);
  const start = lines.indexOf('  "blocks": [');
  const region = lines.slice(start, lines.indexOf('  ]', start) + 1);
  assert.equal(region.length, 5, 'the opening line, one line per block, the closing line');
  assert.deepEqual(region.slice(1, 4).map((l) => JSON.parse(l.trim().replace(/,$/, ''))), doc.blocks);
  assert.deepEqual(lines.slice(start + 5), ['}', ''], 'a final newline');
});

test('linesText keeps a bare array, an empty blocks array and an envelope without blocks parseable', () => {
  assert.equal(linesText([{ type: 'paragraph', text: 'A' }]), '[\n  {"type":"paragraph","text":"A"}\n]\n');
  assert.equal(linesText({ title: 'T', blocks: [] }), '{\n  "title": "T",\n  "blocks": []\n}\n');
  assert.equal(linesText({}), '{}\n');
  const odd = { blocks: [{ type: 'paragraph', text: 'bidi ‮ and del \u007f' }] };
  assert.deepEqual(JSON.parse(linesText(odd)), odd);
  assert.ok(!/[\u007f‮]/.test(linesText(odd)), 'terminal-unsafe characters are escaped, as in the pretty layout');
});

test('format --check --lines fails a pretty file and passes it after --write --lines', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-lines-'));
  const file = path.join(dir, 'guide.json');
  const pretty = `${JSON.stringify(doc, null, 2)}\n`;
  fs.writeFileSync(file, pretty);
  assert.equal((await call(['format', '--check', file])).status, 0, 'pretty, so plain --check passes');
  const before = await call(['format', '--check', '--lines', file]);
  assert.equal(before.status, 1);
  assert.match(before.stdout, /: not formatted\n {2}line 3: has/);
  assert.equal(fs.readFileSync(file, 'utf8'), pretty, '--check changes nothing');
  const write = await call(['format', '--write', '--lines', file]);
  assert.deepEqual([write.status, write.stdout], [0, `${file}: formatted\n`]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), doc);
  assert.equal((await call(['format', '--check', '--lines', file])).status, 0, 'laid out one block per line now');
  assert.equal((await call(['format', '--check', file])).status, 1, 'and no longer pretty');
});
