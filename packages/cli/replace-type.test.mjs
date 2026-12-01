import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    heading('Acme notes'),
    { type: 'paragraph', content: [{ type: 'text', value: 'Acme was the old name.' }] },
    { type: 'callout', title: 'Acme', slots: { body: [heading('Acme hours')] } },
  ],
};

test('replace --type heading changes words only in headings, nested ones too', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-type-'));
  try {
    const file = path.join(dir, 'a.json');
    fs.writeFileSync(file, JSON.stringify(doc));

    const dry = await call(['replace', 'Acme', 'Northwind', dir, '--type', 'heading']);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(dry.stdout, `${file}: /blocks/0: Acme notes -> Northwind notes\n` + `${file}: /blocks/2/slots/body/0: Acme hours -> Northwind hours\n`);

    const alias = await call(['replace', 'Acme', 'Northwind', dir, '--type', 'h2']);
    assert.equal(alias.stdout, dry.stdout);

    const write = await call(['replace', 'Acme', 'Northwind', dir, '--type', 'heading', '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(write.stdout, `${file}: replaced 2\n`);
    const blocks = JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
    assert.equal(blocks[0].content[0].value, 'Northwind notes');
    assert.equal(blocks[1].content[0].value, 'Acme was the old name.');
    assert.equal(blocks[2].title, 'Acme');
    assert.equal(blocks[2].slots.body[0].content[0].value, 'Northwind hours');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('replace --type with an unknown type exits 2 naming the closest', async () => {
  const r = await call(['replace', 'Acme', 'Northwind', 'a.json', '--type', 'headng']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown block type "headng"\nDid you mean heading\?/);
});
