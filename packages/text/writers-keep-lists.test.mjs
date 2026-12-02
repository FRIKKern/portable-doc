// Every writer keeps every list: each shared case in fixtures/ that holds a list, and the case
// below, is written by every writer in the registry (scripts/lib/writers.mjs), and its output is
// read back to list shapes: how many items each list has, at which nesting level, the number an
// ordered list starts at and which items of a checklist are checked. Each list of the doc must be
// there, in order, with the same shape; other lists in the output (a contents list, a list in a
// callout) are not counted against it. The lists checked are those at a doc's top level and those
// under list items, the ones each writer writes as a list. A task-list or steps block is not a
// list block: its rows are tasks and steps, written as each writer's own lines.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { LIST_TYPES } from './blocks-prose.js';

const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = (value) => [{ type: 'text', value }];

// An ordered list that starts at 4, its first item holding a checklist of one checked and one open item.
const STARTS_AT_FOUR = [
  {
    type: 'list',
    ordered: true,
    start: 4,
    items: [
      { content: text('Four'), children: [{ type: 'list', task: true, items: [{ content: text('Done'), checked: true }, { content: text('Open'), checked: false }] }] },
      { content: text('Five') },
    ],
  },
];

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const EDITOR_SYNC = 'the editor is copied by the sync (decision 0012), so the fix lands in Barkpark first';
// What a writer may lose of a list, each with the writers it excuses and why: `checked` a
// checklist's boxes, `start` an ordered list's first number, `nested` a list under a list item
// (missing whole), `renamed` a list under an old type name (missing whole). This list only
// shrinks: each row must excuse a list in this run, so a fixed writer turns the test red until
// its row goes.
const EXCUSES = [
  [HTML, 'checked', "@portable-doc/react writes a checklist's items as bullets with no box, as Barkpark's renderer does; Barkpark stays its source until its flip (Z9)"],
  [['editor source'], 'start', `the source mode numbers every list from 1; ${EDITOR_SYNC}`],
  [['editor source'], 'nested', `the source mode writes each item's line, not the lists under it (editor-losses.mjs counts their words); ${EDITOR_SYNC}`],
  [['editor export'], 'renamed', `the export writes a list under an old type name (bulletList, numbered_list, …) as a placeholder and its words; ${EDITOR_SYNC}`],
];

/**
 * The lists of a doc as written: those at its top level and under list items, in document order,
 * each { path, type, level, count, start, checks }. A checklist has `checks`, one flag per item,
 * and no start; an ordered list starts at its whole-number `start`, else 1; a bullet list at null.
 * A list with no items writes nothing, so it is not one.
 */
function listsOf(blocks, out = [], level = 0, at = '/blocks') {
  (Array.isArray(blocks) ? blocks : []).forEach((b, i) => {
    if (!isMap(b) || !LIST_TYPES.includes(b.type) || !Array.isArray(b.items)) return;
    const path = `${at}/${i}`;
    const task = b.task === true;
    const ordered = b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
    const start = task || !ordered ? null : Number.isInteger(b.start) ? b.start : 1;
    if (b.items.length) out.push({ path, type: b.type, level, count: b.items.length, start, checks: task ? b.items.map((item) => isMap(item) && item.checked === true) : null });
    b.items.forEach((item, j) => isMap(item) && listsOf(item.children, out, level + 1, `${path}/items/${j}/children`));
  });
  return out;
}

/** A read list's shape: a checklist when every item has a box, and then no start. */
function shape({ level, start, boxes }) {
  const checks = boxes.length && boxes.every((b) => b !== null) ? boxes : null;
  return { level, count: boxes.length, start: checks ? null : start, checks };
}

const ITEM = /^( *)(?:([-*+])|(-?\d+)([.)]))(?: (.*))?$/;
const BOX = /^\[([ xX])\](?: |$)/;
const FENCE = /^(`{3,}|~{3,})/;

/**
 * The lists of Markdown or plain text: `-`, `*` and `1.` items, a `[x]` or `[ ]` box after the
 * marker, nested by indent. A list ends at a line indented less than its items' text, at an item
 * of another marker, and at a blank line before its next item. Code fences are skipped.
 */
function fromLines(output) {
  const out = [];
  const open = [];
  let fence = null;
  let blank = false;
  for (const line of output.split('\n')) {
    const t = line.trimStart();
    if (fence) {
      if (t.trimEnd().length >= fence.length && t.trimEnd() === fence[0].repeat(t.trimEnd().length)) fence = null;
      continue;
    }
    if (t === '') {
      blank = true;
      continue;
    }
    const indent = line.length - t.length;
    const m = ITEM.exec(line);
    if (!m) {
      while (open.length && indent < open.at(-1).col) open.pop();
      fence = FENCE.exec(t)?.[1] ?? null;
      blank = false;
      continue;
    }
    const [, , bullet, number, delim, rest = ''] = m;
    const kind = bullet ?? delim;
    while (open.length && indent < open.at(-1).indent) open.pop();
    let top = open.at(-1);
    if (!(top && indent === top.indent && top.kind === kind && !blank)) {
      if (top && indent === top.indent) open.pop();
      while (open.length && indent < open.at(-1).col) open.pop();
      top = { indent, kind, col: 0, list: { level: open.length, start: number === undefined ? null : Number(number), boxes: [] } };
      open.push(top);
      out.push(top.list);
    }
    top.col = indent + (bullet ?? `${number}${delim}`).length + 1;
    const box = BOX.exec(rest);
    top.list.boxes.push(box ? box[1] !== ' ' : null);
    blank = false;
  }
  return out.map(shape);
}

const TAG = /<(\/?)(ol|ul|li|ac:task-list|ac:task)(?=[\s>/])([^>]*)>|<ac:task-status>([^<]*)<\/ac:task-status>|<input\b([^>]*)>/g;

/**
 * The lists of HTML or Confluence storage format: `ol` (its `start`), `ul` and `ac:task-list`;
 * an item's box is a checkbox `input` (checked or not) or a task's status.
 */
function fromHtml(output) {
  const out = [];
  const open = [];
  const src = output.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const [, close, tag, attrs = '', status, input] of src.matchAll(TAG)) {
    const items = open.at(-1)?.boxes;
    const last = items?.length ? items.length - 1 : -1;
    if (status !== undefined || input !== undefined) {
      const box = status !== undefined ? status.trim() === 'complete' : /\btype=["']?checkbox\b/.test(input) ? /\bchecked\b/.test(input) : null;
      if (last >= 0 && items[last] === null && box !== null) items[last] = box;
    } else if (tag === 'li' || tag === 'ac:task') {
      if (!close && items) items.push(null);
    } else if (close) open.pop();
    else {
      const list = { level: open.length, start: tag === 'ol' ? Number(/\bstart="(-?\d+)"/.exec(attrs)?.[1] ?? 1) : null, boxes: [] };
      open.push(list);
      out.push(list);
    }
  }
  return out.map(shape);
}

const TEX = /\\begin\{(itemize|enumerate)\}|\\end\{(?:itemize|enumerate)\}|\\setcounter\{enum(?:i|ii|iii|iv)\}\{(-?\d+)\}|\\item(?![A-Za-z])(?:\[([^\]]*)\])?/g;
const TEX_BOX = { '$\\boxtimes$': true, '$\\square$': false };

/**
 * The lists of LaTeX: `enumerate` (its counter set before the first item, or a first item labelled
 * `[n.]`) and `itemize`; an item's box is its `[$\boxtimes$]` or `[$\square$]` label. Code is skipped.
 */
function fromLatex(output) {
  const out = [];
  const open = [];
  const src = output.replace(/\\begin\{(lstlisting|verbatim)\}[\s\S]*?\\end\{\1\}/g, '');
  for (const [whole, begin, counter, label] of src.matchAll(TEX)) {
    const top = open.at(-1);
    if (begin) {
      const list = { level: open.length, start: begin === 'enumerate' ? 1 : null, boxes: [] };
      open.push(list);
      out.push(list);
    } else if (whole.startsWith('\\end')) open.pop();
    else if (counter !== undefined) {
      if (top && !top.boxes.length && top.start !== null) top.start = Number(counter) + 1;
    } else if (top) {
      const n = /^(-?\d+)\.$/.exec(label ?? '');
      if (n && !top.boxes.length && top.start !== null) top.start = Number(n[1]);
      top.boxes.push(Object.hasOwn(TEX_BOX, label ?? '') ? TEX_BOX[label] : null);
    }
  }
  return out.map(shape);
}

const READERS = { markdown: fromLines, text: fromLines, html: fromHtml, xml: fromHtml, latex: fromLatex };

/** The lists a writer wrote, and the paths it says it lost. */
function written(writer, blocks) {
  const { output, lost = [], readBack } = writer.write(blocks);
  if (readBack) return { lists: listsOf(readBack), lost };
  if (!Object.hasOwn(READERS, writer.writes)) throw new Error(`${writer.name}: no list reader for ${writer.writes}; add one`);
  return { lists: READERS[writer.writes](output), lost };
}

/** How a written list differs from the doc's: its level, item count, boxes or start. */
function differences(want, got) {
  const out = [];
  if (want.level !== got.level) out.push('level');
  if (want.count !== got.count) out.push('items');
  if (JSON.stringify(want.checks) !== JSON.stringify(got.checks)) out.push('checked');
  else if (want.start !== got.start) out.push('start');
  return out;
}

const describe = ({ path, level, count, start, checks }) => `${path} (level ${level}, ${count} items, ${checks ? `checks ${checks.map((c) => (c ? 'x' : ' ')).join('')}` : `start ${start}`})`;

/** The doc's lists the writer did not keep, in order, each found at or after the last one kept. */
function unkept(writer, wants, gots, lost, excused) {
  const rows = EXCUSES.filter(([writers]) => writers.includes(writer.name));
  const use = (row) => excused.add(`${row[1]} ${writer.name}`);
  const out = [];
  let at = 0;
  for (const want of wants) {
    if (lost.some((l) => want.path === l || want.path.startsWith(`${l}/`))) continue;
    let hit = -1;
    let used = [];
    for (let k = at; k < gots.length && hit < 0; k++) {
      const diff = differences(want, gots[k]);
      used = diff.map((facet) => rows.find((row) => row[1] === facet));
      if (!diff.includes('level') && !diff.includes('items') && used.every(Boolean)) hit = k;
    }
    if (hit >= 0) {
      at = hit + 1;
      used.forEach(use);
      continue;
    }
    const missing = rows.find(([, facet]) => (facet === 'nested' && want.level > 0) || (facet === 'renamed' && want.type !== 'list'));
    if (missing) use(missing);
    else out.push(describe(want));
  }
  return out;
}

// Round-trip Markdown reads back each block, which takes seconds on the few generated inputs over
// KEEP_BYTES; those skip it, as in the word test.
const SLOW = ['round-trip Markdown'];

test('every writer keeps each list of every shared case: its items, nesting, start and checked items, or an excuse names why', async () => {
  const cases = [...(await fixtureCases()).map(({ name, blocks, input }) => [name, input ?? blocks]), ['an ordered list starting at 4 with a nested checklist', STARTS_AT_FOUR]];
  const excused = new Set();
  const drops = [];
  let withLists = 0;
  for (const [name, blocks] of cases) {
    const wants = listsOf(blocks);
    if (!wants.length) continue;
    withLists++;
    const big = JSON.stringify(blocks).length > KEEP_BYTES;
    for (const writer of WRITERS) {
      if (big && SLOW.includes(writer.name)) continue;
      const { lists, lost } = written(writer, blocks);
      const missed = unkept(writer, wants, lists, lost, excused);
      if (missed.length) drops.push(`${writer.name} loses ${missed.join(', ')} of ${name}`);
    }
  }
  assert.deepEqual(drops, []);
  assert.ok(withLists > 20, `${withLists} cases hold a list`);
  const stale = EXCUSES.flatMap(([writers, facet]) => writers.map((w) => `${facet} ${w}`)).filter((row) => !excused.has(row));
  assert.deepEqual(stale, [], 'excuses no list needs: take them out');
});

test('an ordered list starting at 4 with a nested checklist reads back the same from Markdown, plain text, LaTeX, Confluence and HTML', () => {
  const want = listsOf(STARTS_AT_FOUR).map(({ level, count, start, checks }) => ({ level, count, start, checks }));
  assert.deepEqual(want, [
    { level: 0, count: 2, start: 4, checks: null },
    { level: 1, count: 2, start: null, checks: [true, false] },
  ]);
  for (const name of ['readable Markdown', 'plain text', 'LaTeX', 'Confluence', ...HTML]) {
    const writer = WRITERS.find((w) => w.name === name);
    assert.ok(writer, `${name} is not in the registry`);
    const { lists } = written(writer, STARTS_AT_FOUR);
    // The HTML writes the checklist with no boxes (the first excuse above): its start and nesting still hold.
    const expected = HTML.includes(name) ? want.map((l) => (l.checks ? { ...l, checks: null } : l)) : want;
    assert.deepEqual(lists, expected, name);
  }
});
