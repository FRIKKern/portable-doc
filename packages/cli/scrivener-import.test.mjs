// SPDX-License-Identifier: Apache-2.0
// import novel.scriv -o folder: a Scrivener project's Draft (and with --research its Research) folder as a folder
// of docs in binder order, each text read through the RTF import, synopses and labels kept, cut under 1 s.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { FOLDER_CAP, isScrivener, readScrivener } from './scrivener-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-scrivener-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const item = (uuid, type, title, inner = '') => `<BinderItem UUID="${uuid}" Type="${type}"><Title>${title}</Title>${inner}</BinderItem>`;
const meta = (label, status, compile = 'Yes') => `<MetaData><LabelID>${label}</LabelID><StatusID>${status}</StatusID><IncludeInCompile>${compile}</IncludeInCompile></MetaData>`;
const BINDER = `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Version="2.0">
  <Binder>
    ${item('D-0', 'DraftFolder', 'Manuscript', `<Children>${item('A-1', 'Text', 'Chapter One', meta(1, 0))}${item('B-2', 'Text', 'Chapter Two', meta(-1, -1, 'No'))}</Children>`)}
    ${item('R-0', 'ResearchFolder', 'Research', `<Children>${item('C-3', 'Text', 'Old maps')}${item('P-4', 'PDF', 'A scan')}</Children>`)}
    ${item('T-0', 'TrashFolder', 'Trash', `<Children>${item('X-9', 'Text', 'Cut scene')}</Children>`)}
  </Binder>
  <LabelSettings><Labels><Label ID="-1">No Label</Label><Label ID="1">Chapter</Label></Labels></LabelSettings>
  <StatusSettings><StatusItems><Status ID="-1">No Status</Status><Status ID="0">First Draft</Status></StatusItems></StatusSettings>
</ScrivenerProject>`;
const rtf = (words) => `{\\rtf1\\ansi{\\fonttbl\\f0 Times;}\\f0 ${words}\\par}`;

/** A .scriv project in the temp folder: `binder` as its .scrivx and each [uuid, rtf, synopsis] as its files. */
function project(name, binder, items = []) {
  const dir = path.join(tmp, `${name}.scriv`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.scrivx`), binder);
  for (const [uuid, text, synopsis] of items) {
    fs.mkdirSync(path.join(dir, 'Files', 'Data', uuid), { recursive: true });
    if (text !== undefined) fs.writeFileSync(path.join(dir, 'Files', 'Data', uuid, 'content.rtf'), text);
    if (synopsis !== undefined) fs.writeFileSync(path.join(dir, 'Files', 'Data', uuid, 'synopsis.txt'), synopsis);
  }
  return dir;
}

const novel = project('novel', BINDER, [
  ['A-1', rtf('It was a {\\b dark} night.'), 'The storm comes.\n'],
  ['B-2', rtf('Morning.'), 'After.'],
  ['C-3', rtf('Maps of the coast.'), undefined],
  ['X-9', rtf('Gone.'), undefined],
]);

test('the Draft imports as two docs in binder order, read through the RTF import, with synopses, labels and an index doc', () => {
  assert.ok(isScrivener(novel));
  assert.equal(isScrivener(tmp), false);
  const got = readScrivener(novel);
  assert.deepEqual(got.notices, []);
  assert.deepEqual(
    got.docs.map((d) => d.file),
    [path.join('manuscript', 'chapter-one.json'), path.join('manuscript', 'chapter-two.json'), path.join('manuscript', 'index.json')],
  );
  for (const d of got.docs) assert.ok(validate(d.doc).ok, JSON.stringify(validate(d.doc)));
  const [one, two, index] = got.docs.map((d) => d.doc);
  assert.equal(one.title, 'Chapter One');
  assert.deepEqual(one.meta, { description: 'The storm comes.', label: 'Chapter', status: 'First Draft' });
  assert.deepEqual(one.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'It was a ' }, { type: 'strong', children: [{ type: 'text', value: 'dark' }] }, { type: 'text', value: ' night.' }] }]);
  assert.deepEqual(two.meta, { description: 'After.', compile: false });
  assert.equal(index.title, 'Manuscript');
  assert.deepEqual(
    index.blocks[0].items.map((i) => i[0].href),
    ['./chapter-one.json', './chapter-two.json'],
  );
  assert.ok(!JSON.stringify(got.docs).includes('Gone.'), 'the Trash is skipped');
});

test('--research adds the Research folder; a PDF is left out with a notice; the CLI writes the folder of docs', () => {
  const got = readScrivener(novel, { research: true });
  assert.deepEqual(
    got.docs.map((d) => d.file).slice(3),
    [path.join('research', 'old-maps.json'), path.join('research', 'index.json')],
  );
  assert.deepEqual(
    got.notices.map((n) => [n.code, n.count]),
    [['scrivener_items_left_out', 1]],
  );
  const out = path.join(tmp, 'out');
  const r = run(['import', novel, '-o', out, '--research', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).files.length, 5);
  assert.equal(json(path.join(out, 'research', 'old-maps.json')).title, 'Old maps');
  assert.equal(json(path.join(out, 'manuscript', 'chapter-two.json')).meta.compile, false);
  assert.equal(fs.existsSync(path.join(out, 'trash')), false);
  assert.match(run(['import', path.join(tmp, 'nothing.md'), '--research']).stderr, /--research goes with a Scrivener \.scriv project/);
});

test('a DOCTYPE and its entities are never read, and a content.rtf leading outside the project is not followed', () => {
  const secret = path.join(tmp, 'secret.rtf');
  fs.writeFileSync(secret, rtf('SECRET'));
  const binder = BINDER.replace('<ScrivenerProject', `<!DOCTYPE p [<!ENTITY e SYSTEM "file://${secret}">]>\n<ScrivenerProject`).replace('Chapter One', 'One &e; &amp; &#65;');
  const dir = project('hostile', binder, [['B-2', undefined, undefined]]);
  fs.symlinkSync(secret, path.join(dir, 'Files', 'Data', 'B-2', 'content.rtf'));
  const got = readScrivener(dir);
  assert.equal(got.docs[0].doc.title, 'One &e; & A');
  assert.ok(!JSON.stringify(got).includes('SECRET'));
  assert.deepEqual(
    got.docs[1].notices.map((n) => n.code),
    ['scrivener_file_left_out'],
  );
});

test(`a binder of 10,000 nested folders is cut at ${FOLDER_CAP} deep under 1 s, and a tiny budget cuts the walk`, () => {
  const n = 10_000;
  const deep = `<ScrivenerProject><Binder><BinderItem UUID="D" Type="DraftFolder"><Title>Draft</Title><Children>${'<BinderItem UUID="F" Type="Folder"><Title>F</Title><Children>'.repeat(n)}${'</Children></BinderItem>'.repeat(n)}</Children></BinderItem></Binder></ScrivenerProject>`;
  const dir = project('deep', deep);
  const got = underBudget(1000, () => readScrivener(dir));
  assert.equal(got.docs.length, FOLDER_CAP);
  assert.deepEqual(
    got.notices.map((x) => [x.code, x.count]),
    [['scrivener_too_deep', 1]],
  );
  const chapters = Array.from({ length: 50 }, (_, i) => item(`A-${i}`, 'Text', `Chapter ${i}`)).join('');
  const long = project('long', `<ScrivenerProject><Binder>${item('D-0', 'DraftFolder', 'Draft', `<Children>${chapters}</Children>`)}</Binder></ScrivenerProject>`);
  const cut = readScrivener(long, { limits: { budget: 20_000 } });
  assert.ok(cut.docs.length > 1 && cut.docs.length < 51, String(cut.docs.length));
  assert.deepEqual(
    cut.notices.map((x) => x.code),
    ['import_work_spent'],
  );
  assert.equal(readScrivener(long).docs.length, 51);
});

test('a binder hard-linked to a file outside the project is refused by name; a content.rtf that is a FIFO is left out without waiting', { skip: process.platform === 'win32' }, () => {
  const outside = path.join(tmp, 'outside.scrivx');
  fs.writeFileSync(outside, BINDER);
  const dir = path.join(tmp, 'hard.scriv');
  fs.mkdirSync(dir);
  fs.linkSync(outside, path.join(dir, 'hard.scrivx'));
  assert.deepEqual(readScrivener(dir), { error: { kind: 'read', message: 'hard.scrivx is a hard link, which can be a file from outside the export, so it is not read' } });
  const fifo = project('fifo', BINDER, [['A-1', undefined, undefined], ['B-2', rtf('Morning.'), undefined]]);
  assert.equal(spawnSync('mkfifo', [path.join(fifo, 'Files', 'Data', 'A-1', 'content.rtf')]).status, 0);
  const got = underBudget(1000, () => readScrivener(fifo));
  assert.deepEqual(got.docs.map((d) => d.doc.title), ['Chapter One', 'Chapter Two', 'Manuscript']);
  assert.match(JSON.stringify(got.docs[1].doc), /Morning\./);
});
