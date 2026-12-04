// Every writer keeps the blocks inside a list item in that item: a second paragraph, a code block,
// a callout, an image or any other block under an item stays under it, and the items after it go on
// in the same list, numbered on. The list test (writers-keep-lists.test.mjs) writes each list with
// only its nested lists under its items; the word test (writers-keep-words.test.mjs) passes when a
// writer keeps a code block's words but writes it after the list, or unindents an item's second
// paragraph so it ends the list and the next item is numbered from 1. This one does not. Each block
// an item holds in the shared cases (fixtures/) and the goldens is written in an item of its own,
// between the item's words and a paragraph after it, in a list of three; this test's own cases put
// their marked words in the block itself. Each writer in the registry (scripts/lib/writers.mjs)
// writes each case, and the output is read back with the format's reader (Markdown, HTML,
// AsciiDoc, Org, rst), or by its tags, item marks or indents where the repo has no reader for it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, rtfText } from '../../scripts/lib/writers.mjs';
import { LIST_TYPES } from './blocks-prose.js';
import { fromAsciiDoc, fromHtml, fromMarkdown, fromOrg, fromRst } from './index.js';
import { asList, isMap } from './util.js';

// What a writer may lose of a block in an item, or its reader here misreads, each with why: [writer,
// block type ('*': any), 'inside' | 'numbering', why]. This list only shrinks: each row must excuse a case in this run.
const both = (writer, kind, why) => ['inside', 'numbering'].map((what) => [writer, kind, what, why]);
const ONE_LINE = 'an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again';
const EXCUSED = [
  ...both('wikitext', '*', `a wikitext ${ONE_LINE}`),
  ...both('Jira', '*', `a Jira ${ONE_LINE}`),
  ...both('Textile', '*', `a Textile ${ONE_LINE}`),
  ...both('RTF', 'table', 'an RTF table is \\trowd rows at the margin, outside any paragraph: a table under an item is written after it, not indented under its words'),
  ['editor source', '*', 'inside', "the synced editor's Markdown (packages/editor, decision 0012): its source mode writes an item's words and nested lists only, so a block under an item is lost; Barkpark writes it, so the fix comes there first"],
  ...both('readable Markdown', 'stats', 'the writer keeps it, a nested list in the item with the paragraph after it indented under the item; fromMarkdown reads a paragraph after a nested list in an item as the next item'),
];
// Writers this test does not read, each with why.
const UNREAD = {
  SSML: 'speech has no list: an item and the blocks under it are sentences in a row, and packages/text/ssml.test.mjs pins their order',
};

const t = (value) => [{ type: 'text', value }];
const p = (value) => ({ type: 'paragraph', content: t(value) });
const ordered = (items) => ({ type: 'list', ordered: true, items });
// Each case: a list, the words of the item that holds the block, the words that must read back in
// that item, the words of the item after it and the number that item reads (null: not numbered).
const OWN = {
  'a numbered item with a second paragraph': { list: ordered([{ content: t('Alpha'), children: [p('Pelican stays here')] }, t('Bravo')]), item: 'Alpha', marks: ['Pelican'], next: 'Bravo', number: 2 },
  'a numbered list whose third item holds a code block': {
    list: ordered([t('Alpha'), t('Bravo'), { content: t('Charlie'), children: [{ type: 'code', lang: 'js', value: 'pelican()\ngull()' }] }, t('Delta')]),
    item: 'Charlie',
    marks: ['pelican', 'gull'],
    next: 'Delta',
    number: 4,
  },
  'a bulleted item with a callout': {
    list: { type: 'list', items: [{ content: t('Alpha'), children: [{ type: 'callout', tone: 'tip', title: 'Pelican', content: t('Gull words') }] }, t('Bravo')] },
    item: 'Alpha',
    marks: ['Pelican', 'Gull'],
    next: 'Bravo',
    number: null,
  },
  'a bulleted item with an image': {
    list: { type: 'list', items: [{ content: t('Alpha'), children: [{ type: 'image', src: 'https://example.com/pelican.png', alt: 'Pelican bird' }] }, t('Bravo')] },
    item: 'Alpha',
    marks: ['Pelican'],
    next: 'Bravo',
    number: null,
  },
};

const isList = (x) => isMap(x) && LIST_TYPES.includes(x.type) && Array.isArray(x.items);
const isOrdered = (l) => l.ordered === true || l.type === 'ordered-list' || l.type === 'numbered_list';

/** Each block other than a list that an item of a list in `x` holds, at any depth. */
function itemBlocks(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => itemBlocks(y, out));
  else if (isMap(x)) {
    if (isList(x)) for (const item of x.items) for (const child of isMap(item) ? asList(item.children) : []) if (isMap(child) && !isList(child)) out.push(child);
    Object.values(x).forEach((v) => itemBlocks(v, out));
  }
  return out;
}

/** Every case: this test's own, then each item block of the shared cases and goldens, each once, in a list of three. */
async function itemCases() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  const out = Object.entries(OWN).map(([name, c]) => ({ where: `this test: ${name}`, kind: c.list.items.flatMap((i) => asList(i.children))[0].type, ...c }));
  const seen = new Set();
  for (const [doc, blocks] of docs) {
    for (const block of itemBlocks(blocks)) {
      const key = JSON.stringify(block);
      if (seen.has(key)) continue;
      seen.add(key);
      const list = ordered([t('Heron'), { content: t('Kestrel'), children: [block, p('Osprey')] }, t('Wren')]);
      out.push({ where: `a ${block.type} in an item of ${doc}`, kind: block.type, list, item: 'Kestrel', marks: ['Osprey'], next: 'Wren', number: 3 });
    }
  }
  return out;
}

const READ = { markdown: fromMarkdown, html: fromHtml, asciidoc: (o) => fromAsciiDoc(o).doc.blocks, org: (o) => fromOrg(o).doc.blocks, rst: (o) => fromRst(o).doc.blocks };

/** Read-back blocks: the item whose own words hold `word`, with its list and its index there. */
function findItem(blocks, word) {
  let found = null;
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!isMap(x)) return;
    if (isList(x)) x.items.forEach((item, i) => JSON.stringify(isMap(item) && 'content' in item ? item.content : item).includes(word) && (found ??= { item, list: x, i }));
    Object.values(x).forEach(walk);
  };
  walk(blocks);
  return found;
}

/** What a writer lost of a case, read from blocks: 'inside' when a mark is not in its item, 'numbering' when the next item is not numbered on. */
function lostInBlocks(blocks, c) {
  const at = findItem(blocks, c.item);
  const lost = [];
  if (!at || c.marks.some((m) => !JSON.stringify(at.item).includes(m))) lost.push('inside');
  const next = findItem(blocks, c.next);
  const number = next && isOrdered(next.list) ? (Number.isInteger(next.list.start) ? next.list.start : 1) + next.i : null;
  if (!next || !at || (c.number === null ? next.list !== at.list : number !== c.number)) lost.push('numbering');
  return lost;
}

// Formats read by their tags: lists and items, and whether an item ends at the next item's mark
// (implied) or at its own closing tag. A `leave` mark (a man page's .PP) ends the item it is in.
const tags = (lists, items) => {
  const item = new RegExp(`^(?:${items})$`);
  return { re: new RegExp(`<(/?)(${lists}|${items})(?=[\\s/>])[^>]*?(/?)>`, 'g'), kind: ([, close, name, self]) => (item.test(name) ? (close ? 'itemClose' : self ? 'selfItem' : 'itemOpen') : close ? 'listClose' : 'listOpen') };
};
const ROFF = { RS: 'listOpen', RE: 'listClose', IP: 'itemOpen' };
const TAGS = {
  html: tags('ul|ol', 'li'),
  mjml: tags('ul|ol', 'li'),
  revealjs: tags('ul|ol', 'li'),
  xml: tags('ul|ol|ac:task-list', 'li|ac:task'),
  docbook: tags('itemizedlist|orderedlist', 'listitem'),
  dita: tags('ul|ol', 'li'),
  opml: tags('body', 'outline'),
  bbcode: { implied: true, re: /\[(\/?)list(?:=[^\]]*)?\]|\[\*\]/g, kind: ([m, close]) => (m === '[*]' ? 'itemOpen' : close ? 'listClose' : 'listOpen') },
  latex: { implied: true, re: /\\(begin|end)\{(?:itemize|enumerate)\}|\\item(?![A-Za-z])/g, kind: ([, edge]) => (edge === 'begin' ? 'listOpen' : edge === 'end' ? 'listClose' : 'itemOpen') },
  roff: { implied: true, re: /^\.([A-Z]+)\b/gm, kind: ([, mac]) => ROFF[mac] ?? (['PP', 'LP', 'P', 'SH', 'SS'].includes(mac) ? 'leave' : null) },
};

/** Each item and list of a tagged output as { kind, start, end, list }: the whole output is the outermost list. */
function tagSpans(output, spec) {
  const done = [];
  const stack = [{ kind: 'list', start: 0 }];
  const close = (end) => done.push(Object.assign(stack.pop(), { end }));
  const closeItem = (at) => spec.implied && stack.at(-1).kind === 'item' && close(at);
  for (const m of output.matchAll(spec.re)) {
    const kind = spec.kind(m);
    const at = m.index;
    const end = at + m[0].length;
    if (kind === 'listOpen') stack.push({ kind: 'list', start: at });
    else if (kind === 'itemOpen' || kind === 'selfItem') {
      closeItem(at);
      stack.push({ kind: 'item', start: at, list: stack.findLast((e) => e.kind === 'list') });
      if (kind === 'selfItem') close(end);
    } else if (kind === 'leave') closeItem(at);
    else if (kind === 'itemClose') {
      while (stack.length > 1 && stack.at(-1).kind !== 'item') close(at);
      if (stack.length > 1) close(end);
    } else if (kind === 'listClose' && stack.length > 1) {
      while (stack.at(-1).kind === 'item') close(at);
      if (stack.length > 1) close(end);
    }
  }
  while (stack.length) close(output.length);
  return done;
}

/** What a writer lost of a case, read from its tags: the innermost item around the item's words must hold each mark, and its list the next item. */
function lostInTags(output, spec, c) {
  const spans = tagSpans(output, spec);
  const around = (at) => (at < 0 ? null : spans.filter((s) => s.kind === 'item' && s.start <= at && at < s.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0] ?? null);
  const item = around(output.indexOf(c.item));
  const next = around(output.indexOf(c.next));
  const lost = [];
  if (!item || c.marks.some((m) => !(item.start <= output.indexOf(m) && output.indexOf(m) < item.end))) lost.push('inside');
  if (!item || !next || next.list !== item.list) lost.push('numbering');
  return lost;
}

/**
 * What a writer lost of a case, read from its lines: an item runs from its line over the blank and
 * indented lines after it, which must hold each mark; the next item's line is the first after
 * them, numbered on when it starts with a number.
 */
function lostInLines(output, c) {
  const lines = output.split('\n');
  const lineOf = (word) => lines.findIndex((l) => l.includes(word));
  const at = lineOf(c.item);
  let end = at + 1;
  while (at >= 0 && end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end]))) end++;
  const lost = [];
  if (at < 0 || c.marks.some((m) => !(at < lineOf(m) && lineOf(m) < end))) lost.push('inside');
  const digits = /^(\d+)[.)]/.exec(lines[end] ?? '');
  if (at < 0 || lineOf(c.next) !== end || (c.number !== null && digits && Number(digits[1]) !== c.number)) lost.push('numbering');
  return lost;
}
// RTF: each paragraph's lines by rtfText; a paragraph indented by \li and led by no \pntext marker, as a block under an item is, opens each line with a space.
const rtfLines = (o) => o.split('\n').map((l) => (/^\\pard\\plain[^ ]*\\li[1-9]/.test(l) && !l.includes('{\\pntext') ? rtfText(l).replace(/^/gm, ' ') : rtfText(l))).join('\n');
const LINES = { text: (o) => o, slack: (o) => o, discord: (o) => o, typst: (o) => o, wikitext: (o) => o, jira: (o) => o, textile: (o) => o, rtf: rtfLines, jsonl: chunkText };

/** What a writer lost of a case: from its read-back blocks, its format's reader, its tags or its lines. */
function lost(writer, c) {
  const { output, readBack } = writer.write([c.list]);
  if (readBack) return lostInBlocks(readBack, c);
  if (READ[writer.writes]) return lostInBlocks(READ[writer.writes](output), c);
  if (TAGS[writer.writes]) return lostInTags(output, TAGS[writer.writes], c);
  return lostInLines(LINES[writer.writes](output), c);
}

test('every writer keeps each block under a list item inside it, and numbers the next item on, or a listed row excuses it', async () => {
  const cases = await itemCases();
  assert.ok(cases.length >= 20, `${cases.length} cases`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || READ[writer.writes] || TAGS[writer.writes] || LINES[writer.writes], `${writer.name}: no way to read ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const c of cases) {
      for (const what of lost(writer, c)) {
        const row = EXCUSED.find(([w, kind, a]) => w === writer.name && (kind === '*' || kind === c.kind) && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name}, ${c.where}: ${what === 'inside' ? 'the block leaves its item' : 'the next item is not numbered on'}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} blocks leave their item`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, k, a]) => `${w} ${k} ${a}`), [], 'excused rows no case needs: take them out');
});

test('Markdown, HTML, AsciiDoc, Org and rst read the code block, callout, image and second paragraph back inside their items, and the numbered list on at 4', () => {
  const by = (name) => WRITERS.find((w) => w.name === name);
  for (const name of ['readable Markdown', 'HTML', 'AsciiDoc', 'Org', 'reStructuredText']) {
    for (const [what, c] of Object.entries(OWN)) assert.deepEqual(lost(by(name), c), [], `${name}: ${what}`);
  }
  // A code block written after its item's list, and a second paragraph unindented so the list
  // starts again from 1, are caught, each named by what it lost.
  const writing = (output) => ({ name: 'moved', writes: 'markdown', write: () => ({ output }) });
  assert.deepEqual(lost(writing('1. Alpha\n2. Bravo\n3. Charlie\n4. Delta\n\n```js\npelican()\ngull()\n```\n'), OWN['a numbered list whose third item holds a code block']), ['inside']);
  assert.deepEqual(lost(writing('1. Alpha\n\nPelican stays here\n\n1. Bravo\n'), OWN['a numbered item with a second paragraph']), ['inside', 'numbering']);
});
