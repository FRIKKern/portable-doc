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

const body = [{ type: 'paragraph', text: 'Join the harbour club.' }];
const guide = {
  blocks: [
    { type: 'card', id: 'signup', action: { href: './old.json', label: 'Join' }, slots: { body } },
    { type: 'list', id: 'chores', task: true, items: [{ checked: false, text: 'Pack' }, { checked: false, text: 'Sail' }, { checked: false, text: 'Moor' }] },
    { type: 'paragraph', id: 'intro', title: 'Welcome', text: 'Moorings are free on Sundays.' },
    { type: 'card', id: 'visit', slots: { body } },
  ],
};

function withFile(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'set-path-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(guide));
  return fn(file).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('set signup action.href=... changes the href inside action and adds no action.href field', () =>
  withFile(async (file) => {
    const r = await call(['set', file, 'signup', 'action.href=https://example.com/join']);
    assert.equal(r.status, 0, r.stderr);
    const card = JSON.parse(r.stdout).blocks[0];
    assert.deepEqual(card.action, { href: 'https://example.com/join', label: 'Join' });
    assert.equal(Object.hasOwn(card, 'action.href'), false);
  }));

test('items.1.checked=true ticks the second item only; action.label= removes the inner field', () =>
  withFile(async (file) => {
    const r = await call(['set', file, 'chores', 'items.1.checked=true']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).blocks[1].items.map((i) => i.checked), [false, true, false]);
    const gone = await call(['set', file, 'signup', 'action.label=']);
    assert.equal(gone.status, 0, gone.stderr);
    assert.deepEqual(JSON.parse(gone.stdout).blocks[0].action, { href: './old.json' });
  }));

test('a step past the end of a list or through a string exits 2 naming it, and writes nothing', () =>
  withFile(async (file) => {
    const past = await call(['set', file, 'chores', 'items.9.checked=true', '--write']);
    assert.equal(past.status, 2);
    assert.match(past.stderr, /items\.9: the list has 3 items/);
    const through = await call(['set', file, 'intro', 'title.x=1', '--write']);
    assert.equal(through.status, 2);
    assert.match(through.stderr, /title: is a string/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), guide);
  }));

test('set --type card action.href=... changes it in every card, making action where it is missing', () =>
  withFile(async (file) => {
    const r = await call(['set', '--type', 'card', file, 'action.href=./new.json', '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /action\.href: "\.\/old\.json" -> "\.\/new\.json"/);
    const cards = JSON.parse(fs.readFileSync(file, 'utf8')).blocks.filter((b) => b.type === 'card');
    assert.deepEqual(cards.map((c) => c.action.href), ['./new.json', './new.json']);
    assert.equal(cards.some((c) => Object.hasOwn(c, 'action.href')), false);
    const past = await call(['set', '--type', 'list', file, 'items.5.checked=true']);
    assert.equal(past.status, 2);
    assert.match(past.stderr, /items\.5: the list has 3 items/);
  }));
