// The playground's Tags panel (tags-panel.js): an Open folder's tags with their counts as portable-doc tags
// counts them, nested tags under their parent, a click filtering the file list, tags --similar would group
// flagged, an edit updating the counts, and the logic bundling for the browser with no node: import.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { tagRows } from '../packages/cli/commands/tags.js';
import { edit, switchTo } from './playground/folder.js';
import { pickTag, shownDocs, tagsPanel } from './playground/tags-panel.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const t = (value) => ({ type: 'text', value });
const DOCS = {
  'deploy.json': { title: 'Deploy', meta: { tags: ['ops'] }, blocks: [{ type: 'paragraph', content: [t('Page '), { type: 'tag', name: 'ops/oncall' }, t(' first.')] }] },
  'pager.json': { title: 'Pager', meta: { tags: ['ops'] }, blocks: [{ type: 'paragraph', text: 'Who is up.' }] },
  'runbook.json': { title: 'Runbook', meta: { tags: ['Ops'] }, blocks: [{ type: 'paragraph', text: 'Steps.' }] },
  'shifts.json': { title: 'Shifts', meta: { tags: ['ops/oncall'] }, blocks: [{ type: 'paragraph', text: 'The rota.' }] },
};
const json = (doc) => JSON.stringify(doc, null, 2);
const folderOf = () => ({ docs: Object.entries(DOCS).map(([p, doc]) => ({ path: p, text: json(doc), base: '', past: [], problems: 0 })), open: 0, message: '' });
const shape = (panel) => panel.rows.map(({ tag, name, count, depth, similar }) => ({ tag, name, count, depth, similar }));

test('four docs using ops, Ops and ops/oncall give rows with counts, ops/oncall nested under ops, ops and Ops flagged similar', () => {
  const panel = tagsPanel(folderOf());
  assert.deepEqual(shape(panel), [
    { tag: 'ops', name: 'ops', count: 2, depth: 0, similar: ['Ops'] },
    { tag: 'ops/oncall', name: 'oncall', count: 2, depth: 1, similar: [] },
    { tag: 'Ops', name: 'Ops', count: 1, depth: 0, similar: ['ops'] },
  ]);
  // The same counts and docs as portable-doc tags gives for the docs themselves.
  const cli = tagRows(Object.entries(DOCS).map(([file, doc]) => ({ file, doc })));
  const byTag = (rows) => Object.fromEntries(rows.map((r) => [r.tag, { count: r.count, docs: r.docs }]));
  assert.deepEqual(byTag(panel.rows), byTag(cli));
});

test('a click on ops filters the file list to its docs, and a second click shows every doc again', () => {
  const folder = folderOf();
  const panel = tagsPanel(folder);
  const picked = pickTag(null, 'ops');
  assert.equal(picked, 'ops');
  assert.deepEqual(shownDocs(folder, panel, picked).map((i) => folder.docs[i].path), ['deploy.json', 'pager.json']);
  assert.deepEqual(shownDocs(folder, panel, 'ops/oncall').map((i) => folder.docs[i].path), ['deploy.json', 'shifts.json']);
  assert.equal(pickTag(picked, 'ops'), null);
  assert.deepEqual(shownDocs(folder, panel, null), [0, 1, 2, 3]);
  assert.equal(pickTag('ops', 'Ops'), 'Ops', 'a click on another tag picks that one');
});

test("editing a doc's tags updates the counts, reading again only the doc that changed", () => {
  let folder = folderOf();
  const before = tagsPanel(folder);
  folder = switchTo(folder, 2, folder.docs[0].text);
  folder = edit(folder, json({ ...DOCS['runbook.json'], meta: { tags: ['ops'] } }));
  const after = tagsPanel(folder, before);
  assert.deepEqual(shape(after), [
    { tag: 'ops', name: 'ops', count: 3, depth: 0, similar: [] },
    { tag: 'ops/oncall', name: 'oncall', count: 2, depth: 1, similar: [] },
  ]);
  assert.equal(after.tags.get('pager.json'), before.tags.get('pager.json'), 'an unchanged doc is not read again');
  assert.notEqual(after.tags.get('runbook.json'), before.tags.get('runbook.json'));
  // Ops is gone, so a list filtered to it shows every doc.
  assert.deepEqual(shownDocs(folder, after, 'Ops'), [0, 1, 2, 3]);
  // Text that is not a doc has no tags.
  assert.deepEqual(shape(tagsPanel({ docs: [{ path: 'x.json', text: '{ not json' }] })), []);
});

test('the Tags panel bundles the tag walker of portable-doc tags for the browser, with no node: input', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/tags-panel.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/tags-core.js'), 'the walker is bundled, not copied');
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/playground/main.jsx'), 'utf8'), /from '\.\/tags-panel\.js'/);
});
