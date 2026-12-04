// Every writer handles a doc with nothing in it. The shared cases all have words, so no other test
// asks what a writer does with no blocks, an empty paragraph, list, table, code block, callout or
// heading. Each writer in the registry (scripts/lib/writers.mjs), each render format it does not run
// (packages/cli/formats.js) and the LaTeX article writes each doc of scripts/lib/empty-docs.mjs. Then:
// it does not throw; an empty block writes the same as a doc with no blocks; no output has a bare
// list marker or an empty list element; and a format that must hold something holds its least valid
// form: a LaTeX article a document body, Word a paragraph, an HTML page a body. Whether each output
// parses as its format is the parse test's (packages/text/writers-parse.test.mjs), which reads these
// docs too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_DOCS } from '../../scripts/lib/empty-docs.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { FORMATS } from '../cli/formats.js';
import { unzip } from '../cli/zip.js';
import { toLatex } from './index.js';

const covered = new Set(WRITERS.map((w) => `${w.package} ${w.export}`));
/** Every writer as { name, write(doc) gives a string, bytes or null where render writes it itself }. */
const ALL = [
  ...WRITERS.map((w) => ({ name: w.name, write: (doc) => w.write(doc).output })),
  ...FORMATS.filter((row) => !covered.has(row.writer)).map((row) => ({
    name: `render ${row.name}`,
    write: (doc) => {
      if (!row.write) return null;
      const value = row.write(Array.isArray(doc) ? { blocks: doc } : doc);
      return row.binary ? Buffer.from(value.data) : row.print ? row.print(value) : value;
    },
  })),
  // The registry's LaTeX is a body alone; render --format latex writes the whole article.
  { name: 'LaTeX article', write: (doc) => toLatex(doc) },
];

const part = (zip, name) => unzip(zip).find((e) => e.name === name)?.data.toString('utf8') ?? '';
/** What a writer must write even for an empty doc: [why it is missing, or null]. */
const LEAST = {
  'LaTeX article': (out) => (/\\begin\{document\}[\s\S]*\\end\{document\}\s*$/.test(out) ? null : 'no \\begin{document} ... \\end{document} body'),
  'render docx': (zip) => (/<w:body>[\s\S]*<w:p\b[\s\S]*<\/w:body>/.test(part(zip, 'word/document.xml')) ? null : 'word/document.xml has no paragraph, which Word repairs'),
  'HTML page': (out) => (/<body>[\s\S]*<\/body>/.test(out) ? null : 'no <body> ... </body>'),
};

// A line that is only a list marker (Markdown, Org, Typst, Jira, Textile, wikitext, reST, BBCode, LaTeX, chat), and a list element with no item.
const BARE_MARKER = /^[ \t]*(?:[-*+•#]|\d+[.)]|\[\*\]|\\item)[ \t]*$/m;
const EMPTY_LIST = /<(ul|ol|itemizedlist|orderedlist)\b[^>]*>\s*<\/\1>/;

/** What is wrong with `out`, `writer`'s output for `c`, beside `none`, its output for no blocks: [why]. */
function wrongs(writer, c, out, none) {
  const found = [];
  const same = Buffer.isBuffer(out) ? Buffer.isBuffer(none) && out.equals(none) : out === none;
  if (c.empty && !same) found.push('writes more than a doc with no blocks');
  if (typeof out === 'string' && BARE_MARKER.test(out)) found.push(`a bare list marker: ${JSON.stringify(BARE_MARKER.exec(out)[0])}`);
  if (typeof out === 'string' && EMPTY_LIST.test(out)) found.push(`an empty list element: ${EMPTY_LIST.exec(out)[0]}`);
  const blocks = Array.isArray(c.doc) ? c.doc : c.doc.blocks;
  if (!blocks.length && LEAST[writer.name]) found.push(LEAST[writer.name](out));
  return found.filter(Boolean);
}

const ONE_ITEM = 'a list of one empty item';
const ITEM = 'an item with nothing in it is still written, as its marker or element alone; left for a fix of its own';
const KEEPS = 'it keeps every block so it reads back as the same blocks: an empty one is written as data';
const EMPTIES = ['an empty paragraph', 'an empty list', ONE_ITEM, 'a table with no rows', 'an empty code block', 'a heading with no words'];
/**
 * [writer, cases, why]: a writer that writes more than nothing for these cases. The list only
 * shrinks: a row whose cases all pass fails.
 */
export const EXCUSED = [
  ...['plain text', 'LaTeX', 'Confluence', 'man page', 'wikitext', 'Org', 'AsciiDoc', 'DocBook', 'OPML', 'Jira', 'Typst', 'DITA', 'Textile', 'BBCode', 'RTF', 'MJML', 'reveal.js', 'Slack messages', 'Discord messages', 'search chunks', 'render email', 'render odt', 'render slack-blocks', 'LaTeX article'].map((w) => [w, [ONE_ITEM], ITEM]),
  ['readable Markdown', [ONE_ITEM, 'an empty code block'], `${ITEM}; an empty code block is written as an empty fence`],
  ['reStructuredText', [ONE_ITEM, 'a table of empty cells'], `${ITEM}; an empty cell of a list-table is a bare - by its grammar`],
  ['render ipynb', [ONE_ITEM, 'an empty code block'], `${ITEM}; an empty code block is an empty code cell, one a reader can fill and run`],
  ['render docx', [ONE_ITEM, 'an empty list'], `${ITEM}; an empty list still adds its numbering to word/numbering.xml, word/document.xml is the same`],
  ['round-trip Markdown', EMPTIES, KEEPS],
  ['editor source', ['a title only', ...EMPTIES], `${KEEPS}; the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with a title`],
  ['editor export', [ONE_ITEM, 'a table with no rows'], "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it"],
  ...['HTML', 'HTML page', 'HTML with field and embed blocks'].map((w) => [w, ['an empty list', ONE_ITEM, 'a table with no rows', 'a heading with no words'], "@portable-doc/react renders an element for each block, empty or not; left for a fix of its own"]),
  ['render pptx', EMPTIES, 'each block opens a slide, so an empty one gives a slide with an empty title; a doc with no blocks has no slide'],
];

test('every writer writes every empty doc without throwing, adds nothing for an empty block and holds its least valid form', () => {
  assert.ok(ALL.length > 30, `${ALL.length} writers`);
  const wrong = [];
  const used = new Set();
  for (const writer of ALL) {
    const write = (c) => {
      try {
        return { out: writer.write(c.doc) };
      } catch (error) {
        return { threw: error.message };
      }
    };
    const none = write(EMPTY_DOCS[0]).out;
    for (const c of EMPTY_DOCS) {
      const { out, threw } = write(c);
      if (out === null) continue;
      const found = threw === undefined ? wrongs(writer, c, out, none) : [`threw ${threw}`];
      if (!found.length) continue;
      const row = EXCUSED.find(([w, cases]) => w === writer.name && cases.includes(c.name));
      if (row) used.add(`${row[0]} ${c.name}`);
      else wrong.push(`${writer.name} on ${c.name}: ${found.join('; ')}`);
    }
  }
  assert.deepEqual(wrong, [], `${wrong.length} empty docs written wrong`);
  const stale = EXCUSED.flatMap(([w, cases]) => cases.filter((c) => !used.has(`${w} ${c}`)).map((c) => `${w} on ${c}`));
  assert.deepEqual(stale, [], 'excused cases that now pass: take them out');
  for (const [w, cases, why] of EXCUSED) assert.ok(why?.trim() && cases.length, `${w}: an excused row names its cases and why`);
});

test('the checks fail what they guard', () => {
  const c = EMPTY_DOCS.find((x) => x.name === 'a list of one empty item');
  assert.deepEqual(wrongs({ name: 'x' }, c, '-\n', ''), ['writes more than a doc with no blocks', 'a bare list marker: "-"']);
  assert.match(wrongs({ name: 'x' }, { doc: [] }, '<ul></ul>', '<ul></ul>')[0], /empty list element/);
  assert.match(wrongs({ name: 'LaTeX article' }, EMPTY_DOCS[0], '\\documentclass{article}\n', '')[0], /document/);
  assert.deepEqual(wrongs({ name: 'x' }, c, '', ''), []);
});
