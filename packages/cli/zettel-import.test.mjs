import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { dateOf, isZettel, readZettelNote, relinkZettel } from './zettel-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-zettel-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const written = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

// Three notes as The Archive and Zettlr name them, linking by [[ID]], [[ID Title]] and §ID; one ID no note has.
const zk = path.join(tmp, 'zk');
fs.mkdirSync(zk);
fs.writeFileSync(path.join(zk, '202312031200 First note.md'), 'See [[202312031201]] and [[202312031202 Third note]].\n\n#idea #zk\n');
fs.writeFileSync(path.join(zk, '202312031201.md'), '# Second note\n\nBack to §202312031200 and [[202001010000]].\n');
fs.writeFileSync(path.join(zk, '20231203120230 Third note.md'), 'Tagged #idea.\n');
fs.writeFileSync(path.join(zk, '202312031202 Third note.md'), 'The real third, see §20231203120230.\n');

test('a Zettelkasten folder is told by its ID-named notes; a folder of plain notes is not; an ID names its time', () => {
  assert.equal(isZettel(zk), true);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.md'), '# A\n');
  fs.writeFileSync(path.join(plain, '202312031200 b.md'), '# B\n');
  assert.equal(isZettel(plain), false, 'one ID-named note is not enough');
  assert.equal(isZettel(path.join(zk, '202312031201.md')), false, 'a file is no folder, not a thrown error');
  assert.equal(dateOf('202312031200'), '2023-12-03T12:00:00');
  assert.equal(dateOf('20231203120230'), '2023-12-03T12:02:30');
  assert.equal(dateOf('202313031200'), undefined, 'month 13 is no time');
});

test('import writes one doc per note, named by title, with meta.id and meta.date, ID links resolved and tags kept', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', zk, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(written(out), ['first-note.json', 'second-note.json', 'third-note-2.json', 'third-note.json']);

  const first = json(path.join(out, 'first-note.json'));
  assert.equal(first.title, 'First note');
  assert.deepEqual(first.meta, { id: '202312031200', date: '2023-12-03T12:00:00' });
  assert.deepEqual(first.blocks[0].content, [t('See '), link('./second-note.json', '202312031201'), t(' and '), link('./third-note.json', '202312031202 Third note'), t('.')]);
  assert.deepEqual(first.blocks[1].content.filter((n) => n.type === 'tag').map((n) => n.name), ['idea', 'zk']);

  const second = json(path.join(out, 'second-note.json'));
  assert.equal(second.title, 'Second note', 'an ID-only name takes its first heading');
  assert.deepEqual(second.meta, { id: '202312031201', date: '2023-12-03T12:01:00' });
  assert.deepEqual(second.blocks[1].content.slice(0, 3), [t('Back to '), link('./first-note.json', '§202312031200'), t(' and ')]);
  assert.equal(second.blocks[1].content[3].type, 'wikilink', 'an ID no note has stays as written');
  const notices = report.files.find((f) => f.file === '202312031201.md').notices;
  assert.ok(notices.some((n) => n.code === 'zettel_link_kept' && n.fix.includes('202001010000')));

  // Two notes titled alike: sorted by name, the second is -2.
  const third = json(path.join(out, 'third-note.json'));
  assert.deepEqual(third.blocks[0].content, [t('The real third, see '), link('./third-note-2.json', '§20231203120230'), t('.')]);
  assert.equal(json(path.join(out, 'third-note-2.json')).meta.date, '2023-12-03T12:02:30');
  for (const name of written(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('--keep-ids names docs by ID; --keep-wikilinks links to titles; the flags need a Zettelkasten folder', () => {
  const out = path.join(tmp, 'ids');
  assert.equal(run(['import', zk, '-o', out, '--keep-ids']).status, 0);
  assert.deepEqual(written(out), ['202312031200.json', '202312031201.json', '202312031202.json', '20231203120230.json']);
  assert.equal(json(path.join(out, '202312031200.json')).blocks[0].content[1].href, './202312031201.json');

  const wiki = path.join(tmp, 'wiki');
  assert.equal(run(['import', zk, '-o', wiki, '--keep-wikilinks']).status, 0);
  const node = json(path.join(wiki, 'first-note.json')).blocks[0].content[1];
  assert.deepEqual([node.type, node.target], ['wikilink', 'Second note']);

  const plain = path.join(tmp, 'plain-notes');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.md'), 'See [[202312031200]].\n');
  assert.equal(run(['import', plain, '-o', path.join(tmp, 'p1'), '--keep-ids']).status, 2);
  assert.equal(run(['import', plain, '-o', path.join(tmp, 'p2'), '--from', 'zettel']).status, 0, '--from zettel reads any folder');
  assert.equal(run(['import', path.join(zk, '202312031201.md'), '-o', path.join(tmp, 'x.json'), '--from', 'zettel']).status, 2);
});

test('a note of 100,000 ID links and 100,000 §IDs is cut by the meter under 1 s', () => {
  const text = `${'[[202312031200]] '.repeat(100_000)}\n\n${'§202312031200 '.repeat(100_000)}\n\nafter`;
  const byId = new Map([['202312031200', { doc: 'first.json', title: 'First' }]]);
  const got = underBudget(1000, () => {
    const note = readZettelNote(text, { budget: Math.round(text.length * 1.5) });
    return { ...note, said: [...note.notices, ...relinkZettel(note.doc, 'page.json', byId, note.meter)] };
  });
  assert.ok(got.said.some((n) => n.code === 'import_work_spent'), 'the meter cut the note');
  assert.match(JSON.stringify(got.doc.blocks), /after/);
  // Parsed within the budget, the link rewriting draws on the same meter and stops where it runs out.
  const links = '[[202312031200]] '.repeat(5_000);
  const cut = readZettelNote(links, { budget: links.length * 2 + 100 });
  const said = relinkZettel(cut.doc, 'page.json', byId, cut.meter);
  assert.ok(said.some((n) => n.code === 'import_work_spent' && /links past/.test(n.fix)));
  assert.ok(cut.doc.blocks[0].content.some((n) => n.type === 'wikilink'), 'links past the budget kept as written');
});
