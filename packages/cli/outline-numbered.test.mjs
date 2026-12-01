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

const guide = {
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run the installer.' },
    { type: 'heading', level: 2, text: 'Use' },
    { type: 'heading', level: 3, text: 'On a Mac' },
    { type: 'heading', level: 1, text: 'Notes' },
  ],
};

test('outline --numbered numbers headings 1, 1.1, 1.2, 1.2.1, 2 in text and JSON', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outline-numbered-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(guide));

  const text = await call(['outline', '--numbered', file]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(
    text.stdout,
    ['h1 1 Guide  /blocks/0', '  h2 1.1 Install  /blocks/1', '  h2 1.2 Use  /blocks/3', '    h3 1.2.1 On a Mac  /blocks/4', 'h1 2 Notes  /blocks/5', ''].join('\n'),
  );

  const json = await call(['outline', '--json', '--numbered', file]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(
    JSON.parse(json.stdout).map((h) => h.number),
    ['1', '1.1', '1.2', '1.2.1', '2'],
  );
  const plain = await call(['outline', '--json', file]);
  assert.equal('number' in JSON.parse(plain.stdout)[0], false);
  fs.rmSync(dir, { recursive: true });
});

test('outline --numbered counts from the top level present', async () => {
  const blocks = [
    { type: 'h2', text: 'Setup' },
    { type: 'h3', text: 'Install' },
    { type: 'h2', text: 'Use' },
  ];
  const r = await call(['outline', '--numbered', '--markdown'], JSON.stringify({ blocks }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['- [1 Setup](#setup)', '  - [1.1 Install](#install)', '- [2 Use](#use)', ''].join('\n'));
});

test('outline --markdown --numbered puts the number in the link text', async () => {
  const r = await call(['outline', '--markdown', '--numbered'], JSON.stringify(guide));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    ['- [1 Guide](#guide)', '  - [1.1 Install](#install)', '  - [1.2 Use](#use)', '    - [1.2.1 On a Mac](#on-a-mac)', '- [2 Notes](#notes)', ''].join('\n'),
  );
});

test('outline --depth N stops at a level and keeps the whole doc numbers and anchors', async () => {
  const top = await call(['outline', '--depth', '1'], JSON.stringify(guide));
  assert.equal(top.status, 0, top.stderr);
  assert.equal(top.stdout, ['h1 Guide  /blocks/0', 'h1 Notes  /blocks/5', ''].join('\n'));

  const two = await call(['outline', '--json', '--numbered', '--depth=2'], JSON.stringify(guide));
  assert.equal(two.status, 0, two.stderr);
  assert.deepEqual(
    JSON.parse(two.stdout).map((h) => [h.number, h.text]),
    [['1', 'Guide'], ['1.1', 'Install'], ['1.2', 'Use'], ['2', 'Notes']],
  );

  const twice = [
    { type: 'h1', text: 'Setup' },
    { type: 'h2', text: 'Setup' },
    { type: 'h1', text: 'Setup' },
  ];
  const md = await call(['outline', '--markdown', '--depth', '1'], JSON.stringify(twice));
  assert.equal(md.status, 0, md.stderr);
  assert.equal(md.stdout, ['- [Setup](#setup)', '- [Setup](#setup-3)', ''].join('\n'));
});

test('outline --depth outside 1 to 6 is a usage error', async () => {
  for (const depth of ['0', '7', 'two', '1.5']) {
    const r = await call(['outline', '--depth', depth], JSON.stringify(guide));
    assert.equal(r.status, 2, `--depth ${JSON.stringify(depth)}`);
    assert.match(r.stderr, /--depth takes a whole number from 1 to 6/);
  }
});
