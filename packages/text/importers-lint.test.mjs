// SPDX-License-Identifier: Apache-2.0
// No importer leaves a lint problem of its own making: each reads its samples and the inputs the
// writers make from the shared cases, and lint (packages/cli/lint-core.js) finds no empty
// paragraph, duplicate anchor or heading jump the source doc did not hold, and headings that start
// at h1 or h2 unless the source's did not. readHtml tidies whatever it reads, so its results are
// held to none at all.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { headings, lint } from '../cli/lint-core.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { goldenBlocks } from './golden-reads.mjs';
import { fromConfluence, fromLatex, readHtml, readMarkdown, readMdx, toConfluence, toEmailHtml, toLatex, toMarkdown } from './index.js';
import { EMPTY_PARAGRAPHS_DROPPED, HEADING_ANCHORS_NUMBERED, HEADING_LEVELS_MOVED } from './from-html.js';

const t = (value) => ({ type: 'text', value });
const RULES = ['empty-paragraph', 'duplicate-anchor', 'heading-jump'];
const problems = (blocks) => lint(blocks).filter((p) => RULES.includes(p.rule));
const firstLevel = (blocks) => headings(blocks)[0]?.level ?? 1;

// The shared cases with a doc of their own: the writers' pinned outputs and the heading cases.
const FIXTURES = ['writers', 'headings'].flatMap((dir) => {
  const at = new URL(`../../fixtures/${dir}/`, import.meta.url);
  return fs
    .readdirSync(at)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ name: `${dir}/${f}`, ...JSON.parse(fs.readFileSync(new URL(f, at), 'utf8')) }));
});

// The block types LaTeX and Confluence write in a form of their own (latex-import and confluence-import tests).
const TYPES = new Set(['heading', 'paragraph', 'list', 'table', 'code', 'equation', 'figure', 'blockquote', 'callout', 'divider', 'expandable', 'image']);
const DOCS = [...FIXTURES.map((f) => ({ name: f.name, blocks: f.blocks })), { name: 'goldens', blocks: goldenBlocks(TYPES).map((g) => g.block) }];

// Each importer that has a writer, as writer and reader: the reader's blocks for the writer's text.
const PAIRS = {
  markdown: [(doc) => toMarkdown(doc), (s) => readMarkdown(s).blocks],
  mdx: [(doc) => toMarkdown(doc), (s) => readMdx(s).blocks],
  latex: [(doc) => toLatex(doc), (s) => fromLatex(s).doc.blocks],
  confluence: [(doc) => toConfluence(doc), (s) => fromConfluence(s).doc.blocks],
  html: [(doc) => toEmailHtml(doc), (s) => readHtml(s, { wholePage: true }).blocks],
};

// What the import made that `source` did not hold: a problem of a rule the source has none of, or a first heading deeper than h2 and the source's.
function made(source, blocks) {
  const held = new Set(problems(source).map((p) => p.rule));
  const out = problems(blocks).filter((p) => !held.has(p.rule)).map((p) => `${p.rule} at ${p.path}: ${p.message}`);
  const first = firstLevel(blocks);
  if (first > Math.max(2, firstLevel(source))) out.push(`the first heading is h${first}`);
  return out;
}

// readHtml's results are held to no problem at all, whatever the page.
function htmlClean(html, name) {
  for (const options of [undefined, { wholePage: true }]) {
    const { blocks } = readHtml(html, options);
    assert.ok(validate({ blocks }).ok, name);
    assert.deepEqual(problems(blocks).map((p) => `${p.rule} at ${p.path}`), [], name);
    assert.ok(firstLevel(blocks) <= 2, `${name}: the first heading is h${firstLevel(blocks)}`);
  }
}

test('an HTML page with empty paragraphs, h1 then h3 and two "Usage" h2s imports with no empty paragraph, no jump and unique anchors, each fix in a notice', () => {
  const page = [
    '<h1>Guide</h1>',
    '<p></p><p>&nbsp;</p>',
    '<p><em><br></em></p>',
    '<h3>Install</h3>',
    '<p>Run the installer.</p>',
    '<h2>Usage</h2>',
    '<p>Start it.</p>',
    '<h2>Usage</h2>',
    '<p>Stop it.</p>',
  ].join('\n');
  const { blocks, notices } = readHtml(page, { wholePage: true });
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Guide')] },
    { type: 'heading', level: 2, content: [t('Install')] },
    { type: 'paragraph', content: [t('Run the installer.')] },
    { type: 'heading', level: 2, content: [t('Usage')] },
    { type: 'paragraph', content: [t('Start it.')] },
    { type: 'heading', level: 2, content: [t('Usage')], id: 'usage-2' },
    { type: 'paragraph', content: [t('Stop it.')] },
  ]);
  assert.deepEqual(notices.map(({ code, path, line, count }) => ({ code, path, line, count })), [
    { code: EMPTY_PARAGRAPHS_DROPPED, path: '/blocks', line: 2, count: 2 },
    { code: HEADING_LEVELS_MOVED, path: '/blocks/1', line: 4, count: 1 },
    { code: HEADING_ANCHORS_NUMBERED, path: '/blocks/5', line: 8, count: 1 },
  ]);
  assert.deepEqual(problems(blocks), []);
  assert.ok(validate({ blocks }).ok);
});

test('a numbered id never takes another heading\'s anchor, and a page that starts at h2, never jumps and repeats nothing reads as written', () => {
  const { blocks, notices } = readHtml('<h2>Usage</h2><h2>Usage</h2><h2>Usage 2</h2>', { wholePage: true });
  assert.deepEqual(blocks.map((b) => b.id), [undefined, 'usage-3', undefined]);
  assert.deepEqual(problems(blocks), []);
  assert.deepEqual(notices.map((n) => n.code), [HEADING_ANCHORS_NUMBERED]);
  const plain = readHtml('<h2>Plan</h2><p>one</p><h3>Step</h3><p>two</p><h2>Done</h2>', { wholePage: true });
  assert.deepEqual(plain.blocks.map((b) => b.level), [2, undefined, 3, undefined, 2]);
  assert.deepEqual(plain.notices, []);
});

test('60,000 headings with the same words are numbered in linear time: each base remembers its next free number, still skipping another heading\'s anchor', () => {
  // The budget is on 30,000 (counting from 2 each time took about 26 s there, 105 s at 60,000), so a slow CI
  // runner parsing the HTML itself has room; 60,000 is read whole to check the last anchor.
  underBudget(1000, () => readHtml('<h2>a</h2>'.repeat(30_000), { wholePage: true }));
  const { blocks } = underBudget(3000, () => readHtml('<h2>a</h2>'.repeat(60_000), { wholePage: true }));
  assert.equal(blocks.length, 60_000);
  assert.deepEqual([blocks[0].id, blocks[1].id, blocks[2].id, blocks.at(-1).id], [undefined, 'a-2', 'a-3', 'a-60000']);
  // A heading whose words are literally a-2, before or after the repeats, keeps a-2; the repeats skip it.
  for (const html of ['<h2>a-2</h2><h2>a</h2><h2>a</h2><h2>a</h2>', '<h2>a</h2><h2>a</h2><h2>a</h2><h2>a-2</h2>']) {
    const ids = readHtml(html, { wholePage: true }).blocks.map((b) => b.id);
    assert.deepEqual(ids.filter(Boolean).sort(), ['a-3', 'a-4'], html);
    assert.deepEqual(problems(readHtml(html, { wholePage: true }).blocks), [], html);
  }
  // A numbered id that a later repeat of another base would take is skipped there too.
  assert.deepEqual(readHtml('<h2>a</h2><h2>a</h2><h2>a-2</h2><h2>a-2</h2>', { wholePage: true }).blocks.map((b) => b.id), [undefined, 'a-3', undefined, 'a-2-2']);
});

test('a page whose first heading is h4 moves up to h2, its sections with it; a heading inside an expandable counts in its place', () => {
  const { blocks } = readHtml('<h4>Top</h4><p>a</p><h5>Under</h5><h4>Next</h4><details><summary>More</summary><h6>Deep</h6></details>', { wholePage: true });
  assert.deepEqual(headings(blocks).map((h) => h.level), [2, 3, 2, 3]);
  assert.deepEqual(problems(blocks), []);
});

test('readHtml gives lint-clean blocks for each pinned writer page and each shared doc the email writer writes', () => {
  for (const f of FIXTURES) if (typeof f.html === 'string') htmlClean(f.html, `${f.name} html`);
  for (const doc of DOCS) htmlClean(toEmailHtml({ blocks: doc.blocks }), `${doc.name} email html`);
});

test('every importer with a writer reads the shared docs it wrote, and the Markdown samples, with no lint problem the doc did not hold', () => {
  const failures = [];
  for (const doc of DOCS) {
    for (const [name, [write, read]] of Object.entries(PAIRS)) {
      for (const problem of made(doc.blocks, read(write({ blocks: doc.blocks })))) failures.push(`${name} of ${doc.name}: ${problem}`);
    }
  }
  for (const f of FIXTURES) {
    if (typeof f.markdown !== 'string') continue;
    for (const [name, read] of [['markdown', (s) => readMarkdown(s).blocks], ['mdx', (s) => readMdx(s).blocks]]) {
      for (const problem of made(f.blocks, read(f.markdown))) failures.push(`${name} of ${f.name}'s Markdown: ${problem}`);
    }
  }
  assert.deepEqual(failures, []);
});
