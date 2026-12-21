// SPDX-License-Identifier: Apache-2.0
// import wiki.html -o folder / import tiddlers.json -o folder: a TiddlyWiki, one doc per tiddler with its
// tags, dates, markup and [[links]]; $:/ tiddlers skipped, <<macros>> noticed, a huge wiki cut under 1 s.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { TIDDLYWIKI_MACRO_KEPT_AS_TEXT, isTiddlyWiki, isoOf, markupToMarkdown, readTiddlyWiki, tagsOf } from './tiddlywiki-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tiddlywiki-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const t = (value) => ({ type: 'text', value });
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const words = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(words).join('') : v && typeof v === 'object' ? words(v.value ?? v.content ?? v.children ?? '') : '');

const TIDDLERS = [
  {
    title: 'Garden plan',
    created: '20240102030405678',
    modified: '20240203040506000',
    tags: 'garden [[raised beds]]',
    text: "!! Beds\nRaised beds need ''compost'' and [[Soil]].\n\n* Dig the rows\n** Deep enough\n\n|!Plant|!Month|\n|Kale|May|\n\n[img[Raised beds|beds.png]]",
  },
  { title: 'Soil', created: '20240105000000000', tags: 'garden', text: '!! Mix\nSee [[the plan|Garden plan]].\n\n<<toc>>' },
  { title: 'Week notes', type: 'text/vnd.tiddlywiki', text: '# Water\n# Weed' },
  { title: '$:/StoryList', text: '' },
  { title: '$:/config/Theme', text: 'dark' },
];
// A saved wiki keeps its tiddlers in a JSON store, < written as \u003C so the page's own markup stays shut.
const wiki = (tiddlers) =>
  `<!doctype html>\n<html><head><meta name="application-name" content="TiddlyWiki" /><title>My wiki</title></head><body>\n<script class="tiddlywiki-tiddler-store" type="application/json">${JSON.stringify(tiddlers).replace(/</g, '\\u003C')}</script>\n</body></html>`;

function checkGarden({ docs, notices }) {
  assert.deepEqual(
    docs.map((d) => d.name),
    ['garden-plan', 'soil', 'week-notes'],
  );
  assert.deepEqual(notices, [{ code: 'tiddlywiki_system_left_out', path: 'wiki', count: 2, fix: '$:/ tiddlers are settings and code of the wiki itself' }]);
  const [garden, soil, week] = docs.map((d) => d.doc);
  for (const doc of [garden, soil, week]) assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(garden.title, 'Garden plan');
  assert.deepEqual(garden.meta, { date: '2024-01-02T03:04:05.678Z', updated: '2024-02-03T04:05:06Z', tags: ['garden', 'raised beds'] });
  assert.deepEqual(garden.blocks, [
    { type: 'heading', level: 2, content: [t('Beds')] },
    { type: 'paragraph', content: [t('Raised beds need '), { type: 'strong', children: [t('compost')] }, t(' and '), { type: 'wikilink', target: 'Soil', children: [t('Soil')] }, t('.')] },
    { type: 'list', ordered: false, items: [{ content: [t('Dig the rows')], children: [{ type: 'list', ordered: false, items: [[t('Deep enough')]] }] }] },
    { type: 'table', head: [[t('Plant')], [t('Month')]], rows: [[[t('Kale')], [t('May')]]] },
    { type: 'image', src: './beds.png', alt: 'Raised beds' },
  ]);
  assert.deepEqual(soil.meta, { date: '2024-01-05T00:00:00Z', tags: ['garden'] });
  assert.deepEqual(soil.blocks[1], { type: 'paragraph', content: [t('See '), { type: 'wikilink', target: 'Garden plan', children: [t('the plan')] }, t('.')] });
  assert.equal(words(soil.blocks[2]), '<<toc>>', 'the macro is kept as written');
  assert.deepEqual(
    docs[1].notices.map((n) => [n.code, n.name, n.count]),
    [[TIDDLYWIKI_MACRO_KEPT_AS_TEXT, 'toc', 1]],
  );
  assert.deepEqual(week.blocks, [{ type: 'list', ordered: true, items: [[t('Water')], [t('Weed')]] }]);
}

test('a saved wiki and the same tiddlers.json read as three docs with tags, ISO dates, blocks and wikilinks; $:/ tiddlers counted', () => {
  checkGarden(readTiddlyWiki(wiki(TIDDLERS)));
  checkGarden(readTiddlyWiki(JSON.stringify(TIDDLERS)));
  // An older wiki keeps them as storeArea divs, the text in <pre>, entities decoded.
  const old = `<html><body><div id="storeArea"><div title="Old one" tags="[[a b]] c" modified="20200101120000000"><pre>! Hi &amp; &lt;3</pre></div></div></body></html>`;
  const got = readTiddlyWiki(old);
  assert.equal(got.docs[0].doc.title, 'Old one');
  assert.deepEqual(got.docs[0].doc.meta, { updated: '2020-01-01T12:00:00Z', tags: ['a b', 'c'] });
  assert.equal(words(got.docs[0].doc.blocks[0]), 'Hi & <3');
});

test('tags, stamps and the sniff: a wiki or tiddlers.json is one, a page, a doc or a Roam export is not', () => {
  assert.deepEqual(tagsOf('one [[multi word]] two'), ['one', 'multi word', 'two']);
  assert.equal(isoOf('20240102030405678'), '2024-01-02T03:04:05.678Z');
  assert.equal(isoOf('yesterday'), undefined);
  const write = (name, text) => (fs.writeFileSync(path.join(tmp, name), text), path.join(tmp, name));
  assert.equal(isTiddlyWiki(write('wiki.html', wiki(TIDDLERS))), true);
  assert.equal(isTiddlyWiki(write('tiddlers.json', JSON.stringify(TIDDLERS))), true);
  assert.equal(isTiddlyWiki(write('page.html', '<html><body><p>Hi</p></body></html>')), false);
  assert.equal(isTiddlyWiki(write('doc.json', JSON.stringify({ title: 'A doc', blocks: [] }))), false);
  assert.equal(isTiddlyWiki(write('roam.json', JSON.stringify([{ title: 'Page', 'create-time': 1, children: [] }]))), false);
});

test('import wiki.html -o folder writes one doc per tiddler and notices the macro; without -o it is a usage error', () => {
  const file = path.join(tmp, 'garden.html');
  fs.writeFileSync(file, wiki(TIDDLERS));
  const out = path.join(tmp, 'out');
  const done = run(['import', file, '-o', out]);
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['garden-plan.json', 'soil.json', 'week-notes.json']);
  assert.equal(json(path.join(out, 'soil.json')).blocks[1].content[1].target, 'Garden plan');
  assert.match(done.stderr, /tiddlywiki_macro_kept_as_text/);
  assert.match(done.stderr, /tiddlywiki_system_left_out/);

  const usage = run(['import', file]);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /needs -o naming a folder/);
});

test('100,000 tiddlers are cut by the work meter under 1 s', () => {
  const many = JSON.stringify(Array.from({ length: 100_000 }, (_, i) => ({ title: `Note ${i}`, text: `! Note ${i}\n* one [[Note 0]]` })));
  // A smaller budget than the default, as the other importers' tests use, so the cut comes well inside 1 s.
  const cut = underBudget(1000, () => readTiddlyWiki(many, { budget: 400_000 }));
  const notice = cut.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(notice, 'the meter cut the wiki');
  assert.ok(cut.docs.length > 0 && cut.docs.length < 100_000);
  assert.equal(notice.tiddlers, 100_000 - cut.docs.length);
  // One tiddler of a long hostile line: runs of [[, [img[ and << with nothing closing them read in one pass.
  const line = '[[a<<b[img[c|'.repeat(5_000);
  const one = underBudget(1000, () => readTiddlyWiki(JSON.stringify([{ title: 'Hostile', text: line }])));
  assert.equal(one.docs.length, 1);
});

const unmetered = { spend: () => true };
const area = (inner) => `<html><div id="storeArea">${inner}</div></html>`;

test('the store area, a tiddler div, its <pre>, tags and ! or * lines read as before, at their edges', () => {
  // The store area: any case, any space after <div, the id among other attributes; an id behind a > is no match.
  assert.deepEqual(
    readTiddlyWiki('<DIV\tclass="x" ID="STOREAREA"><div title="One">body</div></div>').docs.map((d) => d.doc.title),
    ['One'],
  );
  assert.deepEqual(readTiddlyWiki('<div class="a">id="storeArea"<div title="One">x</div>'), { error: { kind: 'read', message: 'not a TiddlyWiki: no tiddler store in the page' } });
  // An open with no > of its own runs on to the next one's: the store area starts at the first <div.
  assert.deepEqual(readTiddlyWiki('<div <div id="storeArea"><div title="One">x</div></div>'), { docs: [], notices: [] });
  // A tiddler div: key="value" pairs in order (a key of - and _ too; ="x" with no key and an unclosed one dropped),
  // the text from the first <pre> to the last </pre>, or the whole body without both.
  const page = (div) => readTiddlyWiki(area(div)).docs.map(({ doc }) => [doc.title, doc.meta, doc.blocks.map((b) => words(b.content)).join('/')]);
  assert.deepEqual(page('<div ="x" t-a_g title="A b" tags="x [[y z]]" created="20240102030405678" odd="><pre>one</pre><pre>two</pre></div>'), [
    ['A b', { date: '2024-01-02T03:04:05.678Z', tags: ['x', 'y z'] }, 'one two'],
  ]);
  assert.deepEqual(page('<div title="B"><pre>only an open</div>'), [['B', undefined, 'only an open']]);
  assert.deepEqual(page('<div title="C">a </pre> b <pre>c</div>'), [['C', undefined, 'a  b c']]);
  assert.deepEqual(page('<div __proto__="p" constructor="c" title="D">x</div>'), [['D', undefined, 'x']]);
  // Tags: [[ to the first ]] when a ] closes it as ]], else a plain word.
  assert.deepEqual(tagsOf('[[a b]] [[c] d]] [[]] [[ e'), ['a b', '[[c]', 'd]]', '[[]]', '[[', 'e']);
  assert.deepEqual(tagsOf('a [[b c]] [[d]]]'), ['a', 'b c', 'd', ']']);
  assert.deepEqual(tagsOf(''), []);
  // ! and * lines: up to six ! a heading, any run of * and # a list item, the spaces after them dropped;
  // a line separator in the rest keeps the line as text.
  assert.equal(markupToMarkdown('!!!!!!!  Seven', unmetered), '\n###### !  Seven\n');
  assert.equal(markupToMarkdown('*#*  deep', unmetered), '     - deep');
  assert.equal(markupToMarkdown('! Title', unmetered), '\n# Title\n');
  assert.equal(markupToMarkdown('! Title more', unmetered), '! Title more');
  assert.equal(markupToMarkdown('** item more', unmetered), '** item more');
});

test('hostile pages, tags and lines read in linear time', () => {
  // Many <div with no >: the store area is looked for once, not from each <div to the page's end.
  const opens = underBudget(250, () => readTiddlyWiki('<div '.repeat(100_000)));
  assert.deepEqual(opens, { error: { kind: 'read', message: 'not a TiddlyWiki: no tiddler store in the page' } });
  // A tiddler's open tag of one long word: its key="value" pairs read in one pass.
  const word = underBudget(250, () => readTiddlyWiki(area(`<div title="Long" ${'a'.repeat(120_000)}>x</div>`)));
  assert.deepEqual(word.docs.map((d) => d.doc.title), ['Long']);
  // Many <pre> and no </pre>: the body is the text.
  const pres = underBudget(250, () => readTiddlyWiki(area(`<div title="Pre">${'<pre>'.repeat(120_000)}</div>`)));
  assert.deepEqual(pres.docs.map((d) => d.doc.title), ['Pre']);
  // Many [[ and no ]: each is a word.
  const tags = underBudget(250, () => tagsOf('[[ '.repeat(150_000)));
  assert.equal(tags.length, 150_000);
  // ! or * then a long run of spaces or marks, and a line separator: kept as text, read once.
  const lines = ['! ' + ' '.repeat(150_000) + 'a ', '*'.repeat(150_000) + 'a ', '* ' + ' '.repeat(150_000) + 'a '];
  for (const line of lines) assert.equal(underBudget(250, () => markupToMarkdown(line, unmetered)), line);
});
