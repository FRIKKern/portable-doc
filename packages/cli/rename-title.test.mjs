// SPDX-License-Identifier: Apache-2.0
// rename --title retitles a doc and rewrites each [[Old title]] wikilink to it across the folder, #heading and words kept.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from '@portable-doc/text';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const wiki = (target, alias) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, ...(alias ? { alias } : {}), children: [{ type: 'text', value: alias ?? target }] }] });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-title-'));
  fs.mkdirSync(path.join(dir, 'notes'));
  const at = (name) => path.join(dir, name);
  fs.writeFileSync(at('notes/release.json'), JSON.stringify({ title: 'Release checklist', blocks: [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Release checklist' }] },
    { type: 'heading', level: 2, id: 'steps', text: 'Steps' },
    { type: 'paragraph', text: 'Tag the build.' },
  ] }));
  fs.writeFileSync(at('notes/monday.json'), JSON.stringify({ title: 'Monday', blocks: [wiki('Release checklist'), wiki('Other note')] }));
  fs.writeFileSync(at('notes/friday.json'), JSON.stringify({ title: 'Friday', blocks: [wiki('release checklist#Steps', 'steps')] }));
  fs.writeFileSync(at('notes/other.json'), JSON.stringify({ title: 'Other note', blocks: [wiki('release')] }));
  return { dir, at };
}

test('rename --title sets the title and h1 and rewrites [[Old title]] and [[old title#Steps|steps]], keeping #Steps and the words', async () => {
  const { dir, at } = folder();
  try {
    const r = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const name = (f) => path.relative('.', at(f));
    const out = JSON.parse(r.stdout);
    const order = (list) => [...list].sort((a, b) => `${a.file} ${a.path}`.localeCompare(`${b.file} ${b.path}`));
    assert.deepEqual(out.retitled, { from: 'Release checklist', to: 'Launch checklist' });
    assert.equal(out.moved, undefined);
    assert.deepEqual(order(out.changed), order([
      { file: name('notes/release.json'), path: '/blocks/0', from: 'Release checklist', to: 'Launch checklist' },
      { file: name('notes/friday.json'), path: '/blocks/0', from: '[[release checklist#Steps]]', to: '[[Launch checklist#Steps]]' },
      { file: name('notes/monday.json'), path: '/blocks/0', from: '[[Release checklist]]', to: '[[Launch checklist]]' },
    ]));
    const doc = read(at('notes/release.json'));
    assert.equal(doc.title, 'Launch checklist');
    assert.equal(doc.blocks[0].content[0].value, 'Launch checklist');
    assert.deepEqual(read(at('notes/monday.json')).blocks[0], wiki('Launch checklist'));
    assert.equal(read(at('notes/monday.json')).blocks[1].content[0].target, 'Other note');
    const friday = read(at('notes/friday.json')).blocks[0].content[0];
    assert.equal(friday.target, 'Launch checklist#Steps');
    assert.equal(friday.alias, 'steps');
    // A wikilink by file name still names the doc, so it is left.
    assert.equal(read(at('notes/other.json')).blocks[0].content[0].target, 'release');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --title --json updates plain and anchored labels but keeps authored words', async () => {
  const { dir, at } = folder();
  try {
    const note = at('notes/monday.json');
    const blocks = fromMarkdown('[[Release checklist]] and [[Release checklist|read this]] and [[Release checklist#Steps]]');
    // An explicit alias can even have the same spelling as the old title.
    blocks.push(wiki('Release checklist', 'Release checklist'));
    fs.writeFileSync(note, JSON.stringify({ blocks }));
    const r = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).retitled, { from: 'Release checklist', to: 'Launch checklist' });
    const saved = read(note).blocks;
    assert.equal(toMarkdown([saved[0]]), '[[Launch checklist]] and [[Launch checklist|read this]] and [[Launch checklist#Steps]]\n');
    assert.deepEqual(saved[1], wiki('Launch checklist', 'Release checklist'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --title --json keeps an alias matching the intermediate title across two writes', async () => {
  const { dir, at } = folder();
  try {
    const file = at('notes/release.json');
    const note = at('notes/monday.json');
    fs.writeFileSync(file, JSON.stringify({ title: 'Plan', blocks: [] }));
    fs.writeFileSync(note, JSON.stringify({ blocks: fromMarkdown('[[Plan]] and [[Plan|Roadmap]]') }));
    for (const title of ['Roadmap', 'Timeline']) {
      const r = await call(['rename', file, '--title', title, '--root', dir, '--json']);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(JSON.parse(r.stdout).retitled.to, title);
    }
    assert.equal(toMarkdown(read(note).blocks), '[[Timeline]] and [[Timeline|Roadmap]]\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename with a new path and --title moves the doc, retitles it and prints both', async () => {
  const { dir, at } = folder();
  try {
    const r = await call(['rename', at('notes/release.json'), at('notes/launch.json'), '--title', 'Launch checklist', '--root', dir]);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split('\n');
    assert.equal(lines[0], `${at('notes/release.json')} -> ${at('notes/launch.json')}`);
    assert.equal(lines[1], 'title: Release checklist -> Launch checklist');
    assert.equal(fs.existsSync(at('notes/release.json')), false);
    assert.equal(read(at('notes/launch.json')).title, 'Launch checklist');
    assert.equal(read(at('notes/other.json')).blocks[0].content[0].target, 'launch');
    assert.equal(read(at('notes/monday.json')).blocks[0].content[0].target, 'Launch checklist');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --title refuses an old title two docs share, naming both, and a new title another doc has; nothing is written', async () => {
  const { dir, at } = folder();
  try {
    fs.writeFileSync(at('notes/copy.json'), JSON.stringify({ title: 'release checklist', blocks: [] }));
    const before = fs.readFileSync(at('notes/monday.json'), 'utf8');
    const twice = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir]);
    assert.equal(twice.status, 2);
    assert.match(twice.stderr, /copy\.json and .*release\.json|release\.json and .*copy\.json/);
    assert.equal(fs.readFileSync(at('notes/monday.json'), 'utf8'), before);
    assert.equal(read(at('notes/release.json')).title, 'Release checklist');

    const taken = await call(['rename', at('notes/monday.json'), '--title', 'Other note', '--root', dir]);
    assert.equal(taken.status, 2);
    assert.match(taken.stderr, /already the title or file name of .*other\.json/);
    assert.equal(read(at('notes/monday.json')).title, 'Monday');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --title --dry-run prints the changes and writes nothing', async () => {
  const { dir, at } = folder();
  try {
    const files = ['notes/release.json', 'notes/monday.json', 'notes/friday.json'];
    const before = files.map((f) => fs.readFileSync(at(f), 'utf8'));
    const r = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^title: Release checklist -> Launch checklist \(dry run\)\n/);
    assert.match(r.stdout, /\[\[Release checklist\]\] -> \[\[Launch checklist\]\]/);
    assert.deepEqual(files.map((f) => fs.readFileSync(at(f), 'utf8')), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename needs a new path or --title, and --title words', async () => {
  assert.equal((await call(['rename', 'a.json'])).status, 2);
  assert.equal((await call(['rename', 'a.json', '--title', ' '])).status, 2);
});
