// Every text writer whose format has tables keeps each table's grid: each table in the shared cases
// (fixtures/) and the goldens, and four hard ones here, is written alone by readable Markdown, plain
// text, LaTeX, Confluence, wikitext, reStructuredText, Org and AsciiDoc, and read back to a grid by a
// small reader per format: the same rows and columns, the head row marked as one, and each cell's
// words at its row and column. The word test (writers-keep-words.test.mjs) passes when a writer
// keeps a table's words but shifts a cell, drops an empty one or loses the head row; this one does
// not. The grid a table owes is the one every text writer reads from it (tableParts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { cellContent, tableParts } from './confluence.js';
import { isMap } from './util.js';

const NAMES = ['readable Markdown', 'plain text', 'LaTeX', 'Confluence', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc'];
// What a writer may lose of a table's grid, each with why: [writer, 'rows' | 'columns' | 'head' |
// 'cells', why]. This list only shrinks: each row must excuse a table in this run.
const EXCUSED = [['plain text', 'rows', 'a row whose cells hold only spaces is a blank line, and plain text drops blank lines at a block\'s ends']];
// Merged cells, drawn columns (delta, spark) and keyed rows past the cell cap keep the plain-text
// writer's form in every format but Markdown (tableParts gives null), so they owe no grid here.
const PLAIN_FORM = 'merged cells, a drawn column or keyed rows past the cell cap';

const words = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
/** The words of a cell's inline nodes: its strings, a number as written, each node's text and nested content. */
const cellWords = (x) =>
  typeof x === 'string' ? words(x) : typeof x === 'number' ? words(String(x)) : Array.isArray(x) ? x.flatMap(cellWords) : isMap(x) ? ['text', 'value', 'content'].flatMap((k) => (k in x ? cellWords(x[k]) : [])) : [];
/** A head row with no words in it is no head: Markdown must write one, of blank cells, for a table without. */
const marked = (grid) => (grid.head && !grid.head.some((c) => c.length) ? { ...grid, head: null } : grid);

/** The grid a table owes, { head, rows } of cells' words; null when it writes nothing; undefined in the plain-text form. */
function gridOf(b) {
  const parts = tableParts(b);
  if (parts === null) return undefined;
  if (parts.n === 0) return null;
  const row = (r) => Array.from({ length: parts.n }, (_, j) => cellWords(cellContent(r[j] ?? '')));
  return marked({ head: parts.head.length ? row(parts.head) : null, rows: parts.cells.map(row) });
}

const SEG = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WIDE = /^(?:[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\uff01-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation})/u;
/** A line as the terminal cells it fills, each the character there (a wide one fills two). */
const slots = (line) => [...SEG.segment(line)].flatMap(({ segment }) => (WIDE.test(segment) ? [segment, ''] : [segment]));
const RULE = /^-+(?: {2}-+)*$/;

/** Plain text: columns where the rule under the head puts them, else where every line has a gap of two spaces. */
function readText(output) {
  const lines = output.replace(/^\n+|\n+$/g, '').split('\n');
  if (lines.join('').trim() === '') return [];
  // The head line, when its cells are blank, is a blank line the doc's ends drop: the rule leads.
  const at = RULE.test(lines[1] ?? '') ? 1 : RULE.test(lines[0]) ? 0 : -1;
  const body = at < 0 ? lines : lines.slice(at + 1);
  const starts = [0];
  if (at >= 0) for (const dashes of lines[at].split('  ').slice(0, -1)) starts.push(starts.at(-1) + dashes.length + 2);
  else {
    const filled = body.map((l) => slots(l).map((s) => s === '' || s.trim() !== ''));
    const width = Math.max(...filled.map((f) => f.length));
    for (let p = 2; p < width; p++) if (filled.some((f) => f[p]) && filled.every((f) => !f[p - 1] && !f[p - 2])) starts.push(p);
  }
  const cells = (line) => {
    const out = starts.map(() => '');
    slots(line).forEach((s, p) => (out[starts.findLastIndex((st) => st <= p)] += s));
    return out.map(words);
  };
  return [{ head: at === 1 ? cells(lines[0]) : at === 0 ? starts.map(() => []) : null, rows: body.map(cells) }];
}

/** Rows of cells as text, the first of them the head when `head`, each cell's words after `clean`. */
const gridFrom = (rows, head, clean) => {
  const all = rows.map((r) => r.map((c) => words(clean(c))));
  return all.length ? [head ? { head: all[0], rows: all.slice(1) } : { head: null, rows: all }] : [];
};
const pipeCells = (line) => line.trim().slice(1, -1).split(/(?<!\\)\|/);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const untag = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);

const READERS = {
  // | cells |, a | --- | row under the head; a | in a cell is \|.
  'readable Markdown': (o) => {
    const lines = o.split('\n').filter((l) => l.startsWith('|'));
    return gridFrom(lines.filter((_, i) => i !== 1).map(pipeCells), /^\|(?: *:?-+:? *\|)+$/.test(lines[1] ?? ''), (c) => c.replace(/\\\|/g, '|').replace(/<br>/g, ' '));
  },
  'plain text': readText,
  // Rows between \toprule and \bottomrule, cells parted by &, the head above \midrule.
  LaTeX: (o) => {
    const lines = o.split('\n');
    if (!lines.includes('\\toprule')) return [];
    const rows = lines.slice(lines.indexOf('\\toprule') + 1, lines.indexOf('\\bottomrule'));
    const head = rows.indexOf('\\midrule') === 1;
    return gridFrom(rows.filter((l) => l !== '\\midrule').map((l) => l.replace(/\s*\\\\$/, '').split(/(?<!\\)&/)), head, (c) => c.replace(/\\[A-Za-z]+/g, ' '));
  },
  // <tr> rows of <th> or <td> cells, the head a row of <th>.
  Confluence: (o) => {
    const rows = [...o.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, r]) => [...r.matchAll(/<(th|td)>([\s\S]*?)<\/\1>/g)]);
    return gridFrom(rows.map((r) => r.map((m) => m[2])), rows.length > 0 && rows[0].every((m) => m[1] === 'th'), untag);
  },
  // {| … |}: a cell a line, ! for a head cell and | for a body cell, |- between rows.
  wikitext: (o) => {
    const lines = o.split('\n');
    if (!lines.includes('{| class="wikitable"')) return [];
    const rows = [[]];
    let head = false;
    for (const l of lines.slice(lines.indexOf('{| class="wikitable"') + 1, lines.lastIndexOf('|}'))) {
      if (l === '|-') rows.push([]);
      else {
        if (l.startsWith('!') && rows.length === 1) head = true;
        rows.at(-1).push(l.slice(1).replace(/^ *style="[^"]*" \|/, ''));
      }
    }
    return gridFrom(rows.filter((r) => r.length), head, (c) => untag(c));
  },
  // .. list-table::, :header-rows: 1 for a head; each row a * of - cells.
  reStructuredText: (o) => {
    const rows = [];
    for (const l of o.split('\n')) {
      const m = /^ {3}(\* | {2})-(?: (.*))?$/.exec(l);
      if (!m) continue;
      if (m[1] === '* ') rows.push([]);
      rows.at(-1).push(m[2] ?? '');
    }
    return gridFrom(rows, /^ {3}:header-rows: 1$/m.test(o), (c) => c);
  },
  // | cells |, a |---+---| rule under the head; a | in a cell is \vert{}.
  Org: (o) => {
    const lines = o.split('\n').filter((l) => l.startsWith('|'));
    const rule = /^\|-+(?:\+-+)*\|$/;
    return gridFrom(lines.filter((l) => !rule.test(l)).map(pipeCells), rule.test(lines[1] ?? ''), (c) => c.replace(/\\vert\{\}/g, '|'));
  },
  // |=== … |===: a row a line, each cell after a |, options="header" for a head; a | in a cell is \|.
  AsciiDoc: (o) => {
    const lines = o.split('\n');
    const open = lines.indexOf('|===');
    if (open < 0) return [];
    const rows = lines.slice(open + 1, lines.indexOf('|===', open + 1)).filter((l) => l !== '');
    return gridFrom(rows.map((l) => l.split(/(?<!\\)\|/).slice(1)), /options="header"/.test(lines[open - 1] ?? ''), (c) => c.replace(/\{empty\}/g, '').replace(/\\\|/g, '|'));
  },
};

/** The grid a writer's output reads back as, or null when it holds no table. */
function writtenGrid(writer, table) {
  const grids = READERS[writer.name](writer.write([table]).output);
  if (grids.length > 1) return 'two';
  return grids.length ? marked(grids[0]) : null;
}

/** What of the grid a writer lost: 'rows', 'columns', 'head' or 'cells' (a cell's words not at its place). */
function differences(want, got) {
  if (want === null || got === null || got === 'two') return want === got ? [] : ['rows'];
  const out = new Set();
  if (!want.head !== !got.head) out.add('head');
  const all = (g) => [...(g.head ? [g.head] : []), ...g.rows];
  const [w, g] = [all(want), all(got)];
  if (w.length !== g.length) return [...out, 'rows'];
  w.forEach((row, i) => {
    if (row.length !== g[i].length) return out.add('columns');
    row.forEach((cell, j) => {
      const have = new Set(g[i][j]);
      if (cell.some((x) => !have.has(x)) || (!cell.length && g[i][j].length)) out.add('cells');
    });
  });
  return [...out];
}

const t = (value) => [{ type: 'text', value }];
const rowOf = (...cells) => cells.map((c) => (c === '' ? '' : t(c)));
// Head and two rows, four columns: an empty cell mid-row and at a row's end, a pipe in a cell, a wide CJK cell.
const THREE_BY_FOUR = { type: 'table', head: rowOf('Name', 'Kind', 'Note', 'Size'), rows: [rowOf('alpha', '', 'a | b', '3'), rowOf('日本語の長いセル', 'beta', 'x', '')] };
const OWN = {
  'an empty cell': { type: 'table', head: rowOf('A', 'B', 'C'), rows: [rowOf('', 'b', ''), rowOf('d', '', 'f')] },
  'a cell holding a pipe': { type: 'table', head: rowOf('Pipe', 'Other'), rows: [rowOf('| leading', 'x'), rowOf('a|b', 'y')] },
  'a wide CJK cell': { type: 'table', head: rowOf('語', 'Latin'), rows: [rowOf('日本語の長いセル', 'after'), rowOf('한국어', 'wide')] },
  'a 12-column table': { type: 'table', rows: [1, 2].map((r) => rowOf(...Array.from({ length: 12 }, (_, c) => `r${r}c${c + 1}`))) },
  'a 3x4 table': THREE_BY_FOUR,
};

/** Every table of every shared case and golden that validates, and those above, as { where, table }, each once. */
async function sharedTables() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, table] of Object.entries(OWN)) docs.push([`this test: ${name}`, [table]]);
  const found = [];
  const walk = (x, where) => {
    if (Array.isArray(x)) x.forEach((y) => walk(y, where));
    else if (isMap(x)) {
      if (x.type === 'table') found.push({ where, table: x });
      Object.values(x).forEach((y) => walk(y, where));
    }
  };
  for (const [where, blocks] of docs) walk(blocks, where);
  const seen = new Set();
  return found.filter(({ table }) => !seen.has(JSON.stringify(table)) && seen.add(JSON.stringify(table)));
}

test('the text writers with table forms keep the rows, columns, head row and cell places of every table, or a listed row excuses it', async () => {
  const writers = NAMES.map((name) => WRITERS.find((w) => w.name === name));
  assert.deepEqual(NAMES.filter((_, i) => !writers[i]), [], 'a writer this test reads is gone from the registry');
  const tables = await sharedTables();
  assert.ok(tables.length >= 30, `${tables.length} tables`);
  const used = new Set();
  const wrong = [];
  let plain = 0;
  let grids = 0;
  for (const { where, table } of tables) {
    const want = gridOf(table);
    if (want === undefined) {
      plain++;
      continue;
    }
    if (want) grids++;
    for (const writer of writers) {
      for (const what of differences(want, writtenGrid(writer, table))) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the table at ${where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} tables lose their grid`);
  // No skip-pass (Z8): most tables are grids, and the plain-text form still has a table to excuse.
  assert.ok(grids >= 20, `${grids} tables with a grid`);
  assert.ok(plain > 0, `no table is in the plain-text form (${PLAIN_FORM}): drop that rule`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no table needs: take them out');
});

test('a 3x4 table with an empty cell, a pipe in a cell and a head row comes back with the same grid from each text writer', () => {
  const want = { head: [['Name'], ['Kind'], ['Note'], ['Size']], rows: [[['alpha'], [], ['a', 'b'], ['3']], [['日本語の長いセル'], ['beta'], ['x'], []]] };
  assert.deepEqual(gridOf(THREE_BY_FOUR), want);
  for (const name of NAMES) assert.deepEqual(writtenGrid(WRITERS.find((w) => w.name === name), THREE_BY_FOUR), want, name);
});

test('a keyed table with a text column writes each row object\'s cell by its key in every text writer', () => {
  const keyed = { type: 'table', columns: [{ key: 'k', text: 'K' }, { key: 'v', text: 'V' }], rows: [{ k: 'one', v: 2 }] };
  for (const name of NAMES) assert.deepEqual(writtenGrid(WRITERS.find((w) => w.name === name), keyed), { head: [['K'], ['V']], rows: [[['one'], ['2']]] }, name);
});
