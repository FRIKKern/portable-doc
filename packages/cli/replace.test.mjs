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

const notes = {
  blocks: [
    {
      type: 'paragraph',
      id: 'Harbor',
      content: [
        { type: 'text', value: 'Boats leave Harbor at noon.' },
        { type: 'text', value: 'Harbor', marks: [{ type: 'link', href: 'Harbor' }] },
      ],
    },
  ],
};
const rules = {
  blocks: [
    {
      type: 'callout',
      title: 'Harbor rules',
      slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Keep to the ' }, { type: 'text', value: 'Har', marks: ['bold'] }, { type: 'text', value: 'bor lane.' }] }] },
    },
  ],
};

test('replace lists the text across a folder, exits 1, and --write rewrites it leaving ids and addresses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-'));
  try {
    const [a, b] = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
    fs.writeFileSync(a, JSON.stringify(notes));
    fs.writeFileSync(b, JSON.stringify(rules));

    const dry = await call(['replace', 'Harbor', 'Harbour', dir]);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(
      dry.stdout,
      `${a}: /blocks/0: Boats leave Harbor at noon. -> Boats leave Harbour at noon.\n` +
        `${a}: /blocks/0: Harbor -> Harbour\n` +
        `${b}: /blocks/0: Harbor rules -> Harbour rules\n` +
        '1 more split across marks (such as bold and plain), not changed\n',
    );
    assert.deepEqual(JSON.parse(fs.readFileSync(a, 'utf8')), notes);

    const r = await call(['replace', 'Harbor', 'Harbour', dir, '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${a}: replaced 2\n${b}: replaced 1\n1 more split across marks (such as bold and plain), not changed\n`);
    const text = fs.readFileSync(a, 'utf8');
    assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    const written = JSON.parse(text);
    assert.equal(written.blocks[0].id, 'Harbor');
    assert.equal(written.blocks[0].content[0].value, 'Boats leave Harbour at noon.');
    assert.equal(written.blocks[0].content[1].value, 'Harbour');
    assert.equal(written.blocks[0].content[1].marks[0].href, 'Harbor');
    const callout = JSON.parse(fs.readFileSync(b, 'utf8')).blocks[0];
    assert.equal(callout.title, 'Harbour rules');
    assert.deepEqual(callout.slots, rules.blocks[0].slots);

    const again = await call(['replace', 'Harbor', 'Harbour', dir]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, 'no text holds Harbor\n1 more split across marks (such as bold and plain), not changed\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('replace --ignore-case matches any case, and a stdin doc is read', async () => {
  const doc = JSON.stringify({ blocks: [{ type: 'image', src: 'harbor.png', alt: 'The HARBOR at dawn' }] });
  const r = await call(['replace', 'harbor', 'Harbour', '--ignore-case'], doc);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '<stdin>: /blocks/0: The HARBOR at dawn -> The Harbour at dawn\n');
  assert.equal((await call(['replace', 'harbor', 'Harbour'], doc)).status, 0);
});

test('replace needs both words, and --write needs files', async () => {
  assert.equal((await call(['replace', 'Harbor'], '[]')).status, 2);
  assert.equal((await call(['replace', 'Harbor', 'Harbor'], '[]')).status, 2);
  assert.equal((await call(['replace', 'Harbor', 'Harbour', '--write'], '[]')).status, 2);
});
