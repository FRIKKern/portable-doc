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

const harbour = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'code', value: 'moor --tight' },
    { type: 'callout', title: 'Tip', slots: { body: [{ type: 'code', value: 'tide --now' }] } },
  ],
};
const visits = { blocks: [{ type: 'paragraph', text: 'Moorings are free on Sundays.' }, { type: 'code', value: 'visit --book' }] };

function withFolder(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set-type-'));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(harbour));
  fs.writeFileSync(path.join(dir, 'visits.json'), JSON.stringify(visits));
  return fn(dir).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('set --type code lists each change across a folder, nested blocks too, and exits 1', () =>
  withFolder(async (dir) => {
    const before = fs.readFileSync(path.join(dir, 'harbour.json'), 'utf8');
    const r = await call(['set', '--type', 'code', dir, 'language=js']);
    assert.equal(r.status, 1, r.stderr);
    const lines = r.stdout.split('\n').filter(Boolean);
    assert.equal(lines.length, 3, r.stdout);
    assert.ok(lines.some((l) => l.includes('/blocks/2/slots/body/0') && l.endsWith('language: (none) -> "js"')), r.stdout);
    assert.equal(fs.readFileSync(path.join(dir, 'harbour.json'), 'utf8'), before);
  }));

test('set --type code --write rewrites both files, and a re-run lists none', () =>
  withFolder(async (dir) => {
    const r = await call(['set', '--type', 'code', dir, 'language=js', '--write']);
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(fs.readFileSync(path.join(dir, 'harbour.json'), 'utf8'));
    assert.equal(doc.blocks[1].language, 'js');
    assert.equal(doc.blocks[2].slots.body[0].language, 'js');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'visits.json'), 'utf8')).blocks[1].language, 'js');
    const again = await call(['set', '--type', 'code', dir, 'language=js']);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, '');
  }));

test('a value that breaks validation refuses that file and leaves it as it was', () =>
  withFolder(async (dir) => {
    const file = path.join(dir, 'harbour.json');
    const before = fs.readFileSync(file, 'utf8');
    const r = await call(['set', '--type', 'heading', dir, 'level=9', '--write']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not changed, the doc would not validate/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  }));

test('an unknown type exits 2 naming the nearest; -o is refused with --type', () =>
  withFolder(async (dir) => {
    const typo = await call(['set', '--type', 'cod', dir, 'language=js']);
    assert.equal(typo.status, 2);
    assert.match(typo.stderr, /Did you mean code\?/);
    const out = await call(['set', '--type', 'code', dir, 'language=js', '-o', path.join(dir, 'out.json')]);
    assert.equal(out.status, 2);
    assert.equal(fs.existsSync(path.join(dir, 'out.json')), false);
  }));
