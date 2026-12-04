// The Tags panel's Rename… (tags-rename.js): in an Open folder, a tag renamed in every doc as portable-doc tags
// --rename renames it, meta.tags deduplicated and nested #tag nodes following, as one step undoRename takes back;
// a doc that would not validate is left and named; and the rename bundles for the browser with tags' own code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { renameTag, undoRename } from './playground/tags-rename.js';
import { browserBuildSync as buildSync } from './playground/build.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const t = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const DOCS = {
  'pager.json': { title: 'Pager', meta: { tags: ['ops'] }, blocks: [{ type: 'list', ordered: false, items: [{ content: [t('Page '), tag('Ops/oncall'), t(' first.')] }] }] },
  'runbook.json': { title: 'Runbook', meta: { tags: ['Ops', 'ops'] }, blocks: [{ type: 'paragraph', content: [t('See '), tag('Ops'), t('.')] }] },
  'shifts.json': { title: 'Shifts', meta: { tags: ['Ops/oncall'] }, blocks: [{ type: 'paragraph', text: 'The rota.' }] },
};
const json = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const folderOf = (docs = DOCS) => ({ docs: Object.entries(docs).map(([p, doc]) => ({ path: p, text: json(doc), base: '', past: [], problems: 0 })), open: 0, message: '' });
const docsOf = (folder) => folder.docs.map((d) => JSON.parse(d.text));

test('renaming Ops to ops gives the docs portable-doc tags --rename gives, meta.tags deduplicated and #ops/oncall; one undo restores all three', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-rename-'));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), json(doc));
    const said = { out: '', err: '' };
    const io = { stdout: (x) => void (said.out += x), stderr: (x) => void (said.err += x), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['tags', '--rename', 'Ops', 'ops', dir, '--write'], io), 0, said.err);

    const folder = folderOf();
    const before = folder.docs.map((d) => d.text);
    const out = renameTag(folder, 'Ops', 'ops', folder.docs[0].text);
    assert.equal(out.error, undefined, out.error);
    assert.deepEqual(out.folder.docs.map((d) => d.text), Object.keys(DOCS).map((name) => fs.readFileSync(path.join(dir, name), 'utf8')));
    const [pager, runbook, shifts] = docsOf(out.folder);
    assert.deepEqual(runbook.meta.tags, ['ops'], 'meta.tags keeps ops once');
    assert.equal(pager.blocks[0].items[0].content[1].name, 'ops/oncall', 'a nested tag inside a list follows');
    assert.deepEqual(shifts.meta.tags, ['ops/oncall']);
    assert.equal(out.message, 'Renamed #Ops to #ops in 3 docs; merged into #ops, used already.');
    assert.deepEqual(out.merged, ['ops']);
    assert.equal(out.text, out.folder.docs[0].text, 'the editor shows the open doc after the rename');

    const back = undoRename(out.folder);
    assert.deepEqual(back.folder.docs.map((d) => d.text), before, 'one undo takes the rename back in all three docs');
    assert.equal(back.text, before[0]);
    assert.equal(back.folder.lastRename, null);
    assert.equal(undoRename(back.folder), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a doc that would not validate is left and named, the others renamed; an edit since keeps undo from overwriting it', () => {
  const broken = { title: 'Broken', meta: { tags: ['Ops'] }, blocks: [{ type: 'heading', level: 9, text: 'Too deep' }] };
  const folder = folderOf({ ...DOCS, 'broken.json': broken });
  const out = renameTag(folder, 'Ops', 'ops', folder.docs[0].text);
  assert.equal(out.error, undefined, out.error);
  assert.equal(out.left.length, 1);
  assert.match(out.message, /in 3 docs;.* Left as it is: broken\.json \(it would not validate: /);
  assert.equal(out.folder.docs[3].text, folder.docs[3].text, 'the doc that would not validate is unchanged');
  const edited = { ...out.folder, docs: out.folder.docs.map((d, i) => (i === 1 ? { ...d, text: `${d.text} ` } : d)) };
  assert.equal(undoRename(edited), null);
});

test('the editor text is renamed too; a renamed doc steps back with Undo in this doc; no use, no name or the same name changes nothing', () => {
  const folder = folderOf();
  const typed = json({ ...DOCS['pager.json'], meta: { tags: ['Ops', 'draft'] } });
  const out = renameTag(folder, '#Ops', ' ops ', typed);
  assert.deepEqual(JSON.parse(out.text).meta.tags, ['ops', 'draft']);
  assert.deepEqual(out.folder.docs[0].past, [folder.docs[0].text, typed], 'the typed text is one step back');
  assert.match(renameTag(folder, 'nope', 'ops', folder.docs[0].text).error, /no doc in the folder uses #nope/);
  assert.match(renameTag(folder, 'Ops', '', folder.docs[0].text).error, /new name/);
  assert.match(renameTag(folder, 'ops', '#ops', folder.docs[0].text).error, /the same/);
  assert.equal(folder.lastRename, undefined);
});

test('the rename bundles for the browser with tags-core.js, no node: import and no command module, and the playground uses it', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/tags-rename.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/tags-core.js'), "tags --rename's retag is bundled, not copied");
  assert.deepEqual(inputs.filter((f) => f.startsWith('node:') || f.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/playground/main.jsx'), 'utf8'), /from '\.\/tags-rename\.js'/);
});
