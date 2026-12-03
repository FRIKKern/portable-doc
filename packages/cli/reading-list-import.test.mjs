// SPDX-License-Identifier: Apache-2.0
// import bookmarks.html / ril_export.html / instapaper.csv -o list.json: saved links as one reading-list doc,
// folders as headings, links with titles, ISO dates and #tag nodes; unsafe links dropped, nothing fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { run } from './commands/import.js';
import { UNSAFE_LINK_DROPPED, isReadingList, readReadingList } from './reading-list-import.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-reading-list-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => (fs.writeFileSync(path.join(tmp, name), text), path.join(tmp, name));
const json = (file) => JSON.parse(fs.readFileSync(path.join(tmp, file), 'utf8'));
const headings = (doc) => doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.content[0].value]);
const items = (doc) => doc.blocks.filter((b) => b.type === 'list').flatMap((b) => b.items);
const shape = (item) => item.map((n) => (n.type === 'tag' ? `#${n.name}` : n.type === 'link' ? `[${n.children[0].value}](${n.href})` : n.value)).join('');
const read = (name, text) => {
  assert.equal(isReadingList(put(name, text)), true);
  const { docs, notices } = readReadingList(text, { name });
  assert.equal(docs.length, 1);
  assert.ok(validate(docs[0].doc).ok, JSON.stringify(validate(docs[0].doc)));
  return { doc: docs[0].doc, dropped: notices.filter((n) => n.code === UNSAFE_LINK_DROPPED).map((n) => n.count) };
};

const BOOKMARKS = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
  <DT><H3 ADD_DATE="1700000000">Research</H3>
  <DL><p>
    <DT><A HREF="https://example.com/paper" ADD_DATE="1700000000" TAGS="ml,read later">A &amp; B paper</A>
    <DT><A HREF="javascript:alert(1)">Bookmarklet</A>
    <DT><H3>Deep</H3>
    <DL><p><DT><A HREF="https://example.org/" ICON="data:image/png;base64,AAAA">Example</A></DL><p>
  </DL><p>
  <DT><H3>Recipes</H3>
  <DL><p><DT><A HREF="data:text/html,hi">Data</A><DT><A HREF="https://food.example/soup" ADD_DATE="1600000000">Soup</A></DL><p>
</DL><p>
`;
const POCKET = `<!DOCTYPE html><html><head><title>Pocket Export</title></head><body>
<h1>Unread</h1><ul><li><a href="https://news.example/a" time_added="1600000000" tags="news,tech">Article A</a></li></ul>
<h1>Read Archive</h1><ul><li><a href="https://blog.example/b" time_added="1500000000" tags="">https://blog.example/b</a></li></ul>
</body></html>`;
const INSTAPAPER = `URL,Title,Selection,Folder,Timestamp,Tags
https://long.example/read,"Long read, ""part"" 1",,Unread,1650000000,"[""essays"",""weekend""]"
https://work.example/x,Work thing,,Work,1650000100,[]
javascript:void(0),Bad,,Unread,1650000200,[]
`;

test('a bookmarks file: a heading per folder, nested deeper; links with titles, ISO dates and #tags; unsafe ones dropped', () => {
  const { doc, dropped } = read('bookmarks.html', BOOKMARKS);
  assert.equal(doc.title, 'Bookmarks');
  assert.deepEqual(headings(doc), [[1, 'Research'], [2, 'Deep'], [1, 'Recipes']]);
  assert.deepEqual(items(doc).map(shape), [
    '[A & B paper](https://example.com/paper) \u00b7 2023-11-14T22:13:20Z #ml #read-later',
    '[Example](https://example.org/)',
    '[Soup](https://food.example/soup) \u00b7 2020-09-13T12:26:40Z',
  ]);
  assert.deepEqual(dropped, [2]);
});

test('a Pocket export: Unread and Read Archive as sections; an Instapaper CSV: a heading per Folder', () => {
  const pocket = read('ril_export.html', POCKET);
  assert.equal(pocket.doc.title, 'Pocket Export');
  assert.deepEqual(headings(pocket.doc), [[1, 'Unread'], [1, 'Read Archive']]);
  assert.deepEqual(items(pocket.doc).map(shape), ['[Article A](https://news.example/a) \u00b7 2020-09-13T12:26:40Z #news #tech', '[https://blog.example/b](https://blog.example/b) \u00b7 2017-07-14T02:40:00Z']);
  const csv = read('instapaper-export.csv', INSTAPAPER);
  assert.equal(csv.doc.title, 'instapaper-export');
  assert.deepEqual(headings(csv.doc), [[1, 'Unread'], [1, 'Work']]);
  assert.deepEqual(items(csv.doc).map(shape), ['[Long read, "part" 1](https://long.example/read) \u00b7 2022-04-15T05:20:00Z #essays #weekend', '[Work thing](https://work.example/x) \u00b7 2022-04-15T05:21:40Z']);
  assert.deepEqual(csv.dropped, [1]);
  assert.equal(isReadingList(put('plain.html', '<html><h1>Hello</h1></html>')), false);
  assert.equal(isReadingList(put('table.csv', 'a,b\n1,2\n')), false);
});

test('import writes the doc, --split a doc per top folder, and never fetches an address', async () => {
  const fetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => Promise.reject(new Error(`fetch ${++fetched}`));
  let err = '';
  const io = { stdout: () => {}, stderr: (t) => (err += t) };
  try {
    const file = put('bookmarks-run.html', BOOKMARKS);
    assert.equal(await run([file, '-o', path.join(tmp, 'list.json')], io), 0);
    assert.deepEqual(headings(json('list.json')), [[1, 'Research'], [2, 'Deep'], [1, 'Recipes']]);
    assert.match(err, /reading_list_unsafe_link_dropped/);
    assert.equal(await run([file, '-o', path.join(tmp, 'split'), '--split'], io), 0);
    assert.deepEqual(fs.readdirSync(path.join(tmp, 'split')).sort(), ['recipes.json', 'research.json']);
    assert.deepEqual(headings(json('split/research.json')), [[1, 'Deep']]);
    assert.equal(await run([put('pocket-run.html', POCKET), '-o', path.join(tmp, 'pocket.json')], io), 0);
    assert.equal(await run([put('insta-run.csv', INSTAPAPER), '-o', path.join(tmp, 'insta.json')], io), 0);
    assert.ok(validate(json('insta.json')).ok);
  } finally {
    globalThis.fetch = fetch;
  }
  assert.equal(fetched, 0);
});

test('a hostile export (deep nesting, 100,000 links, an unclosed quote) is cut by the work meter under 1 s', () => {
  const deep = '<DT><H3>F</H3><DL><p>\n'.repeat(20_000);
  const links = '<DT><A HREF="https://e.example/" ADD_DATE="1700000000" TAGS="a">L</A>\n'.repeat(100_000);
  const hostile = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>\n${deep}${links}<A HREF="${'x'.repeat(100_000)}`;
  // A smaller budget than the default, as the other importers' tests use, so the cut comes well inside 1 s.
  const cut = underBudget(1000, () => readReadingList(hostile, { kind: 'bookmarks', limits: { budget: 400_000 } }));
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the export');
  assert.ok(headings(cut.docs[0].doc).every(([level]) => level <= 6));
  // Links first: the meter cuts inside them, keeping the ones read before.
  const many = underBudget(1000, () => readReadingList(`<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>\n${links}${deep}`, { kind: 'bookmarks', limits: { budget: 400_000 } }));
  assert.ok(items(many.docs[0].doc).length > 1000 && items(many.docs[0].doc).length < 100_000);
});
