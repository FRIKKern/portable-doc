// SPDX-License-Identifier: Apache-2.0
// anchors --rename rewords a heading and moves every link to its old anchor across the folder, with the lsp's edits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { main } from './index.js';
import { headingRenames } from './lsp-heading-rename.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-rename-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const linked = (...hrefs) => ({ type: 'paragraph', content: hrefs.map((href) => ({ type: 'text', value: 'see ', marks: [{ type: 'link', href }] })) });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const setup = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value, marks: [{ type: 'strong' }] }] });

// The guide's Setup is linked from its own toc and #setup, from tides and notes by path, and from notes by [[Guide#Setup]].
const GUIDE = {
  title: 'Guide',
  blocks: [{ type: 'toc', items: [{ text: 'Setup', level: 2, anchor: 'setup' }, { text: 'Usage', level: 2, anchor: 'usage' }] }, setup('Setup'), linked('#setup'), { type: 'heading', level: 2, text: 'Usage' }],
};
const TIDES = { title: 'Tides', blocks: [{ type: 'heading', level: 1, text: 'Tides' }, linked('./guide.json#setup', './guide.json#usage')] };
const NOTES = { title: 'Notes', blocks: [{ type: 'heading', level: 1, text: 'Notes' }, linked('./guide.json#setup'), wiki('Guide#Setup')] };
const textOf = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

let n = 0;
function folder() {
  const dir = path.join(tmp, `docs-${n++}`);
  fs.mkdirSync(dir);
  for (const [name, doc] of Object.entries({ 'guide.json': GUIDE, 'tides.json': TIDES, 'notes.json': NOTES })) fs.writeFileSync(path.join(dir, name), textOf(doc));
  return dir;
}
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const hrefs = (doc) => JSON.stringify(doc).match(/"(?:href|target|anchor)":"[^"]*"/g);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--rename rewords the heading, marks kept, and moves #setup, ./guide.json#setup and [[Guide#Setup]] to the new anchor; links --check finds none dead', async () => {
  const dir = folder();
  const r = await call(['anchors', dir, '--rename', path.join(dir, 'guide.json#setup'), '--to', 'Getting set up']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /tides\.json: moved 1 link\n {2}\.\/guide\.json#setup -> \.\/guide\.json#getting-set-up\n/);
  assert.match(r.stdout, /notes\.json: moved 2 links\n/);
  const guide = JSON.parse(read(dir, 'guide.json'));
  assert.deepEqual(guide.blocks[1], setup('Getting set up'));
  assert.deepEqual(hrefs(guide), ['"anchor":"getting-set-up"', '"anchor":"usage"', '"href":"#getting-set-up"']);
  assert.deepEqual(hrefs(JSON.parse(read(dir, 'tides.json'))), ['"href":"./guide.json#getting-set-up"', '"href":"./guide.json#usage"']);
  assert.deepEqual(hrefs(JSON.parse(read(dir, 'notes.json'))), ['"href":"./guide.json#getting-set-up"', '"target":"Guide#getting-set-up"']);
  const check = await call(['links', dir, '--check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('the files --rename writes equal the lsp Update links edits for the same rewording', async () => {
  const dir = folder();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const reworded = textOf({ ...GUIDE, blocks: GUIDE.blocks.map((b, i) => (i === 1 ? setup('Getting set up') : b)) });
  const lsp = headingRenames(() => [dir], () => undefined);
  lsp.opened(uri('guide.json'), textOf(GUIDE));
  const line = reworded.split('\n').findIndex((l) => l.includes('Getting set up'));
  const [update] = lsp.actions(uri('guide.json'), reworded, { range: { start: { line, character: 4 }, end: { line, character: 4 } }, context: { diagnostics: [] } });
  assert.equal(update.title, 'Update links to #getting-set-up');
  const r = await call(['anchors', dir, '--rename', path.join(dir, 'guide.json#setup'), '--to', 'Getting set up']);
  assert.equal(r.status, 0, r.stderr);
  const apply = (text, edits) => {
    const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
    const at = (p) => starts[p.line] + p.character;
    return [...edits].sort((a, b) => at(b.range.start) - at(a.range.start)).reduce((out, e) => out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end)), text);
  };
  assert.equal(read(dir, 'tides.json'), apply(textOf(TIDES), update.edit.changes[uri('tides.json')]));
  assert.equal(read(dir, 'notes.json'), apply(textOf(NOTES), update.edit.changes[uri('notes.json')]));
  assert.deepEqual(JSON.parse(read(dir, 'guide.json')), JSON.parse(apply(reworded, update.edit.changes[uri('guide.json')])));
});

test('--keep-id gives the heading id setup and changes no link; --dry-run writes nothing', async () => {
  const dir = folder();
  const kept = await call(['anchors', dir, '--rename', path.join(dir, 'guide.json#setup'), '--to', 'Getting set up', '--keep-id']);
  assert.equal(kept.status, 0, kept.stderr);
  const guide = JSON.parse(read(dir, 'guide.json'));
  assert.deepEqual(guide.blocks[1], { ...setup('Getting set up'), id: 'setup' });
  assert.deepEqual(hrefs(guide), hrefs(GUIDE));
  assert.equal(read(dir, 'tides.json'), textOf(TIDES));
  assert.equal(read(dir, 'notes.json'), textOf(NOTES));

  const dry = folder();
  const r = await call(['anchors', dry, '--rename', path.join(dry, 'guide.json#setup'), '--to', 'Getting set up', '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /would be "Getting set up", anchor #getting-set-up\n/);
  assert.match(r.stdout, /notes\.json: would move 2 links\n {2}\.\/guide\.json#setup -> \.\/guide\.json#getting-set-up\n {2}Guide#Setup -> Guide#getting-set-up\n/);
  for (const [name, doc] of [['guide.json', GUIDE], ['tides.json', TIDES], ['notes.json', NOTES]]) assert.equal(read(dry, name), textOf(doc), name);
});

test('an anchor with no heading is a usage error naming the closest, and nothing is written', async () => {
  const dir = folder();
  const r = await call(['anchors', dir, '--rename', path.join(dir, 'guide.json#setpu'), '--to', 'Getting set up']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /has no heading #setpu; the closest is #setup/);
  assert.equal(read(dir, 'guide.json'), textOf(GUIDE));
});
