// The Folder pane's Relink panel (folder-relink.js): in an Open folder, an address or a whole domain moved in every
// doc as portable-doc relink and relink --domain move it, each change listed first and all made as one step
// undoRelink takes back; a javascript: or data: new address is refused; and it bundles for the browser with
// relink's own code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { relinkAcross, relinkPlan, undoRelink } from './playground/folder-relink.js';
import { browserBuildSync as buildSync } from './playground/build.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const DOCS = {
  'guide.json': { title: 'Guide', blocks: [{ type: 'paragraph', content: [link('the old page', './old.json#tides')] }, { type: 'image', src: 'https://old.com/img/boat.png', alt: 'A boat' }] },
  'notes.json': { title: 'Notes', blocks: [{ type: 'paragraph', content: [link('Old', './old.json'), link(' site', 'http://Old.com/a?b=1#c')] }, { type: 'paragraph', content: [link('kept', './older.json')] }] },
  'other.json': { title: 'Other', blocks: [{ type: 'paragraph', content: [link('elsewhere', 'https://notold.com/x')] }] },
};
const json = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const folderOf = () => ({ docs: Object.entries(DOCS).map(([p, doc]) => ({ path: p, text: json(doc), base: '', past: [], problems: 0 })), open: 0, message: '' });

/** The texts portable-doc `args` (then the folder) leaves in a folder of DOCS. */
async function cliTexts(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-relink-'));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), json(doc));
    const said = { out: '', err: '' };
    const io = { stdout: (x) => void (said.out += x), stderr: (x) => void (said.err += x), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(args.map((a) => (a === '<dir>' ? dir : a)), io), 0, said.err);
    return Object.keys(DOCS).map((name) => fs.readFileSync(path.join(dir, name), 'utf8'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('relinking ./old.json to ./new.json lists the two links that use it, rewrites them as relink --write does, and one undo restores every doc', async () => {
  const folder = folderOf();
  const before = folder.docs.map((d) => d.text);
  const ask = { from: './old.json', to: './new.json' };
  assert.deepEqual(relinkPlan(folder, ask, folder.docs[0].text).rows, [
    { index: 0, file: 'guide.json', path: '/blocks/0', from: './old.json#tides', to: './new.json#tides' },
    { index: 1, file: 'notes.json', path: '/blocks/0', from: './old.json', to: './new.json' },
  ]);
  const out = relinkAcross(folder, ask, folder.docs[0].text);
  assert.equal(out.error, undefined, out.error);
  assert.deepEqual(out.folder.docs.map((d) => d.text), await cliTexts(['relink', './old.json', './new.json', '<dir>', '--write']));
  assert.equal(out.message, 'Relinked 2 links in 2 docs.');
  assert.equal(out.text, out.folder.docs[0].text, 'the editor shows the open doc after the relink');
  assert.equal(out.folder.docs[2].text, before[2], 'a doc with no such link is untouched');

  const back = undoRelink(out.folder);
  assert.deepEqual(back.folder.docs.map((d) => d.text), before, 'one undo takes the relink back in every doc');
  assert.equal(back.text, before[0]);
  assert.equal(undoRelink(back.folder), null);
  const edited = { ...out.folder, docs: out.folder.docs.map((d, i) => (i === 1 ? { ...d, text: `${d.text} ` } : d)) };
  assert.equal(undoRelink(edited), null, 'an edit since keeps undo from overwriting it');
});

test('domain mode moves every link on old.com to new.com keeping scheme, path, query and fragment, as relink --domain does', async () => {
  const folder = folderOf();
  const ask = { domain: true, from: 'old.com', to: 'new.com' };
  assert.deepEqual(relinkPlan(folder, ask, folder.docs[0].text).rows.map((r) => `${r.file} ${r.from} -> ${r.to}`), [
    'guide.json https://old.com/img/boat.png -> https://new.com/img/boat.png',
    'notes.json http://Old.com/a?b=1#c -> http://new.com/a?b=1#c',
  ]);
  const out = relinkAcross(folder, ask, folder.docs[0].text);
  assert.deepEqual(out.folder.docs.map((d) => d.text), await cliTexts(['relink', '--domain', 'old.com', 'new.com', '<dir>']));
  assert.deepEqual(undoRelink(out.folder).folder.docs.map((d) => d.text), folder.docs.map((d) => d.text));
});

test('an unsafe new address, a host with a path, an empty or unchanged address, or nothing to move changes nothing', () => {
  const folder = folderOf();
  const text = folder.docs[0].text;
  assert.match(relinkAcross(folder, { from: './old.json', to: 'javascript:alert(1)' }, text).error, /not a safe address/);
  assert.match(relinkPlan(folder, { from: './old.json', to: ' data:text/html,hi' }, text).error, /not a safe address/);
  assert.match(relinkPlan(folder, { domain: true, from: 'old.com', to: 'new.com/x' }, text).error, /bare host/);
  assert.match(relinkPlan(folder, { from: './old.json', to: '' }, text).error, /old address and the new one/);
  assert.match(relinkPlan(folder, { domain: true, from: 'OLD.com', to: 'old.com' }, text).error, /the same/);
  assert.match(relinkPlan(folder, { prefix: true, from: './old', to: './new/' }, text).error, /ends with \//);
  assert.match(relinkAcross(folder, { from: './gone.json', to: './new.json' }, text).error, /no link in the folder is to \.\/gone\.json/);
  assert.equal(folder.lastRelink, undefined);
});

test('the relink bundles for the browser with relink-domain.js and move-section-core.js, no node: import and no command module, and the playground uses it', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/folder-relink.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  for (const f of ['packages/cli/relink-domain.js', 'packages/cli/move-section-core.js']) assert.ok(inputs.includes(f), `${f} is bundled, not copied`);
  assert.deepEqual(inputs.filter((f) => f.startsWith('node:') || f.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/playground/main.jsx'), 'utf8'), /from '\.\/folder-relink\.js'/);
});
