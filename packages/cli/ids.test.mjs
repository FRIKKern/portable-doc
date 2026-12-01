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

const markdown = '# Setup\n\nThe tide turns at noon.\n\n## Setup\n\n- ropes\n- fuel\n';

/** The doc `import` makes of the Markdown, with an id set by hand on its paragraph. */
async function imported() {
  const r = await call(['import'], markdown);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'list']);
  doc.blocks[1].id = 'tide';
  return JSON.stringify(doc);
}

test('ids gives each block without one a unique id, keeps an existing one, and the doc validates', async () => {
  const before = await imported();
  const r = await call(['ids'], before);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.map((b) => b.id), ['setup', 'tide', 'setup-2', 'list-1']);
  assert.deepEqual(Object.keys(doc.blocks[0]).slice(0, 2), ['type', 'id']);
  assert.match(r.stderr, /^<stdin>: \/blocks\/0: id setup\n<stdin>: \/blocks\/2: id setup-2\n<stdin>: \/blocks\/3: id list-1\n/);
  assert.equal((await call(['validate'], r.stdout)).status, 0);
});

test('ids --check exits 1 naming the blocks with no id before, and 0 after', async () => {
  const before = await imported();
  const r = await call(['ids', '--check'], before);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^<stdin>: \/blocks\/0: no id\n<stdin>: \/blocks\/2: no id\n<stdin>: \/blocks\/3: no id\n/);
  const after = (await call(['ids'], before)).stdout;
  const ok = await call(['ids', '--check'], after);
  assert.equal(ok.status, 0, ok.stdout);
  assert.equal(ok.stdout, '');
});

test('ids gives nested blocks ids too, past ids used later in the doc, and -o never overwrites the input', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-'));
  try {
    const file = path.join(dir, 'doc.json');
    const doc = { blocks: [{ type: 'section', blocks: [{ type: 'paragraph', text: 'Boats.' }] }, { type: 'paragraph', text: 'Fuel.', id: 'paragraph-1' }] };
    fs.writeFileSync(file, JSON.stringify(doc));
    const same = await call(['ids', file, '-o', file]);
    assert.equal(same.status, 2);
    assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(doc));
    const out = path.join(dir, 'out.json');
    const r = await call(['ids', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const written = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(written.blocks[0].id, 'section-1');
    assert.equal(written.blocks[0].blocks[0].id, 'paragraph-2');
    assert.equal(written.blocks[1].id, 'paragraph-1');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ids exits 2 naming line and column, and writes nothing, for a number or repeated key JSON.parse would not keep', async () => {
  const big = '{"blocks": [\n  {"type": "paragraph", "text": "Tide.", "count": 12345678901234567890}\n]}\n';
  const r = await call(['ids'], big);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^<stdin>: left as it is, as a rewrite would change a value at line 2, column 51: the number 12345678901234567890 cannot be kept exactly/);
  const twice = await call(['ids'], '{"blocks": [{"type": "paragraph", "text": "a", "text": "b"}]}');
  assert.equal(twice.status, 2);
  assert.equal(twice.stdout, '');
  assert.match(twice.stderr, /line 1, column 48: the key "text" appears twice in one object/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-'));
  try {
    const out = path.join(dir, 'out.json');
    assert.equal((await call(['ids', '-o', out], big)).status, 2);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
