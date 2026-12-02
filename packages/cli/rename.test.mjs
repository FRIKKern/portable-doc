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

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-'));
  fs.mkdirSync(path.join(dir, 'guide'));
  fs.mkdirSync(path.join(dir, 'notes'));
  const at = (name) => path.join(dir, name);
  fs.writeFileSync(at('guide/setup.json'), JSON.stringify({ title: 'Setup guide', blocks: [{ type: 'paragraph', id: 'a', content: [] }, link('../notes/todo.json')] }));
  fs.writeFileSync(at('guide/intro.json'), JSON.stringify({ blocks: [link('./setup.json#a'), link('https://example.com/setup.json')] }));
  fs.writeFileSync(at('notes/todo.json'), JSON.stringify({ blocks: [link('../guide/setup.json'), wiki('setup'), wiki('Setup guide#a')] }));
  return { dir, at };
}

test('rename moves the doc and rewrites relative links and file-name wikilinks to it', async () => {
  const { dir, at } = folder();
  try {
    const before = fs.readFileSync(at('guide/setup.json'), 'utf8');
    const r = await call(['rename', at('guide/setup.json'), at('guide/install.json'), '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const name = (f) => path.relative('.', at(f));
    assert.deepEqual(JSON.parse(r.stdout), {
      moved: { from: at('guide/setup.json'), to: at('guide/install.json') },
      changed: [
        { file: name('guide/intro.json'), path: '/blocks/0', from: './setup.json#a', to: './install.json#a' },
        { file: name('notes/todo.json'), path: '/blocks/0', from: '../guide/setup.json', to: '../guide/install.json' },
        { file: name('notes/todo.json'), path: '/blocks/1', from: '[[setup]]', to: '[[install]]' },
      ],
    });
    assert.equal(fs.existsSync(at('guide/setup.json')), false);
    // The moved doc's own links still name the same files from the same folder, so its bytes are kept.
    assert.equal(fs.readFileSync(at('guide/install.json'), 'utf8'), before);
    assert.equal(read(at('guide/intro.json')).blocks[0].content[0].marks[0].href, './install.json#a');
    assert.equal(read(at('guide/intro.json')).blocks[1].content[0].marks[0].href, 'https://example.com/setup.json');
    const todo = read(at('notes/todo.json'));
    assert.equal(todo.blocks[0].content[0].marks[0].href, '../guide/install.json');
    assert.equal(todo.blocks[1].content[0].target, 'install');
    // A wikilink by title is left: the title did not change.
    assert.equal(todo.blocks[2].content[0].target, 'Setup guide#a');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename into another folder rewrites the doc\'s own relative links; text output names each change', async () => {
  const { dir, at } = folder();
  try {
    const r = await call(['rename', at('guide/setup.json'), at('notes/setup.json'), '--root', dir]);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split('\n');
    assert.equal(lines[0], `${at('guide/setup.json')} -> ${at('notes/setup.json')}`);
    assert.equal(lines.length, 4, r.stdout);
    assert.equal(read(at('notes/setup.json')).blocks[1].content[0].marks[0].href, './todo.json');
    assert.equal(read(at('guide/intro.json')).blocks[0].content[0].marks[0].href, '../notes/setup.json#a');
    assert.equal(read(at('notes/todo.json')).blocks[0].content[0].marks[0].href, './setup.json');
    // Same file name: [[setup]] still names it.
    assert.equal(read(at('notes/todo.json')).blocks[1].content[0].target, 'setup');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --dry-run writes nothing, and renaming onto a file that is there is refused', async () => {
  const { dir, at } = folder();
  try {
    const files = ['guide/setup.json', 'guide/intro.json', 'notes/todo.json'];
    const snapshot = () => files.map((f) => fs.readFileSync(at(f), 'utf8'));
    const was = snapshot();

    const dry = await call(['rename', at('guide/setup.json'), at('guide/install.json'), '--root', dir, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /\(dry run\)\n/);
    assert.match(dry.stdout, /\[\[setup\]\] -> \[\[install\]\]/);
    assert.equal(fs.existsSync(at('guide/install.json')), false);
    assert.deepEqual(snapshot(), was);

    const onto = await call(['rename', at('guide/setup.json'), at('guide/intro.json'), '--root', dir]);
    assert.equal(onto.status, 2);
    assert.match(onto.stderr, /is there already; rename does not overwrite it/);
    assert.deepEqual(snapshot(), was);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
