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

const text = (value) => ({ type: 'text', value });
const wiki = (target, alias) => ({ type: 'wikilink', target, ...(alias ? { alias } : {}), children: [text(alias ?? target)] });
const para = (...content) => ({ type: 'paragraph', content });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-title-'));
  fs.mkdirSync(path.join(dir, 'notes'));
  const at = (name) => path.join(dir, name);
  const release = {
    title: 'Release checklist',
    blocks: [{ type: 'heading', level: 1, content: [text('Release checklist')] }, { type: 'heading', level: 2, id: 'steps', content: [text('Steps')] }, para(text('Tag it.'))],
  };
  fs.writeFileSync(at('notes/release.json'), JSON.stringify(release));
  fs.writeFileSync(at('notes/plan.json'), JSON.stringify({ title: 'Plan', blocks: [para(text('Follow '), wiki('Release checklist'), text('.'))] }));
  fs.writeFileSync(at('notes/daily.json'), JSON.stringify({ title: 'Daily', blocks: [para(text('See '), wiki('release checklist#Steps', 'steps')), para(wiki('Plan'))] }));
  return { dir, at };
}

test('rename --title sets the title and h1 and rewrites every [[Old title]] link, keeping #heading and |words', async () => {
  const { dir, at } = folder();
  try {
    const r = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const name = (f) => path.relative('.', at(f));
    assert.deepEqual(JSON.parse(r.stdout), {
      retitled: { from: 'Release checklist', to: 'Launch checklist' },
      changed: [
        { file: name('notes/daily.json'), path: '/blocks/0', from: '[[release checklist#Steps]]', to: '[[Launch checklist#Steps]]' },
        { file: name('notes/plan.json'), path: '/blocks/0', from: '[[Release checklist]]', to: '[[Launch checklist]]' },
        { file: name('notes/release.json'), path: '/blocks/0', from: 'Release checklist', to: 'Launch checklist' },
      ],
    });
    const release = read(at('notes/release.json'));
    assert.equal(release.title, 'Launch checklist');
    assert.equal(release.blocks[0].content[0].value, 'Launch checklist');
    assert.equal(release.blocks[1].content[0].value, 'Steps');
    assert.equal(read(at('notes/plan.json')).blocks[0].content[1].target, 'Launch checklist');
    const daily = read(at('notes/daily.json'));
    assert.equal(daily.blocks[0].content[1].target, 'Launch checklist#Steps');
    assert.equal(daily.blocks[0].content[1].alias, 'steps');
    // A wikilink to another doc is left.
    assert.equal(daily.blocks[1].content[0].target, 'Plan');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --title with a new path moves the doc too; the text output names the move, the title and each link', async () => {
  const { dir, at } = folder();
  try {
    const r = await call(['rename', at('notes/release.json'), at('notes/launch.json'), '--title', 'Launch checklist', '--root', dir]);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split('\n');
    assert.equal(lines[0], `${at('notes/release.json')} -> ${at('notes/launch.json')}`);
    assert.equal(lines[1], `${at('notes/launch.json')}: title Release checklist -> Launch checklist`);
    assert.equal(lines.length, 5, r.stdout);
    assert.equal(fs.existsSync(at('notes/release.json')), false);
    assert.equal(read(at('notes/launch.json')).title, 'Launch checklist');
    assert.equal(read(at('notes/plan.json')).blocks[0].content[1].target, 'Launch checklist');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename --title refuses an old title two docs share, or a new one another doc has, and --dry-run writes nothing', async () => {
  const { dir, at } = folder();
  try {
    const files = ['notes/release.json', 'notes/plan.json', 'notes/daily.json'];
    const snapshot = () => files.map((f) => fs.readFileSync(at(f), 'utf8'));
    const was = snapshot();

    const dry = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /title Release checklist -> Launch checklist \(dry run\)\n/);
    assert.match(dry.stdout, /\[\[Release checklist\]\] -> \[\[Launch checklist\]\]/);
    assert.deepEqual(snapshot(), was);

    const taken = await call(['rename', at('notes/release.json'), '--title', 'plan', '--root', dir]);
    assert.equal(taken.status, 2);
    assert.match(taken.stderr, /plan\.json is named plan already/);
    assert.deepEqual(snapshot(), was);

    fs.writeFileSync(at('notes/old.json'), JSON.stringify({ title: 'Release checklist', blocks: [] }));
    const shared = await call(['rename', at('notes/release.json'), '--title', 'Launch checklist', '--root', dir]);
    assert.equal(shared.status, 2);
    assert.match(shared.stderr, /\[\[Release checklist\]\] names both \S*release\.json and \S*old\.json/);
    assert.deepEqual(snapshot(), was);

    const none = await call(['rename', at('notes/release.json'), '--title', '  ', '--root', dir]);
    assert.equal(none.status, 2);
    assert.match(none.stderr, /--title needs words/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
