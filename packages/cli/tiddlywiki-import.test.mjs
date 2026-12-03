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
import { TIDDLYWIKI_MACRO_KEPT_AS_TEXT, isTiddlyWiki, isoOf, readTiddlyWiki, tagsOf } from './tiddlywiki-import.js';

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
