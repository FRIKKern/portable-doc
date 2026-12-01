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

const text = (value) => [{ type: 'text', value }];

const release1 = {
  title: 'Release 1',
  meta: { owner: 'docs' },
  blocks: [
    { type: 'heading', level: 1, id: 'release-1', content: text('Release 1') },
    { type: 'paragraph', content: text('The first release.') },
    { type: 'heading', level: 2, id: 'added', content: text('Added') },
    { type: 'paragraph', content: text('A new command.') },
    { type: 'heading', level: 2, content: text('Fixed') },
    { type: 'paragraph', content: text('A crash on an empty doc.') },
  ],
};

const plain = (block) => block.content.map((n) => n.value).join('');

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-from-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('new --from keeps the source headings with a placeholder under each, no ids, no meta, and validates', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'release-1.json');
    const out = path.join(dir, 'release-2.json');
    fs.writeFileSync(from, JSON.stringify(release1));
    const r = await call(['new', out, '--from', from]);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
    const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(doc.title, 'Release 1');
    assert.equal(doc.meta, undefined);
    const headings = doc.blocks.filter((b) => b.type === 'heading');
    assert.deepEqual(headings.map((h) => [h.level, plain(h)]), [[1, 'Release 1'], [2, 'Added'], [2, 'Fixed']]);
    assert.ok(doc.blocks.every((b) => b.id === undefined), 'no id is copied');
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'paragraph', 'heading', 'paragraph']);
    for (const b of doc.blocks.filter((b) => b.type === 'paragraph')) assert.equal(plain(b), 'Write this section.');
    assert.deepEqual(validate(doc), { ok: true });
    const valid = await call(['validate', out]);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  }));

test('new --from --title Release 2 changes the title and keeps the headings', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'release-1.json');
    fs.writeFileSync(from, JSON.stringify(release1));
    const r = await call(['new', '--from', from, '--title', 'Release 2']);
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.equal(doc.title, 'Release 2');
    assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map(plain), ['Release 1', 'Added', 'Fixed']);
  }));

test('new --from on a doc without headings exits 2 and says why', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'flat.json');
    const out = path.join(dir, 'out.json');
    fs.writeFileSync(from, JSON.stringify({ title: 'Flat', blocks: [{ type: 'paragraph', content: text('No headings here.') }] }));
    const r = await call(['new', out, '--from', from]);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /no headings/);
    assert.equal(fs.existsSync(out), false, 'nothing is written');
  }));

test('new --from with --template is a usage error', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'release-1.json');
    fs.writeFileSync(from, JSON.stringify(release1));
    const r = await call(['new', '--from', from, '--template', 'meeting']);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /--from or --template/);
  }));
