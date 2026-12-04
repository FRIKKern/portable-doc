// Every writer writes a doc with nothing in it. The shared cases all have words, so no other test asks
// what a writer does with none: an HTML page with an unclosed body, LaTeX with no document body, a
// docx with no paragraph (Word repairs it) or Markdown with a lone list marker would all pass them.
// Each writer in the registry (scripts/lib/writers.mjs), and each render format outside it
// (packages/cli/formats.js), writes every case below. Each must not throw and must parse as its
// format where writers-parse.test.mjs reads one (its `keeps.parse` row). A block with nothing to say
// (an empty paragraph, list, table, code block or heading) writes exactly what the empty doc writes:
// no markup for it at all. No case leaves an empty list, table or heading element, a lone list
// marker, or a table row with no columns. A list of one empty item keeps its marker: it is an item,
// and the list tests count items. EXCUSED holds each difference with why, and only shrinks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// parse5 is the HTML parser inside jsdom, the repo's HTML reader; its onParseError is its strict mode.
import { parse, parseFragment } from 'parse5';
import { WRITERS, declared } from '../../scripts/lib/writers.mjs';
import { FORMATS, formatRow } from '../cli/formats.js';
import { parseXml } from '../cli/xml-read.js';
import { unzip } from '../cli/zip.js';

const text = (value) => ({ type: 'text', value });
/** Blocks with nothing to say: each writes what the empty doc writes. */
const SILENT = {
  'one empty paragraph': [{ type: 'paragraph', content: [] }],
  'an empty list': [{ type: 'list', ordered: false, items: [] }],
  'a table with no rows': [{ type: 'table', head: [], rows: [] }],
  'an empty code block': [{ type: 'code', lang: '', value: '' }],
  'a heading with no words': [{ type: 'heading', level: 2, content: [] }],
};
/** Docs that write something, held only to parse and to leave no stray markup. */
const CASES = {
  'no blocks': [],
  'a title only': [{ type: 'heading', level: 1, content: [text('Title')] }],
  'a list of one empty item': [{ type: 'list', ordered: false, items: [[]] }],
  'a table of empty cells': [{ type: 'table', head: [[], []], rows: [[[], []]] }],
  'a callout with no body': [{ type: 'callout', tone: 'info', content: [] }],
  ...SILENT,
};

const covered = new Set(WRITERS.map((w) => `${w.package} ${w.export}`));
const RENDER_AS = { email: 'html', docx: 'zip', odt: 'zip', pptx: 'zip', ipynb: 'json', 'slack-blocks': 'json' };
/** Every writer as { name, as, write(blocks) gives a string or bytes }: the registry's, then each render format it does not run. */
const ALL = [
  ...WRITERS.map((w) => ({ name: w.name, as: declared('parse', 'parse')[w.name]?.as ?? null, write: (blocks) => w.write(blocks).output })),
  ...FORMATS.filter((row) => !covered.has(row.writer) && row.write).map((row) => ({
    name: `render ${row.name}`,
    as: RENDER_AS[row.name] ?? null,
    write: (blocks) => {
      const value = row.write({ blocks });
      return row.binary ? Buffer.from(value.data) : row.print ? row.print(value) : value;
    },
  })),
];

const rows = (writer, cases, why) => cases.map((c) => [writer, c, why]);
const ROUND_TRIP = 'round-trip Markdown keeps a block it cannot say whole in a portabledoc fence, so import reads the same blocks back';
const EDITOR_SOURCE = "the editor's source keeps every block, empty ones too, so the editor reopens the doc as it was";
const REACT = "@portable-doc/react draws the block's element with nothing in it (<ul></ul>, an empty <tbody>, <h2></h2>); it follows Barkpark's renderer, so the change starts there";
/**
 * [writer, case, why]: a writer whose output for the case differs from what this test asks. The list
 * only shrinks: a row no output needs fails.
 */
export const EXCUSED = [
  ...rows('round-trip Markdown', Object.keys(SILENT), ROUND_TRIP),
  ...rows('editor source', Object.keys(SILENT), EDITOR_SOURCE),
  ...['HTML', 'HTML page', 'HTML with field and embed blocks'].flatMap((w) => rows(w, ['an empty list', 'a table with no rows', 'a heading with no words'], REACT)),
  ['editor export', 'a table with no rows', "the editor's Markdown export writes every table as a note that tables are left out"],
  ['readable Markdown', 'an empty code block', 'an empty fence is the code block itself, and import reads it back as the empty code block'],
  ...rows('render pptx', Object.keys(SILENT), 'a doc with any block opens one slide, its title empty here; an empty doc has none'),
  ['render ipynb', 'an empty code block', "its Markdown cell is readable Markdown's, and that writes the empty fence"],
];

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const HTML_TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|textarea|title)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

/** Why `out` does not parse as `as`, or null. */
function problem(as, out) {
  if (as === 'html') {
    const errors = [];
    (/^\s*<!doctype/i.test(out) ? parse : parseFragment)(out, { onParseError: (e) => errors.push(e) });
    if (errors.length) return errors[0].code;
    const open = [];
    for (const [, , close, tag, attrs] of out.matchAll(HTML_TOKEN)) {
      if (!tag) continue;
      const name = tag.toLowerCase();
      if (!close) {
        if (!VOID.has(name) && !/\/\s*$/.test(attrs)) open.push(name);
      } else if (open.pop() !== name) return `</${name}> closes another element`;
    }
    return open.length ? `<${open.at(-1)}> is never closed` : null;
  }
  try {
    if (as === 'xml') parseXml(out);
    else if (as === 'xml fragment') parseXml(`<fragment>${out}</fragment>`);
    else if (as === 'zip') for (const e of unzip(out).filter((e) => /\.(?:xml|rels)$/.test(e.name))) parseXml(e.data.toString('utf8'));
    else if (as === 'json') JSON.parse(out);
    else if (as === 'jsonl') out.split('\n').filter(Boolean).forEach((line) => JSON.parse(line));
    else if (as === 'rtf') {
      if (!out.startsWith('{\\rtf1')) return 'no {\\rtf1 at the start';
      const braces = out.replace(/\\[\\{}]/g, '').replace(/[^{}]/g, '');
      let depth = 0;
      for (const b of braces) if ((depth += b === '{' ? 1 : -1) < 0) return 'a } closes no group';
      if (depth) return 'a group is never closed';
    }
    return null;
  } catch (e) {
    return e.message;
  }
}

/**
 * Markup a writer adds for nothing: [what, pattern, the cases where that text is the format's own].
 * An empty item keeps its marker, and an empty cell is a lone - in an rST list-table and a lone | in wikitext.
 */
const STRAY = [
  ['an empty list, table or heading element', /<(ul|ol|table|thead|tbody|tr|h[1-6])\b[^>]*>\s*<\/\1>/, []],
  ['a lone list marker', /^[ \t]*(?:[-*+\u2022]|#+|\d+[.)])[ \t]*$/m, ['a list of one empty item', 'a table of empty cells']],
  ['a table row with no columns', /^[ \t]*\|[ \t]*\|?[ \t]*$/m, ['a table of empty cells']],
];
/** What a reader is shown of `out`: a zip's document, content or slide parts, else the output as it is. */
const readable = (out) =>
  typeof out === 'string' ? out : unzip(out).filter((e) => /^(?:word\/document|content|ppt\/slides\/slide\d+)\.xml$/.test(e.name)).map((e) => e.data.toString('utf8')).join('\n');

/** Each writer's output for each case, or `threw <message>`: { [writer]: { [case]: output } }. */
const OUT = Object.fromEntries(
  ALL.map((w) => [
    w.name,
    Object.fromEntries(
      Object.entries(CASES).map(([c, blocks]) => {
        try {
          return [c, w.write(blocks)];
        } catch (error) {
          return [c, `threw ${error.message}`];
        }
      }),
    ),
  ]),
);

/** What is wrong with `writer`'s output for case `c`, or null. */
function wrong(writer, c) {
  const out = OUT[writer.name][c];
  if (typeof out === 'string' && out.startsWith('threw ')) return out;
  if (typeof out !== 'string' && !Buffer.isBuffer(out)) return `wrote ${typeof out}, not text or bytes`;
  const why = writer.as && problem(writer.as, out);
  if (why) return `does not parse as ${writer.as}: ${why}`;
  if (Object.hasOwn(SILENT, c) && readable(out) !== readable(OUT[writer.name]['no blocks'])) return `writes more than the empty doc: ${JSON.stringify(readable(out).slice(0, 120))}`;
  const stray = STRAY.find(([, re, own]) => !own.includes(c) && re.test(readable(out)));
  return stray ? `${stray[0]}: ${JSON.stringify(readable(out).slice(0, 120))}` : null;
}

test('every writer writes an empty doc and each empty block as valid, minimal output', () => {
  assert.ok(ALL.length > 30, `${ALL.length} writers`);
  const failed = [];
  const used = new Set();
  for (const writer of ALL) {
    for (const c of Object.keys(CASES)) {
      const why = wrong(writer, c);
      if (!why) continue;
      const row = EXCUSED.find(([w, k]) => w === writer.name && k === c);
      if (row) used.add(row);
      else failed.push(`${writer.name} on ${c}: ${why}`);
    }
  }
  assert.deepEqual(failed, []);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, c]) => `${w} on ${c}`), [], 'excused rows no output needs: take them out');
  for (const [w, c, why] of EXCUSED) assert.ok(Object.hasOwn(CASES, c) && why.trim().split(/\s+/).length >= 3, `${w} on ${c}: an excused row names a case and says why`);
});

test('the checks fail stray markup and broken output', () => {
  for (const bad of ['<ul></ul>', '<h2 id="x"> </h2>', '-\n', '1.\n', '#\n', '|\n', '||\n']) assert.ok(STRAY.some(([, re]) => re.test(bad)), bad);
  for (const good of ['- item\n', '| | |\n| --- | --- |\n', '| --- |\n', '<ul><li></li></ul>', '---\n']) assert.ok(!STRAY.some(([, re]) => re.test(good)), good);
  for (const [as, bad] of [['html', '<ul><li>a</ul>'], ['html', '<body>'], ['xml', '<a><b></a>'], ['rtf', '{\\rtf1 {'], ['json', '{']]) assert.ok(problem(as, bad), `${as}: ${bad}`);
});

test('standalone LaTeX has a document body for an empty doc and each empty block', () => {
  const latex = formatRow('latex');
  const empty = latex.write({ blocks: [] }, {});
  assert.match(empty, /\\begin\{document\}\n\\end\{document\}\n$/);
  for (const [c, blocks] of Object.entries(CASES)) {
    const out = latex.write({ blocks }, {});
    assert.equal(out.split('\\begin{document}').length, 2, c);
    assert.match(out, /\\begin\{document\}[\s\S]*\\end\{document\}\n$/, c);
    if (Object.hasOwn(SILENT, c)) assert.equal(out, empty, c);
  }
});

test('a docx of an empty doc opens with one paragraph, and every case has at least one', () => {
  const body = (blocks) => {
    const xml = unzip(Buffer.from(formatRow('docx').write({ blocks }).data)).find((e) => e.name === 'word/document.xml').data.toString('utf8');
    return /<w:body>([\s\S]*)<w:sectPr>/.exec(xml)[1];
  };
  assert.equal(body([]), '<w:p/>');
  for (const [c, blocks] of Object.entries(CASES)) assert.match(body(blocks), /<w:p[\s/>]/, c);
});
