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

const heading = (id, value) => ({ type: 'heading', level: 2, id, content: [{ type: 'text', value }] });
const para = (id, value) => ({ type: 'paragraph', id, content: [{ type: 'text', value }] });
const link = (id, href) => ({ type: 'paragraph', id, content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const hrefOf = (block) => block.content[0].marks[0].href;

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'move-section-'));
  const at = (name) => path.join(dir, name);
  fs.mkdirSync(at('notes'));
  fs.writeFileSync(at('guide.json'), JSON.stringify({ title: 'Guide', blocks: [heading('intro', 'Intro'), link('see-install', '#install'), heading('install', 'Install'), para('step', 'Run it.'), para('note', 'Then check.'), heading('use', 'Use')] }));
  fs.writeFileSync(at('notes/todo.json'), JSON.stringify({ blocks: [link('a', '../guide.json#install'), link('b', '../guide.json#use')] }));
  return { dir, at };
}

test('move-section moves #install and its two paragraphs, rewrites #links to it across the root, and renames a clashing id', async () => {
  const { dir, at } = folder();
  try {
    fs.writeFileSync(at('install.json'), JSON.stringify({ title: 'Install', blocks: [para('note', 'Already here.')] }));
    const r = await call(['move-section', at('guide.json'), '#install', at('install.json'), '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.moved.blocks, 3);
    assert.deepEqual(out.renamed, [{ path: '/blocks/3', from: 'note', to: 'note-2' }]);
    const guide = read(at('guide.json'));
    assert.deepEqual(guide.blocks.map((b) => b.id), ['intro', 'see-install', 'use']);
    assert.equal(hrefOf(guide.blocks[1]), './install.json#install');
    const install = read(at('install.json'));
    assert.deepEqual(install.blocks.map((b) => b.id), ['note', 'install', 'step', 'note-2']);
    const todo = read(at('notes/todo.json'));
    assert.equal(hrefOf(todo.blocks[0]), '../install.json#install');
    assert.equal(hrefOf(todo.blocks[1]), '../guide.json#use');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing target is made, titled with the heading; the moved blocks\' links back still reach the doc they left', async () => {
  const { dir, at } = folder();
  try {
    const doc = read(at('guide.json'));
    doc.blocks.splice(3, 0, link('back', '#intro'));
    fs.writeFileSync(at('guide.json'), JSON.stringify(doc));
    const r = await call(['move-section', at('guide.json'), 'install', at('install.json'), '--root', dir]);
    assert.equal(r.status, 0, r.stderr);
    const install = read(at('install.json'));
    assert.equal(install.title, 'Install');
    assert.deepEqual(install.blocks.map((b) => b.id), ['install', 'back', 'step', 'note']);
    assert.equal(hrefOf(install.blocks[1]), './guide.json#intro');
    assert.match(r.stdout, / install -> .*install\.json: 4 blocks\n/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--dry-run writes nothing; an unknown anchor is exit 2 naming the closest', async () => {
  const { dir, at } = folder();
  try {
    const before = fs.readFileSync(at('guide.json'), 'utf8');
    const dry = await call(['move-section', at('guide.json'), '#install', at('install.json'), '--root', dir, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /\(dry run\)/);
    assert.match(dry.stdout, /#install -> \.\/install\.json#install/);
    assert.equal(fs.readFileSync(at('guide.json'), 'utf8'), before);
    assert.equal(fs.existsSync(at('install.json')), false);
    const miss = await call(['move-section', at('guide.json'), '#instal', at('install.json'), '--root', dir]);
    assert.equal(miss.status, 2);
    assert.match(miss.stderr, /no section #instal\nDid you mean #install\?/);
    assert.equal(fs.existsSync(at('install.json')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
