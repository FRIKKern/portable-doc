import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-dedupe-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const pasted = {
  blocks: [
    { type: 'heading', id: 'a', level: 2, text: 'Setup' },
    { type: 'paragraph', id: 'a', content: [{ type: 'text', value: 'See setup', marks: [{ type: 'link', href: '#a' }] }] },
    { type: 'callout', title: 'Note', slots: { body: [{ type: 'paragraph', id: 'a', text: 'Inside.' }] } },
  ],
};

test('ids --dedupe renames each repeated id with -2, -3, names each on stderr, leaves #links alone, and the doc validates', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'pasted.json');
    const out = path.join(dir, 'fixed.json');
    fs.writeFileSync(file, JSON.stringify(pasted));
    assert.equal(validate(pasted).ok, false, 'the input repeats ids');
    const r = await call(['ids', file, '--dedupe', '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(
      r.stderr,
      `${file}: /blocks/1: id a -> a-2, #a links still mean the first block\n` + `${file}: /blocks/2/slots/body/0: id a -> a-3, #a links still mean the first block\n`,
    );
    const got = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(got.blocks[0].id, 'a');
    assert.equal(got.blocks[1].id, 'a-2');
    assert.equal(got.blocks[2].slots.body[0].id, 'a-3');
    assert.equal(got.blocks[2].id, undefined, 'a block with no id is left without one');
    assert.equal(got.blocks[1].content[0].marks[0].href, '#a', 'the link keeps meaning the first block');
    assert.deepEqual(validate(got), { ok: true });

    const stdout = await call(['ids', '--dedupe'], JSON.stringify(pasted));
    assert.equal(stdout.status, 0, stdout.stderr);
    assert.deepEqual(JSON.parse(stdout.stdout), got);
  }));

test('ids --dedupe skips a suffix the doc already uses, and never renames that block', async () => {
  const doc = [
    { type: 'paragraph', id: 'a', text: 'One.' },
    { type: 'paragraph', id: 'a-2', text: 'Two.' },
    { type: 'paragraph', id: 'a', text: 'Three.' },
    { type: 'paragraph', id: 'b', text: 'Four.' },
    { type: 'paragraph', id: 'b', text: 'Five.' },
    { type: 'paragraph', id: 'b-2', text: 'Six, set after its repeat.' },
  ];
  const r = await call(['ids', '--dedupe'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.deepEqual(
    got.map((b) => b.id),
    ['a', 'a-2', 'a-3', 'b', 'b-3', 'b-2'],
  );
  assert.deepEqual(validate(got), { ok: true });
});

test('ids --check --dedupe exits 1 naming each repeat and writes nothing; 0 on a doc with no repeats', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'pasted.json');
    const clean = path.join(dir, 'clean.json');
    fs.writeFileSync(file, JSON.stringify(pasted));
    fs.writeFileSync(clean, JSON.stringify({ blocks: [{ type: 'paragraph', id: 'a', text: 'One.' }, { type: 'paragraph', text: 'No id.' }] }));
    const r = await call(['ids', file, '--check', '--dedupe']);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, `${file}: /blocks/1: id a repeats\n${file}: /blocks/2/slots/body/0: id a repeats\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), pasted, 'the file is left as it was');

    const ok = await call(['ids', clean, '--check', '--dedupe']);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, '');
  }));

test('ids --dedupe refuses --rename with it, and a lossy doc as ids refuses it', async () => {
  const both = await call(['ids', '--dedupe', '--rename', 'a', 'b'], JSON.stringify(pasted));
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--dedupe or --rename/);

  const lossy = await call(['ids', '--dedupe'], '{"blocks": [{"type": "paragraph", "id": "a", "id": "a"}]}');
  assert.equal(lossy.status, 2);
  assert.equal(lossy.stdout, '');
  assert.match(lossy.stderr, /left as it is/);
});
