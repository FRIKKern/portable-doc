// Every writer keeps every list's shape: each list in the shared cases (fixtures/) and in the
// goldens is written alone by every writer in the registry (scripts/lib/writers.mjs), and its
// output is read back to a list shape: how many items each level holds, the number it starts
// at and which items are checked. The word test (writers-keep-words.test.mjs) passes when a writer
// keeps a list's words but restarts it at 1, flattens its nesting or drops its boxes; this one
// does not. A list is written with only its nested lists under its items: the other blocks an item
// holds are the word test's, and their own lines would read as list lines in plain text.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { LIST_TYPES } from './blocks-prose.js';
import { asList, isMap } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// What a writer may lose of a list's shape, each with why: [writer, 'start' | 'nesting' |
// 'checked', why]. This list only shrinks: each row must excuse a list in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'checked', "the React list writes a task list's items as bare <li>, with no box; Barkpark's walk.ex is its source (Z9), so the box comes there first"]),
  ['DITA', 'start', "DITA's <ol> has no start attribute: a list numbered from 4 is numbered from 1"],
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its list shape is pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its list shape is pinned there first",
  AsciiDoc: 'fromAsciiDoc reads no [x] boxes and nests by marker, five deep: packages/text/asciidoc.test.mjs pins its lists (* and . by level, [start=N] on the outer list, * [x] and * [ ] boxes)',
  Org: 'fromOrg reads no [@n] start: packages/text/org.test.mjs pins its lists (- and 1. nested by indent, [ ] and [X] boxes, a start as [@n])',
  wikitext: 'no wikitext reader here yet: packages/text/wikitext.test.mjs pins its lists (* and # by level, ☐ and ☑ boxes; a start other than 1 is not kept)',
  Typst: "no Typst reader here yet: packages/text/typst.test.mjs pins its lists (- and + nested by indent, ☐ and ☒ boxes, a start as the first item's number)",
  Jira: 'no Jira reader here yet: packages/text/jira.test.mjs pins its lists (* and # by level, (/) and (x) boxes; a start other than 1 is not kept)',
  Textile: 'no Textile reader here yet: packages/text/textile.test.mjs pins its lists (* and # by level, ☐ and ☒ boxes; a start other than 1 is not kept)',
  BBCode: 'no BBCode reader here yet: packages/text/bbcode.test.mjs pins its lists ([list] and [list=1] round [*] items, nested lists inside an item, ☐ and ☒ boxes; a start other than 1 is not kept)',
  RTF: 'fromRtf reads every list flat, its items at one level: packages/text/rtf.test.mjs pins its lists (\\pntext bullets, numbers from the start and ☐ ☒ boxes, \\li a quarter inch deeper for each list an item is in)',
  SSML: 'speech has no list: each item is a sentence, a nested list\'s items the sentences after its item; packages/text/ssml.test.mjs pins them (numbers from the start, Done: and To do: for boxes)',
  'reveal.js': 'no reveal.js reader here yet: its lists are the MJML writer\'s (<ul> and <ol> of <li>, nested lists inside an item, ☐ and ☒ boxes), packages/text/revealjs.test.mjs pins their fragments',
  MJML: 'no MJML reader here yet: packages/text/mjml.test.mjs pins its lists (<ul> and <ol> of <li> in an <mj-text>, nested lists inside an item, ☐ and ☒ boxes; a start other than 1 is not kept)',
  reStructuredText: 'no rst reader here yet: packages/text/rst.test.mjs pins its lists (* and #. items, each start kept, nested lists indented between blank lines)',
  'Slack messages': 'no chat reader here: packages/text/chat.test.mjs pins its lists (• items, 1. numbered)',
  'Discord messages': 'no chat reader here: packages/text/chat.test.mjs pins its lists (- items, 1. numbered)',
  'search chunks': "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its lists are read where plain text's are",
  OPML: 'an outline has no list marks: an item is an outline like a heading, so no reader here tells them apart; packages/text/opml.test.mjs pins its lists (each item an outline, a nested list inside its item, _status on a checklist item)',
};
// Round-trip Markdown reads back each block it writes, which takes seconds on a list over KEEP_BYTES.
const SLOW = ['round-trip Markdown'];

const isList = (x) => isMap(x) && LIST_TYPES.includes(x.type) && Array.isArray(x.items);
const nestedLists = (item) => (isMap(item) ? asList(item.children).filter(isList) : []);

/** Every list in `x` that is not nested under another list's item, as [path, list]. */
function listsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => listsIn(y, `${path}/${i}`, out));
  else if (isList(x)) {
    out.push([path, x]);
    // Under the list, look past its nested lists for lists in its other blocks (a callout in an item).
    const inner = (list, at) =>
      list.items.forEach((item, i) => {
        if (!isMap(item)) return;
        for (const [key, value] of Object.entries(item)) {
          if (key !== 'children' || !Array.isArray(value)) listsIn(value, `${at}/items/${i}/${key}`, out);
          else value.forEach((child, j) => (isList(child) ? inner(child, `${at}/items/${i}/children/${j}`) : listsIn(child, `${at}/items/${i}/children/${j}`, out)));
        }
      });
    inner(x, path);
  } else if (isMap(x)) for (const [key, value] of Object.entries(x)) listsIn(value, `${path}/${key}`, out);
  return out;
}

/** A list with only its nested lists under its items, a nested list with no items left out (it writes nothing). */
function pruned(list) {
  const items = list.items.map((item) => (isMap(item) && 'children' in item ? { ...item, children: nestedLists(item).map(pruned).filter((l) => l.items.length) } : item));
  return { ...list, items };
}

/**
 * A list's shape, as every writer reads its fields: the number an ordered list starts at (a task
 * list's boxes are its marks, so it has none), each item's box when it is a task list, and each
 * item's nested lists.
 */
function shapeOf(list) {
  const ordered = list.ordered === true || list.type === 'ordered-list' || list.type === 'numbered_list';
  const task = list.task === true;
  return {
    start: ordered && !task ? (Number.isInteger(list.start) ? list.start : 1) : null,
    checked: task ? list.items.map((item) => isMap(item) && item.checked === true) : null,
    items: list.items.map((item) => nestedLists(item).map(shapeOf)),
  };
}

/** A list being read: its items' marks, each { number, box, lists }, and its kind's start. */
const reading = (start = null) => ({ start, items: [] });
const readItem = (number = null, box = null) => ({ number, box, lists: [] });
/** A read list as a shape: a task list when every item has a box, else numbered from its first item (or start). */
function done(list) {
  const task = list.items.length > 0 && list.items.every((i) => i.box !== null);
  const first = list.items[0]?.number;
  return {
    start: task ? null : list.start === null ? null : first ?? list.start,
    checked: task ? list.items.map((i) => i.box) : null,
    items: list.items.map((i) => i.lists.map(done)),
  };
}

const MARKER = /^( *)(?:([-*+])|(\d+)([.)]))(?: +(.*))?$/;
const BOX = /^\[([ xX])\](?: |$)/;
/** Whether a line is words a new list cannot break into: not blank, and not a list item with none but its box. */
function paragraph(line) {
  const m = MARKER.exec(line);
  return line.trim() !== '' && (!m || (m[5] ?? '').replace(BOX, '').trim() !== '');
}

/**
 * Markdown and plain text: `-` and `1.` items, nested by indent, `[x]` and `[ ]` boxes. As in
 * CommonMark, a list numbered from other than 1, or whose first item is empty, cannot break into
 * the words above it: it reads as more of them. Two lists in a row part where their markers do
 * (Markdown) or at a blank line (plain text, which writes no other mark between them).
 */
function readLines(output, { blankParts }) {
  const top = [];
  const open = []; // { indent, col, kind, list }
  let prev = '';
  for (const line of output.split('\n')) {
    const m = MARKER.exec(line);
    if (!m) {
      prev = line;
      continue;
    }
    const [, lead, bullet, digits, delim, rest = ''] = m;
    const indent = lead.length;
    const kind = bullet ?? `n${delim}`;
    const number = digits === undefined ? null : Number(digits);
    let k = open.length;
    while (k && indent < open[k - 1].indent) k--;
    const at = open[k - 1];
    const nested = at !== undefined && indent >= at.col;
    const sibling = at !== undefined && !nested && at.kind === kind && !(blankParts && prev.trim() === '');
    if (!sibling && paragraph(prev) && ((number !== null && number !== 1) || rest === '')) {
      prev = line;
      continue;
    }
    open.length = nested || sibling || !at ? k : k - 1;
    const box = BOX.exec(rest);
    const item = readItem(number, box ? box[1] !== ' ' : null);
    if (sibling) at.list.items.push(item);
    else {
      const list = reading(number === null ? null : 1);
      list.items.push(item);
      (open.length ? open.at(-1).item.lists : top).push(list);
      open.push({ indent, kind, list });
    }
    Object.assign(open.at(-1), { item, col: indent + (digits === undefined ? 1 : digits.length + 1) + 1 });
    prev = line;
  }
  return top.map(done);
}

/**
 * HTML and Confluence storage format: <ul>, <ol start>, <li>, an item's box a checkbox <input> or
 * a `checked` class; Confluence's <ac:task-list> of <ac:task>, each with its status.
 */
function readTags(output) {
  const top = [];
  const open = []; // lists and items, innermost last
  const TAGS = /<(\/?)(ul|ol|li|input|ac:task-list|ac:task)(?=[\s/>])([^>]*)>|<ac:task-status>(\w+)<\/ac:task-status>/gi;
  for (const [, close, tag = '', attrs, status] of output.matchAll(TAGS)) {
    const name = tag.toLowerCase();
    const item = open.at(-1)?.lists ? open.at(-1) : null;
    if (status !== undefined) item.box = status === 'complete';
    else if (name === 'input') {
      if (item && /\btype="checkbox"/i.test(attrs)) item.box = /\schecked\b/i.test(attrs);
    } else if (close) open.pop();
    else if (name === 'li' || name === 'ac:task') {
      const next = readItem(null, /\bclass="[^"]*\bchecked\b/.test(attrs) ? true : null);
      open.at(-1)?.items?.push(next);
      open.push(next);
    } else {
      const list = reading(name === 'ol' ? Number(/\bstart="(-?\d+)"/.exec(attrs)?.[1] ?? 1) : null);
      (item?.lists ?? top).push(list);
      open.push(list);
    }
  }
  return top.map(done);
}

/** LaTeX: enumerate (\setcounter, or an \item[n.] label) and itemize, a task item's box its label. */
function readLatex(output) {
  const top = [];
  const open = [];
  const TEX = /\\(begin|end)\{(itemize|enumerate)\}|\\setcounter\{enum(?:i|ii|iii|iv)\}\{(-?\d+)\}|\\item(?![A-Za-z])(?:\[([^\]\n]*)\])?/g;
  for (const [token, edge, env, counter, label] of output.matchAll(TEX)) {
    if (edge === 'begin') {
      const list = reading(env === 'enumerate' ? 1 : null);
      (open.at(-1)?.items.at(-1)?.lists ?? top).push(list);
      open.push(list);
    } else if (edge === 'end') open.pop();
    else if (counter !== undefined) open.at(-1).start = Number(counter) + 1;
    else if (token.startsWith('\\item')) {
      const number = /^(-?\d+)\.$/.exec(label ?? '');
      const box = label === '$\\boxtimes$' ? true : label === '$\\square$' ? false : null;
      open.at(-1).items.push(readItem(number ? Number(number[1]) : null, box));
    }
  }
  return top.map(done);
}

/** A man page: `.IP "mark" 4` items (\[bu], n., [x] or [ ]), nested lists between .RS and .RE. */
function readMan(output) {
  const top = { lists: [] };
  const open = [{ item: top, list: null, kind: null }];
  for (const line of output.split('\n')) {
    const at = open.at(-1);
    if (line === '.RS') open.push({ item: at.list?.items.at(-1) ?? at.item, list: null, kind: null });
    else if (line === '.RE') open.pop();
    else {
      const mark = /^\.IP "(.*)" 4$/.exec(line)?.[1];
      if (mark === undefined) continue;
      const number = /^(-?\d+)\.$/.exec(mark);
      const box = mark === '[x]' ? true : mark === '[ ]' ? false : null;
      const kind = box !== null ? 'box' : number ? 'num' : 'bullet';
      const item = readItem(number ? Number(number[1]) : null, box);
      // Nothing marks where one list ends and the next begins: a number that does not follow on does.
      if (at.list && at.kind === kind && (kind !== 'num' || item.number === at.list.items.at(-1).number + 1)) at.list.items.push(item);
      else {
        at.list = reading(number ? 1 : null);
        at.list.items.push(item);
        at.kind = kind;
        at.item.lists.push(at.list);
      }
    }
  }
  return top.lists.map(done);
}

/** Lists in a row a man page reads as one, as it reads them: same marks, numbers that follow on. */
function manRuns(shapes) {
  const kind = (s) => (s.checked ? 'box' : s.start !== null ? 'num' : 'bullet');
  const out = [];
  for (const s of shapes.map((x) => ({ ...x, items: x.items.map(manRuns) }))) {
    const last = out.at(-1);
    if (last && kind(last) === kind(s) && (kind(s) !== 'num' || s.start === last.start + last.items.length)) {
      out[out.length - 1] = { ...last, checked: last.checked && [...last.checked, ...s.checked], items: [...last.items, ...s.items] };
    } else out.push(s);
  }
  return out;
}

/** DocBook: <itemizedlist> and <orderedlist startingnumber> read as <ul> and <ol start>, a checklist item's role="checked" or "unchecked" as its box. */
const readDocBook = (output) =>
  readTags(
    output
      .replace(/<(\/?)itemizedlist\b[^>]*>/g, '<$1ul>')
      .replace(/<(\/?)orderedlist(?: startingnumber="(-?\d+)")?>/g, (_, close, n) => `<${close}ol${n ? ` start="${n}"` : ''}>`)
      .replace(/<listitem role="(un)?checked">/g, (_, un) => `<li><input type="checkbox"${un ? '' : ' checked'}>`)
      .replace(/<(\/?)listitem>/g, '<$1li>'),
  );

/** DITA: <ul> and <ol> as they are, a checklist item's outputclass "checked" or "unchecked" as its box. */
const readDita = (output) => readTags(output.replace(/<li outputclass="(un)?checked">/g, (_, un) => `<li><input type="checkbox"${un ? '' : ' checked'}>`));

const READERS = { markdown: (o) => readLines(o, { blankParts: false }), text: (o) => readLines(o, { blankParts: true }), html: readTags, xml: readTags, docbook: readDocBook, dita: readDita, latex: readLatex, roff: readMan };

/** The shapes of the top-level lists a writer's output reads back as: from its read-back blocks, where it has them. */
function writtenShapes(writer, blocks) {
  const { output, readBack } = writer.write(blocks);
  if (readBack) return listsIn(readBack).map(([, l]) => shapeOf(pruned(l)));
  return READERS[writer.writes](output);
}

/** What of the shape a writer lost: 'nesting' (an item count), 'start' or 'checked'. */
function differences(want, got, out = new Set()) {
  if (want.length !== got.length) return out.add('nesting');
  want.forEach((w, i) => {
    const g = got[i];
    if (w.items.length !== g.items.length) return out.add('nesting');
    if (w.start !== g.start) out.add('start');
    if (JSON.stringify(w.checked) !== JSON.stringify(g.checked)) out.add('checked');
    w.items.forEach((lists, j) => differences(lists, g.items[j], out));
  });
  return out;
}

const t = (value) => [{ type: 'text', value }];
// An ordered list from 4 whose first item holds a checklist, one item checked and one open.
const checklist = { type: 'list', task: true, items: [{ content: t('tent'), checked: true }, { content: t('stove') }] };
const FROM_FOUR = { type: 'list', ordered: true, start: 4, items: [{ content: t('Pack'), children: [checklist] }, t('Leave')] };
// Ordered lists six deep, each from 4: past LaTeX enumerate's four counters too.
const deep = (n) => ({ type: 'list', ordered: true, start: 4, items: [n > 1 ? { content: t(`level ${n}`), children: [deep(n - 1)] } : t('last'), t('next')] });
// Right under an item's words, a list from 7 and one whose first item is empty: CommonMark reads either as more words but for a blank line.
const fromSeven = { type: 'list', ordered: true, start: 7, items: [t('seven'), t('eight')] };
const UNDER_WORDS = { type: 'list', items: [{ content: t('steps'), children: [fromSeven] }, { content: t('blank first'), children: [{ type: 'list', items: ['', t('second')] }] }] };
const OWN = { 'an ordered list from 4 holding a checklist': FROM_FOUR, 'ordered lists six deep, each from 4': deep(6), 'a list from 7 and one with an empty first item, under words': UNDER_WORDS };

/** Every list of every shared case and golden that validates, as { where, list }, each list once. */
async function sharedLists() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe its shape only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, list] of Object.entries(OWN)) docs.push([`this test: ${name}`, [list]]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    for (const [path, list] of listsIn(blocks)) {
      const kept = pruned(list);
      const key = JSON.stringify(kept);
      if (!kept.items.length || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, list: kept });
    }
  }
  return out;
}

test('every writer keeps the start, nesting and checked items of every list in the shared cases and goldens, or a listed row excuses it', async () => {
  const lists = await sharedLists();
  assert.ok(lists.length >= 30, `${lists.length} lists`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    let n = 0;
    for (const { where, list } of lists) {
      if (SLOW.includes(writer.name) && JSON.stringify(list).length > KEEP_BYTES) continue;
      const man = writer.writes === 'roff';
      const want = [shapeOf(list)];
      const got = writtenShapes(writer, [list]);
      for (const what of differences(man ? manRuns(want) : want, man ? manRuns(got) : got)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the list at ${where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} lists lose their shape`);
  // No skip-pass (Z8): each writer read most lists.
  assert.deepEqual([...read].filter(([, n]) => n < lists.length / 2).map(([w]) => w), [], 'a writer read too few lists');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no list needs: take them out');
});

test('an ordered list from 4 with a checklist of one checked and one open item reads back the same from Markdown, plain text, HTML and LaTeX', () => {
  const want = [shapeOf(FROM_FOUR)];
  assert.deepEqual(want, [{ start: 4, checked: null, items: [[{ start: null, checked: [true, false], items: [[], []] }], []] }]);
  const by = (name) => writtenShapes(WRITERS.find((w) => w.name === name), [FROM_FOUR]);
  for (const name of ['readable Markdown', 'plain text', 'LaTeX', 'Confluence', 'DocBook', 'man page', 'round-trip Markdown']) assert.deepEqual(by(name), want, name);
  // The HTML keeps the start and nesting; its missing box is the excused row above.
  for (const name of HTML) assert.deepEqual(by(name), [{ ...want[0], items: [[{ ...want[0].items[0][0], checked: null }], []] }], name);
});
