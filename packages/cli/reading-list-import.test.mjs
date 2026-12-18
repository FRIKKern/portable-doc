import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isReadingList, kindOf, readReadingList } from './reading-list-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-reading-list-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (name, text) => (fs.writeFileSync(path.join(tmp, name), text), path.join(tmp, name));
const headings = (doc) => doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.content[0].value]);
const links = (doc) => doc.blocks.filter((b) => b.type === 'list').flatMap((b) => b.items.map((i) => i.content));

// Synthetic: a browser's bookmarks file, two folders (one nested) and a bookmarklet.
const BOOKMARKS = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000">Research</H3>
    <DL><p>
        <DT><A HREF="https://tides.example/moon?a=1&amp;b=2" ADD_DATE="1700000000" TAGS="sea,moon phases">Tides &amp; moons</A>
        <DT><A HREF="javascript:alert(1)" ADD_DATE="1700000001">Bookmarklet</A>
        <DT><H3>Buoys</H3>
        <DL><p>
            <DT><A HREF="https://buoys.example/" ADD_DATE="1710000000">Red buoys</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://loose.example/">Loose link</A>
</DL><p>
`;

// Synthetic: Pocket's ril_export.html with its two sections and tags.
const POCKET = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Pocket Export</title></head><body>
<h1>Unread</h1>
<ul>
<li><a href="https://knots.example/bowline" time_added="1600000000" tags="knots,sailing">Bowline</a></li>
</ul>
<h1>Read Archive</h1>
<ul>
<li><a href="data:text/html,hi" time_added="1600000001" tags="">Data page</a></li>
<li><a href="https://wind.example/" time_added="1600000002" tags="2024,weather">Wind</a></li>
</ul>
</body></html>
`;

// Synthetic: Instapaper's CSV export.
const INSTAPAPER = 'URL,Title,Selection,Folder,Timestamp,Tags\r\n'
  + 'https://read.example/a,"Charts, old and ""new""",,Unread,1650000000,"[""maps""]"\r\n'
  + 'https://read.example/b,Harbours,,Archive,1650000100,\r\n';

test('a bookmarks file imports to one doc: a heading per folder, links with titles, ISO dates and #tags; the bookmarklet is dropped and counted', () => {
  const file = save('bookmarks.html', BOOKMARKS);
  assert.ok(isReadingList(file));
  const out = path.join(tmp, 'bookmarks.json');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /reading_list_unsafe_dropped at \/blocks: 1 link/);
  const doc = json(out);
  assert.equal(doc.title, 'Bookmarks');
  assert.deepEqual(headings(doc), [[2, 'Research'], [3, 'Buoys']]);
  const [loose, tides, buoys] = links(doc);
  assert.deepEqual(loose, [{ type: 'link', href: 'https://loose.example/', children: [{ type: 'text', value: 'Loose link' }] }]);
  assert.deepEqual(tides, [
    { type: 'link', href: 'https://tides.example/moon?a=1&b=2', children: [{ type: 'text', value: 'Tides & moons' }] },
    { type: 'text', value: ' (2023-11-14T22:13:20Z) ' }, { type: 'tag', name: 'sea' }, { type: 'text', value: ' ' }, { type: 'tag', name: 'moon-phases' },
  ]);
  assert.equal(buoys[1].value, ' (2024-03-09T16:00:00Z)');
  assert.ok(!JSON.stringify(doc).includes('javascript:'));
  assert.equal(run(['validate', out]).status, 0);

  const split = path.join(tmp, 'split');
  const s = run(['import', file, '--split', '-o', split]);
  assert.equal(s.status, 0, s.stderr);
  assert.deepEqual(fs.readdirSync(split).sort(), ['bookmarks.json', 'research-buoys.json', 'research.json']);
  assert.equal(json(path.join(split, 'research-buoys.json')).title, 'Research / Buoys');
});

test('a Pocket export and an Instapaper CSV each import with their sections, dates and tags', () => {
  const pocket = save('ril_export.html', POCKET);
  const r = run(['import', pocket, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { doc, notices } = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Pocket Export');
  assert.deepEqual(headings(doc), [[2, 'Unread'], [2, 'Read Archive']]);
  const [bowline, wind] = links(doc);
  assert.deepEqual(bowline.slice(1), [{ type: 'text', value: ' (2020-09-13T12:26:40Z) ' }, { type: 'tag', name: 'knots' }, { type: 'text', value: ' ' }, { type: 'tag', name: 'sailing' }]);
  assert.deepEqual(wind.slice(1), [{ type: 'text', value: ' (2020-09-13T12:26:42Z) #2024 ' }, { type: 'tag', name: 'weather' }]);
  assert.deepEqual(notices.map((n) => [n.code, n.count]), [['reading_list_unsafe_dropped', 1]]);

  const csv = save('instapaper.csv', INSTAPAPER);
  assert.equal(kindOf(INSTAPAPER, csv), 'csv');
  const out = path.join(tmp, 'instapaper.json');
  assert.equal(run(['import', csv, '-o', out]).status, 0);
  const paper = json(out);
  assert.equal(paper.title, 'Instapaper');
  assert.deepEqual(headings(paper), [[2, 'Unread'], [2, 'Archive']]);
  assert.deepEqual(links(paper)[0], [
    { type: 'link', href: 'https://read.example/a', children: [{ type: 'text', value: 'Charts, old and "new"' }] },
    { type: 'text', value: ' (2022-04-15T05:20:00Z) ' }, { type: 'tag', name: 'maps' },
  ]);
  assert.equal(run(['validate', out]).status, 0);
  const pocketCsv = readReadingList('title,url,time_added,tags,status\nKnots,https://k.example/,1600000000,knots|sea,archive\n', { kind: 'csv' }).docs[0].doc;
  assert.equal(pocketCsv.title, 'Pocket');
  assert.deepEqual(headings(pocketCsv), [[2, 'Read Archive']]);
  assert.deepEqual(links(pocketCsv)[0].filter((n) => n.type === 'tag').map((n) => n.name), ['knots', 'sea']);
  assert.equal(isReadingList(save('plain.csv', 'a,b\n1,2\n')), false, 'another CSV stays a table');
});

test('nothing is fetched: saved links are only text', (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('fetched'));
  for (const [text, name] of [[BOOKMARKS, 'a.html'], [POCKET, 'b.html'], [INSTAPAPER, 'c.csv']]) assert.ok(readReadingList(text, { kind: kindOf(text, name) }).docs[0].doc.blocks.length);
  assert.equal(fetch.mock.callCount(), 0);
});

test('hostile exports finish under 1 s: 100,000 links, 100,000 nested folders, an endless quote', () => {
  const many = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>${'<DT><A HREF="https://a.example/" ADD_DATE="1">a</A>'.repeat(100_000)}</DL>`;
  assert.equal(underBudget(1000, () => readReadingList(many, { kind: 'bookmarks' })).docs[0].doc.blocks[0].items.length, 100_000);

  const deep = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>${'<DT><H3>f</H3><DL>'.repeat(100_000)}<DT><A HREF="https://deep.example/">d</A>${'</DL>'.repeat(100_000)}`;
  const nested = underBudget(1000, () => readReadingList(deep, { kind: 'bookmarks' }));
  assert.ok(nested.docs[0].doc.blocks.every((b) => b.type !== 'heading' || b.level <= 6));

  const huge = underBudget(1000, () => readReadingList(`URL,Title,Selection,Folder,Timestamp\n"${'""'.repeat(3_000_000)}`, { kind: 'csv' }));
  assert.ok(huge.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the field');
  assert.deepEqual(underBudget(1000, () => readReadingList(`<!DOCTYPE NETSCAPE-Bookmark-file-1>${'<a x="'.repeat(500_000)}`, { kind: 'bookmarks' })).docs[0].doc.blocks, []);
});

const LINK_X = { type: 'link', href: 'https://x.example/', children: [{ type: 'text', value: 'x' }] };
const blocksOf = (text, kind) => readReadingList(text, { kind }).docs[0].doc.blocks;

test('a tag name left open, tags ending in /, and a wide CSV header read as before', () => {
  assert.deepEqual(blocksOf(`<${'a'.repeat(5)}<A HREF="https://x.example/">x</A>`, 'bookmarks'), [{ type: 'list', ordered: false, items: [{ content: [LINK_X] }] }]);
  assert.deepEqual(blocksOf('<A HREF="https://x.example/" TAGS="sea///,a/b//,///,//c">x</A>', 'bookmarks'), [
    { type: 'list', ordered: false, items: [{ content: [LINK_X, { type: 'text', value: ' ' }, { type: 'tag', name: 'sea' }, { type: 'text', value: ' ' }, { type: 'tag', name: 'a/b' }, { type: 'text', value: ' #//c' }] }] },
  ]);
  // A name twice in the header: its first column is read, as head.indexOf did.
  const doc = readReadingList('URL,Title,Folder,folder,url,x\nhttps://a.example/,A,F1,F2,https://b.example/,y\n', { kind: 'csv' }).docs[0].doc;
  assert.equal(doc.title, 'Pocket');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'F1' }] },
    { type: 'list', ordered: false, items: [{ content: [{ type: 'link', href: 'https://a.example/', children: [{ type: 'text', value: 'A' }] }] }] },
  ]);
});

test('a long tag name left open is read in linear time', () => {
  assert.deepEqual(underBudget(250, () => blocksOf(`<${'a'.repeat(100_000)}<A HREF="https://x.example/">x</A>`, 'bookmarks')), [{ type: 'list', ordered: false, items: [{ content: [LINK_X] }] }]);
  assert.deepEqual(underBudget(250, () => blocksOf(`</${'a'.repeat(100_000)}<A HREF="https://x.example/">x</A>`, 'bookmarks')), [{ type: 'list', ordered: false, items: [{ content: [LINK_X] }] }]);
});

test('a tag holding a long run of / is read in linear time', () => {
  assert.deepEqual(underBudget(250, () => blocksOf(`<A HREF="https://x.example/" TAGS="${'/'.repeat(100_000)}a///">x</A>`, 'bookmarks')), [
    { type: 'list', ordered: false, items: [{ content: [LINK_X, { type: 'text', value: ` #${'/'.repeat(100_000)}a` }] }] },
  ]);
});

test('a CSV header of many columns is read once, not once per row', () => {
  const wide = `URL,Title,Selection,Folder,Timestamp${',x'.repeat(50_000)}\n${'https://a.example/\n'.repeat(50_000)}`;
  const got = underBudget(250, () => readReadingList(wide, { kind: 'csv' })).docs[0].doc;
  assert.equal(got.title, 'Instapaper');
  assert.equal(got.blocks.length, 1);
  assert.equal(got.blocks[0].items.length, 50_000);
  assert.deepEqual(got.blocks[0].items.at(-1), { content: [{ type: 'link', href: 'https://a.example/', children: [{ type: 'text', value: 'https://a.example/' }] }] });
});
