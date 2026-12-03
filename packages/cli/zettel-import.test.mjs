import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { idDate, importZettel, isZettel } from './zettel-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-zettel-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const t = (value) => ({ type: 'text', value });
const written = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const folderOf = (name, files) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  return dir;
};

// Three notes as The Archive, zk and Zettlr name them, linking by [[ID]], [[ID Title]] and §ID, one ID with no note.
const zettel = folderOf('zettel', {
  '202312031200 First Note.md': 'Links to [[20231203120100]] and [[202312031202 Third]], #idea\n',
  '20231203120100.md': '# Second Title\n\nBack to §202312031200, then [[202301010000]].\n',
  '202312031202 Third.md': '---\ntags: [zk]\n---\nSee [[202312031200|the first]].\n',
});
const plainFolder = folderOf('plain', { 'a.md': '# A\n', 'b.md': '# B\n', '202312031200 C.md': '# C\n' });

test('a folder whose notes are mostly named by a timestamp ID is a Zettelkasten; a folder of notes or a file is not', () => {
  assert.equal(isZettel(zettel), true);
  assert.equal(isZettel(plainFolder), false);
  assert.equal(isZettel(path.join(zettel, '20231203120100.md')), false);
  assert.equal(idDate('202312031200'), '2023-12-03T12:00');
  assert.equal(idDate('20231203120200'), '2023-12-03T12:02:00');
  assert.equal(idDate('202313031200'), undefined, 'no month 13');
});

test('import writes one doc per note named by title, with meta.id and meta.date from the ID, ID links to the docs and tags kept', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', zettel, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(written(out), ['first-note.json', 'second-title.json', 'third.json']);

  const first = json(path.join(out, 'first-note.json'));
  assert.equal(first.title, 'First Note');
  assert.deepEqual(first.meta, { id: '202312031200', date: '2023-12-03T12:00' });
  assert.deepEqual(first.blocks[0].content.slice(0, 4), [t('Links to '), { type: 'link', href: './second-title.json', children: [t('20231203120100')] }, t(' and '), { type: 'link', href: './third.json', children: [t('202312031202 Third')] }]);
  assert.ok(first.blocks[0].content.some((n) => n.type === 'tag' && n.name === 'idea'), '#idea kept as a tag');

  const second = json(path.join(out, 'second-title.json'));
  assert.equal(second.title, 'Second Title', 'title from the first heading when the name is only the ID');
  assert.deepEqual(second.meta, { id: '20231203120100', date: '2023-12-03T12:01:00' });
  assert.deepEqual(second.blocks[1].content.slice(0, 3), [t('Back to '), { type: 'link', href: './first-note.json', children: [t('§202312031200')] }, t(', then ')]);
  assert.equal(second.blocks[1].content[3].type, 'wikilink', 'an ID no note has stays as written');
  const noted = report.files.find((f) => f.file === '20231203120100.md');
  assert.deepEqual(noted.notices.map((n) => n.code), ['zettel_link_kept']);

  const third = json(path.join(out, 'third.json'));
  assert.deepEqual(third.meta, { id: '202312031202', date: '2023-12-03T12:02', tags: ['zk'] });
  assert.deepEqual(third.blocks[0].content[1], { type: 'link', href: './first-note.json', children: [t('the first')] });
  for (const name of written(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('--keep-ids names each doc by its ID; --keep-wikilinks links by title; neither goes with a plain note', () => {
  const ids = path.join(tmp, 'ids');
  assert.equal(run(['import', zettel, '-o', ids, '--keep-ids']).status, 0);
  assert.deepEqual(written(ids), ['202312031200.json', '20231203120100.json', '202312031202.json']);
  assert.equal(json(path.join(ids, '202312031200.json')).blocks[0].content[1].href, './20231203120100.json');

  const wiki = path.join(tmp, 'wiki');
  assert.equal(run(['import', zettel, '-o', wiki, '--keep-wikilinks']).status, 0);
  assert.deepEqual(json(path.join(wiki, 'first-note.json')).blocks[0].content[1], { type: 'wikilink', target: 'Second Title', children: [t('20231203120100')] });

  assert.equal(run(['import', path.join(plainFolder, 'a.md'), '-o', path.join(tmp, 'a.json'), '--keep-ids']).status, 2);
  // --from zettel reads any folder as one: its one ID-named note keeps its ID.
  const from = path.join(tmp, 'from');
  assert.equal(run(['import', plainFolder, '-o', from, '--from', 'zettel']).status, 0);
  assert.equal(json(path.join(from, 'c.json')).meta.id, '202312031200');
});

test('a note of 50,000 ID links, 50,000 §IDs and 50,000 open brackets is cut by the meter under 1 s', () => {
  const text = `${'[[202312031200]] '.repeat(50_000)}\n\n${'§202312031200 '.repeat(50_000)}\n\n${'[['.repeat(50_000)}\n\nafter`;
  const dir = folderOf('hostile', { '202312031200 Big.md': text });
  const got = underBudget(1000, () => importZettel(dir, path.join(tmp, 'hostile-out'), { limits: { budget: Math.round(text.length * 1.5) } }));
  assert.ok(got.docs[0].notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the note');
  assert.match(fs.readFileSync(path.join(tmp, 'hostile-out', 'big.json'), 'utf8'), /after/);
  // Parsed within the budget, the link rewriting draws on the same meter and stops where it runs out.
  const links = '[[202312031200]] '.repeat(5_000);
  const cut = importZettel(folderOf('links', { '202312031200 Self.md': links }), path.join(tmp, 'links-out'), { limits: { budget: links.length * 2 + 100 } });
  assert.ok(cut.docs[0].notices.some((n) => n.code === 'import_work_spent' && /links past/.test(n.fix)));
  assert.ok(json(path.join(tmp, 'links-out', 'self.json')).blocks[0].content.some((n) => n.type === 'wikilink'), 'links past the budget kept as written');
});
