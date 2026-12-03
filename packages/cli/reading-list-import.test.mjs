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
const kinds = (doc) => doc.blocks.map((b) => (b.type === 'heading' ? `h${b.level} ${b.content[0].value}` : `list ${b.items.length}`));

const bookmarks = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><A HREF="https://example.org/top" ADD_DATE="1700000000">Top &amp; loose</A>
    <DT><H3 ADD_DATE="1700000000">Research</H3>
    <DL><p>
        <DT><A HREF="https://example.org/tides" ADD_DATE="1705311000" TAGS="sea,moon phases">Tides</A>
        <DT><A HREF="javascript:alert(1)" ADD_DATE="1705311000">Bookmarklet</A>
        <DT><H3>Papers</H3>
        <DL><p>
            <DT><A HREF="https://example.org/paper.pdf" ADD_DATE="1600000000">A paper</A>
        </DL><p>
    </DL><p>
    <DT><H3>Recipes</H3>
    <DL><p>
        <DT><A HREF="data:text/html,hi">Data</A>
        <DT><A HREF="https://example.org/bread">Bread</A>
    </DL><p>
</DL><p>
`;

const pocket = `<!DOCTYPE html>
<html><head><title>Pocket Export</title></head>
<body>
<h1>Unread</h1>
<ul>
<li><a href="https://example.com/a" time_added="1600000000" tags="reading,long_read">Article A</a></li>
</ul>
<h1>Read Archive</h1>
<ul>
<li><a href="https://example.com/b" time_added="1500000000" tags="">Article B</a></li>
</ul>
</body></html>
`;

const instapaper = `URL,Title,Selection,Folder,Timestamp,Tags
https://example.net/one,"One, with a comma",,Unread,1650000000,"[""ideas""]"
https://example.net/two,Two,"a ""quote""",Archive,1660000000,[]
javascript:void(0),Bad,,Unread,1660000000,[]
`;

test('a bookmarks file with two folders imports to a valid doc: headings per folder, titled links, ISO dates, #tags, the unsafe link dropped and counted', () => {
  const file = path.join(tmp, 'bookmarks.html');
  fs.writeFileSync(file, bookmarks);
  assert.equal(isReadingList(file), true);
  const out = path.join(tmp, 'bookmarks.json');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /reading_list_links_dropped at blocks \(2\)/);
  const doc = json(out);
  assert.equal(doc.title, 'Bookmarks');
  assert.deepEqual(kinds(doc), ['list 1', 'h2 Research', 'list 1', 'h3 Papers', 'list 1', 'h2 Recipes', 'list 1']);
  assert.deepEqual(doc.blocks[0].items[0], [{ type: 'text', value: 'Top & loose', marks: [{ type: 'link', href: 'https://example.org/top' }] }, { type: 'text', value: ' · 2023-11-14T22:13:20Z' }]);
  assert.deepEqual(doc.blocks[2].items[0].slice(1), [{ type: 'text', value: ' · 2024-01-15T09:30:00Z' }, { type: 'text', value: ' ' }, { type: 'tag', name: 'sea' }, { type: 'text', value: ' ' }, { type: 'tag', name: 'moon-phases' }]);
  assert.doesNotMatch(JSON.stringify(doc), /javascript:|data:/);
  assert.equal(run(['validate', out]).status, 0);
});

test('a Pocket export imports its Unread and Read Archive as sections, with tags', () => {
  assert.equal(kindOf(pocket), 'pocket');
  const { doc, notices } = readReadingList(pocket, 'pocket');
  assert.equal(doc.title, 'Pocket Export');
  assert.deepEqual(kinds(doc), ['h2 Unread', 'list 1', 'h2 Read Archive', 'list 1']);
  assert.deepEqual(doc.blocks[1].items[0], [
    { type: 'text', value: 'Article A', marks: [{ type: 'link', href: 'https://example.com/a' }] },
    { type: 'text', value: ' · 2020-09-13T12:26:40Z' },
    { type: 'text', value: ' ' },
    { type: 'tag', name: 'reading' },
    { type: 'text', value: ' ' },
    { type: 'tag', name: 'long_read' },
  ]);
  assert.deepEqual(notices, []);
});

test('an Instapaper CSV imports each folder as a section; --split writes one doc per folder', () => {
  const file = path.join(tmp, 'instapaper.csv');
  fs.writeFileSync(file, instapaper);
  assert.equal(isReadingList(file), true);
  const { doc, notices } = readReadingList(instapaper, 'instapaper-csv');
  assert.deepEqual(kinds(doc), ['h2 Unread', 'list 1', 'h2 Archive', 'list 1']);
  assert.equal(doc.blocks[1].items[0][0].value, 'One, with a comma');
  assert.deepEqual(doc.blocks[1].items[0].slice(1), [{ type: 'text', value: ' · 2022-04-15T05:20:00Z' }, { type: 'text', value: ' ' }, { type: 'tag', name: 'ideas' }]);
  assert.deepEqual(notices.map((n) => [n.code, n.count]), [['reading_list_links_dropped', 1]]);
  const out = path.join(tmp, 'split');
  const r = run(['import', file, '--split', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['archive.json', 'unread.json']);
  assert.equal(json(path.join(out, 'archive.json')).title, 'Archive');
  for (const name of fs.readdirSync(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('nothing is fetched: a stubbed fetch is never called', () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = (...args) => {
    calls.push(args);
    throw new Error('fetched');
  };
  try {
    for (const [s, kind] of [[bookmarks, 'bookmarks'], [pocket, 'pocket'], [instapaper, 'instapaper-csv']]) assert.ok(readReadingList(s, kind).doc.blocks.length);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls, []);
});

test('hostile exports finish under 1 s: 100,000 links, and folders nested 100,000 deep cut by the work meter', () => {
  const many = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>${'<DT><A HREF="https://e.x/a" ADD_DATE="1">a</A>\n'.repeat(100_000)}</DL>`;
  const wide = underBudget(1000, () => readReadingList(many, 'bookmarks'));
  assert.ok(wide.doc.blocks[0].items.length > 10_000);
  const deep = `<!DOCTYPE NETSCAPE-Bookmark-file-1>${'<DT><H3>f</H3><DL><p><DT><A HREF="https://e.x/">x</A>\n'.repeat(100_000)}`;
  const cut = underBudget(1000, () => readReadingList(deep, 'bookmarks'));
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the nesting');
  assert.ok(cut.doc.blocks.every((b) => b.type !== 'heading' || b.level <= 6));
  const csv = `URL,Title,Selection,Folder,Timestamp\n${'"'.repeat(3)}x,${'"'.repeat(200_000)}\n`;
  underBudget(1000, () => readReadingList(csv, 'instapaper-csv'));
});
