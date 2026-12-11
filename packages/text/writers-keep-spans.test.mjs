// Every writer keeps a table's merged cells where its format can, and spreads them where it cannot.
// A table's spans ([{ row, col, colspan, rowspan }] over its body rows) merge cells in the renderer;
// each table with spans in the shared cases (fixtures/) and the goldens, and the hard ones here, is
// written alone by every writer in the registry and by Word. A writer whose format can merge cells
// is read back for them: each cell at its row and column, how many rows and columns it covers, and
// its words, as the HTML renderer places them. One whose format cannot must spread them, as Markdown
// does (html_table_spans_spread): what it writes is what it writes for the table with the spans
// taken out and each covered cell emptied, the words once and no row shifted. A writer that carries
// the blocks must read the table back whole. And no writer shows the words of a cell a span covers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { SHARED_ORIGIN_LIMIT } from '../../scripts/lib/limit-goldens.mjs';
import { WRITERS, excusedOf, readOf } from '../../scripts/lib/writers.mjs';
import { toDocx } from '../cli/docx.js';
import { unzip } from '../cli/zip.js';
import { toEmailHtml } from './index.js';
import { isMap } from './util.js';

const words = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const untag = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e]);
/** A placed cell as one line: "row,col rowsxcols words"; null for an empty cell that merges nothing. */
const placed = (r, c, rs, cs, w) => (w.length || rs > 1 || cs > 1 ? `${r},${c} ${rs}x${cs} ${w.join(' ')}`.trim() : null);

/** HTML's cells (Confluence storage and MJML are HTML too), each placed where a browser lays it: past the cells a rowspan above holds. */
function htmlCells(html) {
  const taken = new Set();
  const out = [];
  [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].forEach(([, row], r) => {
    let c = 0;
    for (const [, , attrs, inner] of row.matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
      while (taken.has(`${r},${c}`)) c++;
      const [rs, cs] = ['rowspan', 'colspan'].map((a) => Number(new RegExp(`\\b${a}="(\\d+)"`).exec(attrs)?.[1] ?? 1));
      for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) taken.add(`${i},${j}`);
      out.push(placed(r, c, rs, cs, words(untag(inner))));
      c += cs;
    }
  });
  return out.filter(Boolean);
}

/** Word's cells: each <w:tc> spans gridSpan columns; one with a bare vMerge continues the cell above it, which then covers one more row. */
function docxCells(xml) {
  const open = new Map(); // column → the cell a vMerge there continues
  const out = [];
  [...xml.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].forEach(([, row], r) => {
    let c = 0;
    for (const [, tc] of row.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)) {
      const cs = Number(/<w:gridSpan w:val="(\d+)"\/>/.exec(tc)?.[1] ?? 1);
      const merge = /<w:vMerge(?: w:val="(\w+)")?\/>/.exec(tc);
      if (merge && merge[1] !== 'restart' && open.has(c)) open.get(c).rs++;
      else {
        const cell = { r, c, rs: 1, cs, w: words(untag([...tc.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' '))) };
        out.push(cell);
        if (merge) open.set(c, cell);
        else open.delete(c);
      }
      c += cs;
    }
  });
  return out.map(({ r, c, rs, cs, w }) => placed(r, c, rs, cs, w)).filter(Boolean);
}

const docxXml = (blocks) => unzip(toDocx({ blocks }, { files: false }).data).find((e) => e.name === 'word/document.xml').data.toString('utf8');
// A writer whose file says this test does not read it (keeps['spans'].unread, with why) is left out.
const ALL = [
  ...readOf('spans'),
  { name: 'Word', write: (blocks) => ({ output: docxXml(blocks) }) },
  { name: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
];
// A writer whose format can merge cells, and how its output reads back as placed cells; null where
// no reader is written yet, since the writer writes no merged cells.
const MERGES = {
  ...Object.fromEntries(['HTML', 'HTML page', 'HTML with field and embed blocks', 'reveal.js', 'MJML', 'email', 'Confluence'].map((w) => [w, htmlCells])),
  Word: docxCells,
  ...Object.fromEntries(['LaTeX', 'AsciiDoc', 'DocBook', 'DITA', 'wikitext', 'Typst', 'Textile', 'RTF'].map((w) => [w, null])),
};
// Writers whose format cannot merge cells, each with why: they must spread them.
const SPREADS = {
  'readable Markdown': 'a GFM table has no merged cells',
  'editor export': 'a GFM table has no merged cells',
  'plain text': 'aligned columns of text',
  'search chunks': "plain text, a search index's",
  'man page': 'its tables are the plain-text form; the man writer writes no tbl',
  reStructuredText: 'the list-table it writes has no merged cells',
  Org: 'an Org table has no merged cells',
  Jira: 'a Jira table has no merged cells',
  BBCode: "phpBB's BBCode has no tables",
  OPML: 'an outline has no tables',
  SSML: 'speech says a table, it draws none',
  'Slack messages': 'a table is aligned text in a code fence',
  'Discord messages': 'a table is aligned text in a code fence',
};
// Writers that carry the blocks as data: the table reads back whole, spans and all.
const CARRIES = ['round-trip Markdown', 'editor source'];
// What a writer may lose, each with why: [writer, 'merged' | 'spread' | 'words' | 'carried', why].
// 'merged': its cells read back otherwise than the renderer's; 'spread': it writes otherwise than
// for the spread table; 'words': it shows a covered cell's words. This list only shrinks: each row
// must excuse a table in this run.
// Each writer's own, from its file: keeps['spans'].excused in its file's keeps.
const EXCUSED = [...excusedOf('spans'), ['email', 'words', 'toEmailHtml reads no spans: a covered cell is written too'], ['email', 'merged', 'toEmailHtml reads no spans: no colspan or rowspan']];

const sharedOriginPath = `goldens/limits/${SHARED_ORIGIN_LIMIT}.golden.json`;
const sharedOriginGolden = JSON.parse(fs.readFileSync(new URL(`../../${sharedOriginPath}`, import.meta.url), 'utf8'));

/** A table's body rows of cells and the index in `rows` where the body starts, as the writers find them. */
function bodyOf(b) {
  const rows = Array.isArray(b.rows) ? b.rows : [];
  const first = !(Array.isArray(b.head) && b.head.length) && isMap(rows[0]) && (rows[0].header || (Array.isArray(rows[0].cells) && rows[0].cells.every((x) => isMap(x) && !!x.header))) ? 1 : 0;
  return { at: first, cells: rows.slice(first).map((r) => (isMap(r) && Array.isArray(r.cells) ? r.cells : Array.isArray(r) ? r : [])) };
}
const int = (v, min) => {
  const n = typeof v === 'string' && /^[+-]?\d+$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= min ? n : null;
};
/** The cells the renderer's spans cover, as "r,c" keys over the body rows: each clamped to the table, in order while they fit. */
function covered(b) {
  const lens = bodyOf(b).cells.map((r) => r.length);
  let left = lens.reduce((n, l) => n + l, 0);
  const out = new Set();
  for (const s of (Array.isArray(b.spans) ? b.spans : []).filter(isMap)) {
    const [r0, c0] = [int(s.row, 0), int(s.col, 0)];
    if (r0 === null || c0 === null || r0 >= lens.length || c0 >= (lens[0] ?? 0) || c0 >= lens[r0]) continue;
    const [rs, cs] = [Math.min(int(s.rowspan, 1) ?? 1, lens.length - r0), Math.min(int(s.colspan, 1) ?? 1, lens[0] - c0)];
    if (rs === 1 && cs === 1) continue;
    let cells = 0;
    for (let r = r0; r < r0 + rs; r++) cells += Math.max(Math.min(c0 + cs, lens[r]) - c0, 0);
    if (Math.max(cells, rs) > left) break;
    left -= Math.max(cells, rs);
    for (let r = r0; r < r0 + rs; r++) for (let c = c0; c < Math.min(c0 + cs, lens[r]); c++) if (r !== r0 || c !== c0) out.add(`${r},${c}`);
  }
  return out;
}
/** The table with each covered cell emptied; `spans: false` takes the spans out too. */
function emptied(b, hide, { spans = true } = {}) {
  const { at } = bodyOf(b);
  const rows = (Array.isArray(b.rows) ? b.rows : []).map((row, i) => {
    const cells = isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : null;
    if (i < at || !cells) return row;
    const out = cells.map((x, j) => (hide.has(`${i - at},${j}`) ? '' : x));
    return Array.isArray(row) ? out : { ...row, cells: out };
  });
  const { spans: _, ...rest } = b;
  return spans ? { ...b, rows } : { ...rest, rows };
}

/** What `writer` loses of `table`'s merged cells: 'merged', 'spread', 'words' or 'carried'. */
function losses(writer, table, want, hide) {
  const { output, readBack } = writer.write([table]);
  if (CARRIES.includes(writer.name)) return JSON.stringify(readBack) === JSON.stringify([table]) ? [] : ['carried'];
  const out = [];
  if (output !== writer.write([emptied(table, hide)]).output) out.push('words');
  if (Object.hasOwn(SPREADS, writer.name)) {
    if (output !== writer.write([emptied(table, hide, { spans: false })]).output) out.push('spread');
  } else {
    const read = MERGES[writer.name];
    if (read === null ? hide.size > 0 : JSON.stringify(read(output)) !== JSON.stringify(want)) out.push('merged');
  }
  return out;
}

const t = (value) => [{ type: 'text', value }];
const rowOf = (...cells) => cells.map((c) => (c === '' ? '' : t(c)));
const OWN = {
  'a colspan 3 over the first row': { type: 'table', head: rowOf('H1', 'H2', 'H3'), rows: [rowOf('wide', 'hid1', 'hid2'), rowOf('b1', 'b2', 'b3')], spans: [{ row: 0, col: 0, colspan: 3 }] },
  'a rowspan 2 in the first column': { type: 'table', head: rowOf('H1', 'H2'), rows: [rowOf('tall', 'x1'), rowOf('hid3', 'x2'), rowOf('y1', 'y2')], spans: [{ row: 0, col: 0, rowspan: 2 }] },
  'colspan 2 and rowspan 2 in one cell': { type: 'table', rows: [rowOf('big', 'hid4', 'c1'), rowOf('hid5', 'hid6', 'c2'), rowOf('d1', 'd2', 'd3')], spans: [{ row: 0, col: 0, colspan: 2, rowspan: 2 }] },
  'spans at the last column': { type: 'table', rows: [rowOf('a1', 'end', 'hid7'), rowOf('b1', 'b2', 'down'), rowOf('c1', 'c2', 'hid8')], spans: [{ row: 0, col: 1, colspan: 2 }, { row: 1, col: 2, rowspan: 2 }] },
  'a span of 1,000,000 columns and rows': { type: 'table', rows: [rowOf('p', 'huge', 'hid9'), rowOf('q', 'hid10', 'hid11')], spans: [{ row: 0, col: 1, colspan: 1_000_000, rowspan: 1_000_000 }] },
};

/** Every table with spans of every shared case and golden that validates, and those above, as { where, table }. */
async function spannedTables() {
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
      if (x.type === 'table' && Array.isArray(x.spans) && x.spans.length) found.push({ where, table: x });
      Object.values(x).forEach((y) => walk(y, where));
    }
  };
  for (const [where, blocks] of docs) walk(blocks, where);
  return found;
}

test('every writer keeps a table\'s merged cells where its format can and spreads them where it cannot, or a listed row excuses it', async () => {
  assert.deepEqual(ALL.map((w) => w.name).filter((n) => !Object.hasOwn(MERGES, n) && !Object.hasOwn(SPREADS, n) && !CARRIES.includes(n)), [], 'a writer this test does not hold: add it to MERGES, SPREADS or CARRIES');
  const tables = await spannedTables();
  const used = new Set();
  const wrong = [];
  let merging = 0;
  for (const { where, table } of tables) {
    const hide = covered(table);
    if (hide.size) merging++;
    const want = htmlCells(renderPortableDocument([table]));
    // React keeps only the first span at a shared origin. The other writers
    // still match the synced fixture for that input.
    const sharedOrigin = where === sharedOriginPath;
    const reactHide = sharedOrigin ? covered({ ...table, spans: table.spans.slice(0, 1) }) : hide;
    const legacyWant = sharedOrigin ? htmlCells(sharedOriginGolden.expectedHtml) : want;
    for (const writer of ALL) {
      const isReact = writer.package === '@portable-doc/react';
      for (const what of losses(writer, table, isReact ? want : legacyWant, isReact ? reactHide : hide)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} ${what}: the table at ${where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} losses`);
  // No skip-pass: the goldens and this test's own tables merge cells.
  assert.ok(merging >= 6, `${merging} tables merge cells`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no table needs: take them out');
});

test('HTML and Word merge a colspan 3 over the first row and a rowspan 2 in the first column, as the renderer places them', () => {
  const want = {
    'a colspan 3 over the first row': ['0,0 1x1 H1', '0,1 1x1 H2', '0,2 1x1 H3', '1,0 1x3 wide', '2,0 1x1 b1', '2,1 1x1 b2', '2,2 1x1 b3'],
    'a rowspan 2 in the first column': ['0,0 1x1 H1', '0,1 1x1 H2', '1,0 2x1 tall', '1,1 1x1 x1', '2,1 1x1 x2', '3,0 1x1 y1', '3,1 1x1 y2'],
    'colspan 2 and rowspan 2 in one cell': ['0,0 2x2 big', '0,2 1x1 c1', '1,2 1x1 c2', '2,0 1x1 d1', '2,1 1x1 d2', '2,2 1x1 d3'],
    'spans at the last column': ['0,0 1x1 a1', '0,1 1x2 end', '1,0 1x1 b1', '1,1 1x1 b2', '1,2 2x1 down', '2,0 1x1 c1', '2,1 1x1 c2'],
  };
  for (const [name, cells] of Object.entries(want)) {
    assert.deepEqual(htmlCells(renderPortableDocument([OWN[name]])), cells, `HTML: ${name}`);
    assert.deepEqual(docxCells(docxXml([OWN[name]])), cells, `Word: ${name}`);
  }
});

test('Markdown and plain text spread a colspan 3 and a rowspan 2 with the words once and no row shifted', () => {
  const md = WRITERS.find((w) => w.name === 'readable Markdown').write([OWN['a colspan 3 over the first row']]).output;
  assert.match(md, /^\| wide \| +\| +\|$/m);
  assert.doesNotMatch(md, /hid/);
  const text = WRITERS.find((w) => w.name === 'plain text').write([OWN['a rowspan 2 in the first column']]).output.split('\n');
  assert.deepEqual(text.map((l) => l.indexOf('x2')).filter((i) => i >= 0), [text.find((l) => l.includes('x1')).indexOf('x1')], 'x2 stays in the column of x1');
  assert.doesNotMatch(text.join('\n'), /hid/);
});

test('a span of 1,000,000 columns and rows is clamped to the table: no writer grows its output for it', () => {
  const huge = OWN['a span of 1,000,000 columns and rows'];
  assert.deepEqual(htmlCells(renderPortableDocument([huge])), ['0,0 1x1 p', '0,1 2x2 huge', '1,0 1x1 q']);
  assert.deepEqual(docxCells(docxXml([huge])), ['0,0 1x1 p', '0,1 2x2 huge', '1,0 1x1 q']);
  const { spans: _, ...plain } = huge;
  for (const writer of ALL) {
    const [a, b] = [huge, plain].map((x) => JSON.stringify(writer.write([x]).output).length);
    assert.ok(a < 2 * b + 2000, `${writer.name}: ${a} characters for the span, ${b} without`);
  }
});
