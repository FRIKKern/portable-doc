import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { goldenBlocks, writerCaseBlocks } from './golden-reads.mjs';
import { fromWikitext, toWikitext } from './index.js';
import { inlineText } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { listChildren, tableParts } from './confluence.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

// Every golden and every shared writer case, written with toWikitext and read back with fromWikitext.

const ALL = { has: () => true };
const CASES = [...goldenBlocks(ALL), ...writerCaseBlocks(ALL)];
const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });

/** The blocks a page reads back as, its lone = heading (the title fromWikitext takes) put back first. */
function readBack(blocks) {
  const { doc } = fromWikitext(toWikitext(blocks));
  return doc.title ? [{ type: 'heading', level: 1, content: [t(doc.title)] }, ...doc.blocks] : doc.blocks;
}

const HEADS = { heading: undefined, h1: 1, h2: 2, h3: 3 };
const words = (v) => (typeof v === 'string' ? v : inlineText(v)).replace(/\s+/g, ' ').trim();
const code = (source, lang) => ({ type: 'code', source: str(source).replace(/\n+$/, ''), lang: str(lang).toLowerCase() });

/** What a block must keep: a heading its level and words, a list its kind and nesting, a table its size, code its source and lang. */
function shape(b) {
  if (Object.hasOwn(HEADS, b.type)) {
    const n = HEADS[b.type] ?? Number(b.level);
    return { type: 'heading', level: Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2, words: words(body(b)) };
  }
  if (LIST_TYPES.includes(b.type)) return { type: 'list', ordered: b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list', items: asList(b.items).map((it) => listChildren(it).map(shape)) };
  if (b.type === 'table') {
    const { head, cells, n } = tableParts(b);
    return { type: 'table', head: head.length > 0, rows: cells.length, cols: n };
  }
  if (b.type === 'code') return code(codeSource(b), fieldOf(b, 'lang'));
  return { type: b.type };
}

/** The types wikitext says: each comes back as one block of the same shape. A list here holds only lists. */
const onlyLists = (b) => asList(b.items).every((it) => listChildren(it).every((k) => LIST_TYPES.includes(k.type) && onlyLists(k)));
const said = (b) => Object.hasOwn(HEADS, b.type) || ['paragraph', 'code', 'divider', 'blockquote'].includes(b.type) || (LIST_TYPES.includes(b.type) && onlyLists(b)) || (b.type === 'table' && tableParts(b) !== null);

// What wikitext cannot say, each with what it comes back as and why. Any other type has no
// wikitext form: toWikitext writes its words, which come back as paragraphs.
const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i;
const LOSSES = [
  { name: 'ingress', when: (b) => b.type === 'ingress', as: ['paragraph'], why: 'wikitext has no lead paragraph' },
  { name: 'eyebrow', when: (b) => b.type === 'eyebrow', as: ['paragraph'], why: 'wikitext has no kicker line' },
  { name: 'pullquote', when: (b) => b.type === 'pullquote', as: ['blockquote'], why: 'wikitext has one quote, <blockquote>, so a pull quote comes back as a quote' },
  { name: 'equation', when: (b) => b.type === 'equation', as: ['paragraph'], why: '<math> needs a wiki extension; fromWikitext reads it as words' },
  { name: 'callout', when: (b) => b.type === 'callout', as: ['paragraph', 'list'], why: 'a callout is a <div> (or a template the wiki defines); its label, words and body come back on their own' },
  { name: 'expandable', when: (b) => b.type === 'expandable', as: ['paragraph'], why: 'a fold is its summary in bold over its blocks' },
  { name: 'terminal', when: (b) => b.type === 'terminal', as: ['paragraph'], why: 'a terminal frame is its title in bold, its blocks and its footer' },
  { name: 'code-tabs', when: (b) => b.type === 'code-tabs', as: ['paragraph', 'code'], why: 'a tab strip is each label in bold over its code' },
  { name: 'diff', when: (b) => b.type === 'diff', as: ['paragraph', 'code'], why: 'a diff is its file and language over its code, lang diff' },
  { name: 'image at a web address', when: (b) => b.type === 'image' && ABSOLUTE.test(str(b.src).trim()), as: ['paragraph'], why: 'a wiki shows only its own uploads, so it is a link to the address' },
  { name: 'figure of a block', when: (b) => b.type === 'figure' && !(isMap(b.child) && b.child.type === 'image'), as: ['paragraph'], why: 'only a file has a caption: the block, then its caption in italics' },
  { name: 'footnote no marker cites', when: (b) => b.type === 'footnote', as: ['paragraph'], why: 'a note has no <ref> to stand in, so it is its number and words (cited notes come back, below)' },
  { name: 'list item holding other blocks', when: (b) => LIST_TYPES.includes(b.type) && !onlyLists(b), as: ['list', 'paragraph', 'heading', 'code'], why: 'a wikitext item is one line: a block of more ends the list, which starts again after it' },
];

// The blocks toWikitext writes as blocks inside another; a type with no wikitext form keeps only its words.
const INNER = {
  callout: (b) => (isMap(b.slots) ? asList(b.slots.body) : []),
  expandable: (b) => asList(fieldOf(b, 'blocks')),
  terminal: (b) => asList(fieldOf(b, 'children')),
  figure: (b) => (isMap(b.child) ? [b.child] : []),
};

/** The headings, tables and code in `blocks`, in order, at any depth toWikitext writes them. */
function outline(blocks) {
  return asList(blocks).flatMap((b) => {
    if (!isMap(b)) return [];
    if (Object.hasOwn(HEADS, b.type) || b.type === 'table' || b.type === 'code') return [shape(b)];
    if (b.type === 'code-tabs') return asList(b.tabs).filter(isMap).map((tab) => code(codeSource({ type: 'code', value: itemOf(tab, 'code-tabs.tabs[]', 'value') }), tab.language || tab.lang));
    if (b.type === 'diff') return [code(b.diff, 'diff')];
    if (LIST_TYPES.includes(b.type)) return asList(b.items).flatMap((it) => outline(listChildren(it)));
    return Object.hasOwn(INNER, b.type) ? outline(INNER[b.type](b)) : [];
  });
}

test('every golden and shared case, written with toWikitext and read with fromWikitext, comes back as the same block types, headings, lists, tables and code, but for the listed losses', () => {
  // No skip-pass (Z8): a case of each type wikitext says, and of each loss listed.
  for (const type of ['heading', 'paragraph', 'list', 'table', 'code', 'divider', 'blockquote']) assert.ok(CASES.some(({ block }) => block.type === type && said(block)), `no case of ${type}`);
  assert.deepEqual(LOSSES.filter((l) => !CASES.some(({ block }) => l.when(block))).map((l) => l.name), [], 'a listed loss no case shows');
  const wrong = [];
  for (const { file, block } of CASES) {
    const back = readBack([block]);
    const loss = LOSSES.find((l) => l.when(block));
    const types = back.map((b) => b.type);
    if (loss) {
      if (!back.length || types.some((type) => !loss.as.includes(type))) wrong.push({ file, loss: loss.name, types });
    } else if (said(block)) {
      if (JSON.stringify(back.map(shape)) !== JSON.stringify([shape(block)])) wrong.push({ file, want: [shape(block)], got: back.map(shape) });
    } else if (types.some((type) => type !== 'paragraph') || (!back.length && toWikitext([block]).trim() !== '')) wrong.push({ file, words: types });
    if (JSON.stringify(outline(back)) !== JSON.stringify(outline([block]))) wrong.push({ file, outline: outline(back), want: outline([block]) });
    const r = validate({ blocks: back });
    if (!r.ok) wrong.push({ file, errors: r.errors });
  }
  assert.deepEqual(wrong, []);
});

test('a code block and each code tab keep their language, language as well as lang', () => {
  assert.deepEqual(readBack([{ type: 'code', language: 'python', value: 'print(1)\n' }]), [{ type: 'code', value: 'print(1)', lang: 'python' }]);
  const tabs = { type: 'code-tabs', tabs: [{ label: 'JS', language: 'js', value: 'a()' }, { label: 'Go', lang: 'go', value: 'b()' }] };
  assert.deepEqual(readBack([tabs]).filter((b) => b.type === 'code'), [{ type: 'code', value: 'a()', lang: 'js' }, { type: 'code', value: 'b()', lang: 'go' }]);
});

test('a table keeps its head cells, aligned ones too, and a table of a head alone stays a head', () => {
  const table = { type: 'table', cols: [{}, { type: 'num' }], head: [[t('Name')], [t('Count')]], rows: [[[t('a')], [t('7')]]] };
  assert.deepEqual(readBack([table]), [{ type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('a')], [t('7')]]] }]);
  assert.deepEqual(readBack([{ type: 'table', head: [[t('A')], [t('B')]], rows: [] }]), [{ type: 'table', head: [[t('A')], [t('B')]], rows: [] }]);
});

test('<ref> notes come back as one footnote block, each note its own number though a later one is cited first', () => {
  const doc = [p(t('Second [2] then first [1], then [2] again.')), { type: 'footnote', notes: [{ text: 'First.' }, { text: 'Second.' }] }];
  assert.deepEqual(readBack(doc), [p(t('Second [2] then first [1], then [2] again.')), { type: 'footnote', notes: [{ text: 'First.' }, { text: 'Second.' }] }]);
});

test('text wikitext would read as markup, in <nowiki>, reads back as its words', () => {
  const hostile = "It's ''not italic'' and [[not a link]] {{x}} ~~~~ __TOC__ | a & b <br>";
  assert.deepEqual(readBack([p(t(hostile)), p(t('* not a list')), { type: 'heading', level: 3, content: [t('a = b =')] }]), [p(t(hostile)), p(t('* not a list')), { type: 'heading', level: 3, content: [t('a = b =')] }]);
});

test('bold and italic runs side by side read back as the runs they were', () => {
  const run = (value, mark) => ({ type: 'text', value, marks: [mark] });
  const strong = (v) => ({ type: 'strong', children: [t(v)] });
  const em = (v) => ({ type: 'em', children: [t(v)] });
  assert.deepEqual(readBack([p(run('a', 'bold'), run('b', 'bold'))]), [p(strong('a'), strong('b'))]);
  assert.deepEqual(readBack([p(run('a', 'italic'), run('b', 'bold'), run('c', 'italic'), run('d', 'italic'))]), [p(em('a'), strong('b'), em('c'), em('d'))]);
  assert.deepEqual(readBack([p(run("it's", 'bold'), run('b', 'bold'))]), [p(strong("it's"), strong('b'))]);
});
