import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { enexNotes, importEnex } from './enex-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-enex-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const hash = crypto.createHash('md5').update(png).digest('hex');
const note = ({ title, content, tags = [], extra = '' }) => `<note><title>${title}</title><content><![CDATA[<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd">
<en-note>${content}</en-note>]]></content><created>20240115T093000Z</created><updated>20240116T101500Z</updated>${tags.map((t) => `<tag>${t}</tag>`).join('')}${extra}</note>`;
const resource = `<resource><data encoding="base64">
${png.toString('base64')}
</data><mime>image/png</mime><resource-attributes><file-name>photo.png</file-name></resource-attributes></resource>`;
// Two notes: one with tags, a checked and an unchecked to-do, a PNG, a link to the other note and an encrypted part.
const enex = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export export-date="20240201T120000Z" application="Evernote" version="10">
${note({
  title: 'Groceries &amp; more',
  tags: ['home', 'shopping'],
  content: `<div>Buy these:</div><div><en-todo checked="true"/>Milk</div><div><en-todo checked="false"/>Bread</div><div><en-media hash="${hash}" type="image/png"/></div><div>See <a href="evernote:///view/1/s1/aaaa/aaaa/">Recipes</a>.</div><en-crypt hint="pin">U2FsdGVk</en-crypt>`,
  extra: resource,
})}
${note({ title: 'Recipes', content: '<h1>Pancakes</h1><p>Flour and eggs, see <a href="evernote:///view/1/s1/bbbb/bbbb/">Elsewhere</a>.</p>' })}
</en-export>
`;
const file = path.join(tmp, 'notebook.enex');
fs.writeFileSync(file, enex);
const flat = (v) => JSON.stringify(v);
const addresses = (doc) => [...flat(doc).matchAll(/"(?:href|src)":"([^"]+)"/g)].map((m) => m[1]);

test('import notebook.enex -o folder: one valid doc per note with title, tags and dates, a checklist, the PNG beside it as an image, the link to the other note its doc', () => {
  const out = path.join(tmp, 'out');
  const r = run(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.files.map((f) => path.basename(f.output)), ['groceries-more.json', 'recipes.json']);
  const groceries = JSON.parse(fs.readFileSync(path.join(out, 'groceries-more.json'), 'utf8'));
  const recipes = JSON.parse(fs.readFileSync(path.join(out, 'recipes.json'), 'utf8'));
  assert.equal(groceries.title, 'Groceries & more');
  assert.deepEqual(groceries.meta, { tags: ['home', 'shopping'], date: '2024-01-15T09:30:00Z', updated: '2024-01-16T10:15:00Z' });
  assert.equal(recipes.title, 'Recipes');
  const list = groceries.blocks.find((b) => b.type === 'list');
  assert.equal(list?.task, true, flat(groceries.blocks));
  assert.deepEqual(list.items.map((i) => [flat(i.content).match(/"value":"([^"]+)"/)[1], i.checked]), [['Milk', true], ['Bread', false]]);
  const image = groceries.blocks.find((b) => b.type === 'image');
  assert.equal(image?.src, './groceries-more-files/photo.png', flat(groceries.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'groceries-more-files', 'photo.png')), png);
  assert.ok(addresses(groceries).includes('./recipes.json'), `the link to the other note: ${addresses(groceries)}`);
  assert.ok(!flat(groceries).includes('U2FsdGVk'), 'the encrypted text is left out');
  assert.ok(report.files[0].notices.some((n) => n.code === 'enex_encrypted_left_out'), flat(report.files[0].notices));
  // A link to a note not in the export stays as written, with its notice.
  assert.ok(addresses(recipes).includes('evernote:///view/1/s1/bbbb/bbbb/'), flat(recipes));
  assert.ok(report.files[1].notices.some((n) => n.code === 'enex_note_link_kept'), flat(report.files[1].notices));
  for (const doc of report.files) {
    const v = run(['validate', doc.output]);
    assert.equal(v.status, 0, v.stdout + v.stderr);
  }
});

test('import .enex says each file it writes and its notices; -o is required and must be a folder', () => {
  const out = path.join(tmp, 'lines');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /notebook\.enex -> .*groceries-more\.json\n/);
  assert.match(r.stderr, /notebook\.enex:groceries-more\.json: enex_encrypted_left_out at \/blocks/);
  assert.equal(run(['import', file]).status, 2);
  fs.writeFileSync(path.join(tmp, 'plain.json'), '{}');
  assert.equal(run(['import', file, '-o', path.join(tmp, 'plain.json')]).status, 2);
});

test('the export is read in chunks, a note at a time: a tiny chunk gives the same notes, a note past the cap is skipped', () => {
  const whole = [...enexNotes(file)].map((n) => n.text);
  assert.equal(whole.length, 2);
  assert.deepEqual([...enexNotes(file, { chunk: 5 })].map((n) => n.text), whole);
  const capped = [...enexNotes(file, { chunk: 5, max: 600 })];
  assert.deepEqual(capped.map((n) => (n.tooLarge ? 'skipped' : 'read')), ['skipped', 'read']);
});

test('an attachment over the size cap is left out with a notice, its name kept as words; same titles get -2', () => {
  const twice = path.join(tmp, 'twice.enex');
  fs.writeFileSync(twice, `<en-export>${note({ title: 'Same', content: `<div><en-media hash="${hash}" type="image/png"/></div>`, extra: resource })}${note({ title: 'Same', content: '<p>Two</p>' })}</en-export>`);
  const out = path.join(tmp, 'capped');
  const got = importEnex(twice, out, { maxResource: 4 });
  assert.equal(got.error, undefined);
  assert.deepEqual(got.docs.map((d) => path.basename(d.output)), ['same.json', 'same-2.json']);
  assert.ok(got.docs[0].notices.some((n) => n.code === 'enex_resource_too_large' && n.file === 'photo.png'), flat(got.docs[0].notices));
  assert.ok(!fs.existsSync(path.join(out, 'same-files')), 'nothing written for it');
  assert.match(flat(JSON.parse(fs.readFileSync(path.join(out, 'same.json'), 'utf8')).blocks), /photo\.png/);
});

test('a file with no note is not an Evernote export: exit 2', () => {
  const empty = path.join(tmp, 'empty.enex');
  fs.writeFileSync(empty, '<en-export></en-export>');
  const r = run(['import', empty, '-o', path.join(tmp, 'none'), '--json']);
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).error.kind, 'read');
});

// task-64dcb8720a1e2465: each unclosed opener in a note's ENML scanned to the end of the note, so 640 kB took past 20 s.
test('a note of 640 kB of unclosed <li, <a, <p><en-todo/>, <en-crypt> and the like imports in under 2 s each', () => {
  const shapes = {
    li: '<li '.repeat(160_000),
    a: '<a '.repeat(160_000),
    todo: '<p><en-todo/>'.repeat(50_000),
    crypt: '<en-crypt>'.repeat(64_000),
    // Bypass shapes: the same openers spelt otherwise, and the other tags enmlHtml rewrites.
    divTodo: '<DIV class="x"> <en-todo checked="true">'.repeat(16_000),
    cryptAttrs: '<en-crypt hint="a"'.repeat(36_000),
    todoTag: '<en-todo checked="true"'.repeat(28_000),
    media: '<en-media hash="ab"'.repeat(36_000),
    href: '<a href="evernote:x'.repeat(32_000),
    checked: `<li style="${'--en-checked:true '.repeat(36_000)}`,
    hrefs: `<a ${' href="evernote:x'.repeat(36_000)}`,
    xml: '<?xml '.repeat(100_000),
    doctype: '<!DOCTYPE '.repeat(64_000),
  };
  for (const [name, content] of Object.entries(shapes)) {
    const one = path.join(tmp, `slow-${name}.enex`);
    fs.writeFileSync(one, `<en-export>${note({ title: name, content })}</en-export>`);
    const got = underBudget(2000, () => importEnex(one, path.join(tmp, `slow-${name}`)));
    assert.equal(got.error, undefined, name);
    assert.equal(got.docs.length, 1, name);
  }
});

test('closed to-do lines, en-crypt and evernote: links still read as before around unclosed ones', () => {
  const one = path.join(tmp, 'mixed.enex');
  const content = '<p><en-todo checked="true"/>Milk</p><DIV><en-todo/>Eggs</DIV><en-crypt>secret</en-crypt><en-crypt hint="x"/><p>See <a href="evernote:///view/1/s1/cccc/cccc/">there</a></p><p><en-todo/>no close';
  fs.writeFileSync(one, `<en-export>${note({ title: 'Mixed', content })}</en-export>`);
  const got = importEnex(one, path.join(tmp, 'mixed'));
  assert.equal(got.error, undefined);
  const doc = JSON.parse(fs.readFileSync(got.docs[0].output, 'utf8'));
  const list = doc.blocks.find((b) => b.type === 'list');
  assert.deepEqual(list.items.map((i) => [flat(i.content).match(/"value":"([^"]+)"/)[1], i.checked]), [['Milk', true], ['Eggs', false]]);
  assert.ok(!flat(doc).includes('secret'));
  assert.equal(got.docs[0].notices.find((n) => n.code === 'enex_encrypted_left_out')?.count, 2);
  assert.ok(addresses(doc).includes('evernote:///view/1/s1/cccc/cccc/'), flat(doc));
});
