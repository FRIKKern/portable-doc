// Every writer keeps every list's shape: each list in each shared case in fixtures/ and each golden
// in goldens/blocks/ is written by every writer in the registry (scripts/lib/writers.mjs) and read
// back from the output. Each level must keep its item count, an ordered list its start, and a
// checklist which of its items are checked. The word test (writers-keep-words.test.mjs) holds the
// words; this one holds what the words cannot show: a list restarted at 1, a nested list flattened,
// a checked item written open or as a plain bullet.
//
// Each list is written alone, at the top of a doc, with each item's words as `item` and each block
// under an item that is not a list as one paragraph, `note`: the read-back then sees only the list,
// not what an item says. A writer whose output reads back as blocks (round-trip Markdown, editor
// source) is read through them; the rest are read from their text: Markdown and plain text by their
// markers, indent and `[x]` boxes; HTML by its ol (and start), ul, li and checkbox inputs; LaTeX by
// its enumerate (and \setcounter), itemize and \item boxes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// What a writer may lose, each with why: [writer, kind, why]. A kind is `start`, `ordered`,
// `checked` (a checklist written as a plain list, or an item's box flipped) or `nesting` (a level
// with another count of items or lists). This list only shrinks: a row no list needs fails the test.
const EXCUSED = [
  ...HTML.map((w) => [w, 'checked', "@portable-doc/react writes a checklist as a plain list, with no box: it mirrors Barkpark's HTML emitter, which writes the box first (Z9)"]),
  ['editor export', 'nesting', 'two lists in a row under one item are written with no line between, so they read as one; packages/editor is written by the sync, fixed in Barkpark'],
  ['editor source', 'nesting', "blocksToMarkdown writes a list's items but not the lists nested under them; packages/editor is written by the sync, fixed in Barkpark"],
  ['editor source', 'start', 'blocksToMarkdown numbers an ordered list from 1; packages/editor is written by the sync, fixed in Barkpark'],
];

const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
const ORDERED_TYPES = ['ordered-list', 'numbered_list'];
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isList = (x) => isMap(x) && LIST_TYPES.includes(x.type) && Array.isArray(x.items);
const isOrdered = (list) => list.ordered === true || ORDERED_TYPES.includes(list.type);
// The blocks a writer writes under an item, as packages/text/blocks-prose.js's listChildren reads them.
const childrenOf = (item) =>
  isMap(item) && Array.isArray(item.children) ? item.children.filter((c) => isMap(c) && typeof c.type === 'string' && (Array.isArray(c.items) || !LIST_TYPES.includes(c.type))) : [];
const words = (value) => [{ type: 'text', value }];

/** Every list in `x` that is not nested in a list item: a nested list is part of its list's shape. */
function listsIn(x, out = [], top = true) {
  if (Array.isArray(x)) {
    for (const y of x) listsIn(y, out);
  } else if (isList(x)) {
    if (top) out.push(x);
    for (const item of x.items) {
      if (!isMap(item)) continue;
      for (const [key, v] of Object.entries(item)) {
        if (key === 'children' && Array.isArray(v)) for (const c of v) listsIn(c, out, !isList(c));
        else listsIn(v, out);
      }
    }
  } else if (isMap(x)) {
    for (const v of Object.values(x)) listsIn(v, out);
  }
  return out;
}

/** A list as the test writes it: its shape, with `item` for each item's words and `note` for each other block under it. */
function canonical(list) {
  const ordered = isOrdered(list);
  const task = list.task === true;
  return {
    type: 'list',
    ordered,
    ...(ordered && Number.isInteger(list.start) ? { start: list.start } : {}),
    ...(task ? { task } : {}),
    items: list.items.map((item) => {
      const kids = childrenOf(item).map((c) => (isList(c) ? canonical(c) : { type: 'paragraph', content: words('note') }));
      return { content: words('item'), ...(task ? { checked: isMap(item) && item.checked === true } : {}), ...(kids.length ? { children: kids } : {}) };
    }),
  };
}

/**
 * Lists as shapes: { ordered, start, task, checked: [per item], items: [per item, the shapes of
 * the lists under it] }. A list with no items is left out: no writer has an item of it to write.
 */
const shapes = (lists) => lists.filter((l) => l.items.length > 0).map(shapeOf);
function shapeOf(list) {
  const ordered = isOrdered(list);
  const task = list.task === true;
  return {
    ordered,
    start: ordered && Number.isInteger(list.start) ? list.start : 1,
    task,
    checked: list.items.map((i) => task && isMap(i) && i.checked === true),
    items: list.items.map((i) => shapes(childrenOf(i).filter(isList))),
  };
}
const newList = (ordered, start) => ({ ordered, start, task: false, checked: [], items: [] });
const prune = (lists) => lists.filter((l) => l.items.length > 0).map((l) => ({ ...l, items: l.items.map(prune) }));

// A Markdown or plain-text item line: indent, a bullet or a number and its delimiter, an optional box.
const MARKER = /^( *)(?:([-*+])|(\d{1,10})([.)]))(?: \[([ xX])\])?(?: (.*))?$/;

/**
 * The lists of Markdown or plain text. Item lines at one indent are one list until a blank line
 * or another marker kind (readable Markdown switches - to * between two lists in a row) starts the
 * next; a deeper item line starts a list under the item above it. A line of text closes the lists
 * at its indent and deeper: it is the content of an item further out.
 */
function textLists(text) {
  const root = [];
  const open = [];
  let gap = false;
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      gap = true;
      continue;
    }
    const m = MARKER.exec(line);
    const indent = (m ? m[1] : /^ */.exec(line)[0]).length;
    if (!m) {
      while (open.length && open.at(-1).indent >= indent) open.pop();
      gap = false;
      continue;
    }
    while (open.length && open.at(-1).indent > indent) open.pop();
    const kind = m[2] ?? m[4];
    let top = open.at(-1);
    if (top && top.indent === indent && (gap || top.kind !== kind)) {
      open.pop();
      top = open.at(-1);
    }
    if (!top || top.indent < indent) {
      const list = newList(m[3] !== undefined, m[3] !== undefined ? Number(m[3]) : 1);
      (top ? top.list.items.at(-1) : root).push(list);
      top = { indent, kind, list };
      open.push(top);
    }
    top.list.items.push([]);
    top.list.checked.push(m[5] !== undefined && m[5] !== ' ');
    if (m[5] !== undefined) top.list.task = true;
    gap = false;
  }
  return root;
}

const LATEX = /\\begin\{(enumerate|itemize)\}|\\end\{(?:enumerate|itemize)\}|\\setcounter\{enum(?:i|ii|iii|iv)\}\{(-?\d+)\}|\\item(?![A-Za-z])(?:\[\$\\(boxtimes|square)\$\])?/g;

/** The lists of LaTeX: each enumerate (its start from \setcounter) and itemize, and each \item with its box. */
function latexLists(latex) {
  const root = [];
  const open = [];
  for (const [token, begin, counter, box] of latex.matchAll(LATEX)) {
    const list = open.at(-1);
    if (begin) {
      const made = newList(begin === 'enumerate', 1);
      (list?.items.at(-1) ?? root).push(made);
      open.push(made);
    } else if (token.startsWith('\\end')) open.pop();
    else if (counter !== undefined) {
      if (list) list.start = Number(counter) + 1;
    } else if (list) {
      list.items.push([]);
      list.checked.push(box === 'boxtimes');
      if (box) list.task = true;
    }
  }
  return root;
}

const HTML_TAG = /<(\/?)(ol|ul|li)\b([^>]*)>|<input\b([^>]*)>/g;

/** The lists of HTML: each ol (its start attribute) and ul, each li, and a checkbox input or a `checked` class on it. */
function htmlLists(html) {
  const root = [];
  const open = [];
  for (const [, close, tag, attrs, input] of html.matchAll(HTML_TAG)) {
    const list = open.at(-1);
    if (input !== undefined) {
      if (list && list.items.length && /\btype="checkbox"/.test(input)) {
        list.task = true;
        list.checked[list.items.length - 1] = /\bchecked\b/.test(input);
      }
    } else if (tag === 'li') {
      if (!close && list) {
        list.items.push([]);
        list.checked.push(/\bclass="[^"]*\bchecked\b/.test(attrs));
        if (/\bclass="[^"]*\b(?:checked|unchecked)\b/.test(attrs)) list.task = true;
      }
    } else if (close) open.pop();
    else {
      const start = /\bstart="(-?\d+)"/.exec(attrs);
      const made = newList(tag === 'ol', start ? Number(start[1]) : 1);
      (list?.items.at(-1) ?? root).push(made);
      open.push(made);
    }
  }
  return root;
}

/** The shapes of the lists `writer` writes for a doc of one list. */
function readLists(writer, list) {
  const { output, readBack } = writer.write([list]);
  if (readBack) return shapes(listsIn(readBack));
  if (writer.writes === 'html') return prune(htmlLists(output));
  if (writer.writes === 'latex') return prune(latexLists(output));
  return prune(textLists(output));
}

/** The kinds in which `got` differs from `want`, level by level. */
function differences(want, got, out = new Set()) {
  if (want.length !== got.length) return out.add('nesting');
  want.forEach((w, i) => {
    const g = got[i];
    // A checklist is a set of boxes: its order and number are not compared.
    if (w.task || g.task) {
      if (w.task !== g.task || !isDeepStrictEqual(w.checked, g.checked)) out.add('checked');
    } else if (w.ordered !== g.ordered) out.add('ordered');
    else if (w.ordered && w.start !== g.start) out.add('start');
    if (w.items.length !== g.items.length) out.add('nesting');
    else w.items.forEach((kids, j) => differences(kids, g.items[j], out));
  });
  return out;
}

// An ordered list from 4: its first item holds a checklist of one checked and one open item, its
// second two lists in a row. No shared case has a checked item or a start but 1 yet.
const item = (extra = {}) => ({ content: words('item'), ...extra });
const FROM_4 = {
  type: 'list',
  ordered: true,
  start: 4,
  items: [
    item({ children: [{ type: 'list', ordered: false, task: true, items: [item({ checked: true }), item({ checked: false })] }] }),
    item({ children: [{ type: 'list', ordered: false, items: [item()] }, { type: 'list', ordered: false, items: [item()] }] }),
  ],
};

// Round-trip Markdown checks that each block reads back, which takes seconds on a list over KEEP_BYTES.
const SLOW = ['round-trip Markdown'];

/** Every distinct list as written, with the first case it is in. */
async function allLists() {
  const goldens = new URL('../../goldens/blocks/', import.meta.url);
  const sources = [
    ...(await fixtureCases()).map(({ folder, name, blocks }) => [`fixtures/${folder} ${name}`, blocks]),
    ...fs.readdirSync(goldens).filter((f) => f.endsWith('.golden.json')).sort().map((f) => [`goldens/blocks/${f}`, JSON.parse(fs.readFileSync(new URL(f, goldens), 'utf8')).input]),
    ['an ordered list from 4 with a nested checklist', [FROM_4]],
  ];
  const lists = new Map();
  let withLists = 0;
  for (const [name, blocks] of sources) {
    const found = listsIn(blocks).filter((l) => l.items.length > 0);
    if (found.length) withLists++;
    for (const l of found) {
      const c = canonical(l);
      const key = JSON.stringify(c);
      if (!lists.has(key)) lists.set(key, { name, list: c, big: key.length > KEEP_BYTES });
    }
  }
  return { lists: [...lists.values()], withLists };
}

test('every writer keeps the start, nesting and checked items of every list in every shared case, or lists why', async () => {
  const { lists, withLists } = await allLists();
  const used = new Set();
  const wrong = [];
  for (const { name, list, big } of lists) {
    const want = shapes([list]);
    for (const writer of WRITERS) {
      if (big && SLOW.includes(writer.name)) continue;
      for (const kind of differences(want, readLists(writer, list))) {
        const row = EXCUSED.find(([w, k]) => w === writer.name && k === kind);
        if (row) used.add(`${row[0]}: ${row[1]}`);
        else wrong.push(`${writer.name} loses ${kind}: a list in ${name}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 30), [], `${wrong.length} lists lose their shape`);
  assert.deepEqual(EXCUSED.map(([w, k]) => `${w}: ${k}`).filter((r) => !used.has(r)), [], 'excused rows no list needs: take them out');
  // Nothing to check fails (Z8): the cases must hold lists, nested lists and checklists.
  assert.ok(withLists > 20, `${withLists} cases hold a list`);
  assert.ok(lists.some(({ list }) => list.items.some((i) => i.children?.some(isList))), 'no list holds a nested list');
  assert.ok(lists.some(({ list }) => list.task === true), 'no checklist');
});

test('an ordered list from 4 with a nested checklist of one checked and one open item reads back the same', () => {
  const want = shapes([FROM_4]);
  const one = { ordered: false, start: 1, task: false, checked: [false], items: [[]] };
  const checklist = { ordered: false, start: 1, task: true, checked: [true, false], items: [[], []] };
  assert.deepEqual(want, [{ ordered: true, start: 4, task: false, checked: [false, false], items: [[checklist], [one, one]] }]);
  for (const writer of WRITERS) {
    const lost = [...differences(want, readLists(writer, FROM_4))].sort();
    const excused = EXCUSED.filter(([w]) => w === writer.name).map(([, k]) => k).sort();
    assert.deepEqual(lost, excused, writer.name);
  }
});
