// Every writer handles nothing: a doc with no blocks, a title alone, and blocks with nothing in them
// (an empty paragraph, list, table, code block, callout and heading). The shared cases all have
// words, so this is the one place an empty doc is written. Each writer in the registry
// (scripts/lib/writers.mjs), with the LaTeX article and the Word file the CLI writes, writes each
// case without throwing, as output that parses as its format (HTML by parse5 with its tags
// balanced, XML with its tags balanced and no bare &, RTF as one {\rtf1 group, JSON lines line by
// line, LaTeX with its environments closed). A block with nothing in it adds nothing: the output
// is the writer's output for no blocks, so no <ul></ul>, no bare list marker and no table rule
// with no columns. A writer that carries blocks it cannot say as data (round-trip Markdown, the
// editor's source) keeps such a block instead, and its output reads back as that block. Markdown
// has no line that is a list marker alone and no table rule with no head of cells. A writer that must write something
// writes the format's least: LaTeX a document body, Word one paragraph.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse, parseFragment } from 'parse5';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toDocx } from '../cli/docx.js';
import { unzip } from '../cli/zip.js';
import { toLatex } from './index.js';

const t = (value) => [{ type: 'text', value }];
/** Each case: its blocks (or a doc), and whether it holds nothing to write. */
const CASES = {
  'no blocks': { blocks: [], nothing: true },
  'a title only': { blocks: { title: 'Notes', blocks: [] } },
  'one empty paragraph': { blocks: [{ type: 'paragraph', content: [] }], nothing: true },
  'an empty list': { blocks: [{ type: 'list', ordered: false, items: [] }], nothing: true },
  'a list of one empty item': { blocks: [{ type: 'list', ordered: false, items: [[]] }] },
  'a table with no rows': { blocks: [{ type: 'table', head: [], rows: [] }], nothing: true },
  'a table of empty cells': { blocks: [{ type: 'table', head: [[], []], rows: [[[], []]] }] },
  'an empty code block': { blocks: [{ type: 'code', lang: '', value: '' }], nothing: true },
  'a callout with no body': { blocks: [{ type: 'callout', tone: 'info', content: [] }] },
  'a heading with no words': { blocks: [{ type: 'heading', level: 2, content: [] }], nothing: true },
};

const EDITOR = "the synced editor's writer (packages/editor, decision 0012): Barkpark changes it";
/**
 * [writer, cases, why]: what a writer does with nothing that this test does not want yet. The list
 * only shrinks: a case a row names that passes fails the test.
 */
export const EXCUSED = [
  ['readable Markdown', ['a list of one empty item'], 'an item with no words is written as a bare -, which reads back as an empty item'],
  ['readable Markdown', ['an empty code block'], 'an empty code block is written as an empty fence, which reads back as one'],
  ['HTML', ['an empty list', 'a table with no rows', 'a heading with no words'], 'the React reader draws each block it is given, an empty one as its empty element'],
  ['HTML page', ['an empty list', 'a table with no rows', 'a heading with no words'], "the page holds the React reader's HTML, which draws an empty block as its empty element"],
  ['HTML with field and embed blocks', ['an empty list', 'a table with no rows', 'a heading with no words'], "the React reader's HTML, which draws an empty block as its empty element"],
  ['editor export', ['a list of one empty item'], `an item with no words is written as a bare -; ${EDITOR}`],
  ['editor export', ['a table with no rows'], `a table with no columns is written as a note that a table was left out; ${EDITOR}`],
  ['editor source', ['a title only'], `it takes blocks, not a doc with a title; ${EDITOR}`],
  ['editor source', ['a list of one empty item'], `an item with no words is written as a bare -; ${EDITOR}`],
];

const docx = (doc) => unzip(toDocx(doc).data).find((e) => e.name === 'word/document.xml').data.toString('utf8');
/** Every writer: the registry's, then the LaTeX article and the Word file's document part. */
const ALL = [
  ...WRITERS,
  { name: 'LaTeX article', writes: 'latex article', write: (doc) => ({ output: toLatex(doc) }) },
  { name: 'Word', writes: 'docx', write: (doc) => ({ output: docx(doc) }) },
];

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
/** The first tag closed out of order or left open, or null. `html` lowercases names and knows void elements. */
function unbalanced(s, html) {
  const open = [];
  const bare = s.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!doctype[^>]*>|<!\[CDATA\[[\s\S]*?\]\]>/gi, '');
  const tags = [...bare.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g)];
  if (!html && tags.length !== (bare.match(/</g) ?? []).length) return 'a broken tag';
  for (const [, close, tag, , self] of tags) {
    const name = html ? tag.toLowerCase() : tag;
    if (close && open.pop() !== name) return `</${name}> closes the wrong element`;
    if (!close && !self && !(html && VOID.has(name))) open.push(name);
  }
  return open.length ? `<${open.at(-1)}> is never closed` : null;
}
/** Why `s` is no clean HTML: a parse5 error or tags out of balance. */
function htmlProblem(s) {
  const errors = [];
  (/^\s*<!doctype/i.test(s) ? parse : parseFragment)(s, { onParseError: (e) => errors.push(e.code) });
  return errors[0] ?? unbalanced(s, true);
}
/** Why `s` is no well-formed XML: a bare &, tags out of balance, or (unless a fragment) no one root. */
function xmlProblem(s, fragment = false) {
  const bare = s.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(bare)) return 'a bare &';
  const roots = s.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g, '').trim();
  if (!fragment && !/^<([\w:.-]+)[\s\S]*(?:<\/\1>|\/>)$/.test(roots)) return 'no one root element';
  return unbalanced(s, false);
}
/** Why `s` is no LaTeX the writer would compile: an environment out of balance, or an article with no document body. */
function latexProblem(s, article) {
  const open = [];
  for (const [, end, env] of s.matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
    if (end === 'begin') open.push(env);
    else if (open.pop() !== env) return `\\end{${env}} closes the wrong environment`;
  }
  if (open.length) return `\\begin{${open.at(-1)}} is never ended`;
  return article && !/\\begin\{document\}[\s\S]*\\end\{document\}\s*$/.test(s) ? 'no document body' : null;
}
/** Why `s` is no RTF file: no {\\rtf1 at the start, or its groups out of balance. */
function rtfProblem(s) {
  if (!s.startsWith('{\\rtf1')) return 'no {\\rtf1 at the start';
  let depth = 0;
  for (const ch of s.replace(/\\[\\{}]/g, '')) if ((depth += ch === '{' ? 1 : ch === '}' ? -1 : 0) < 0) return 'a group closed twice';
  return depth ? 'a group is never closed' : null;
}

/** Whether Markdown holds a lone | line, or a |---| rule with no head row of cells above it. */
function noColumns(md) {
  const lines = md.split('\n');
  return lines.some((l, i) => /^[ \t]*\|[ \t]*$/.test(l) || (/^[ \t]*\|[ \t:|-]*-[ \t:|-]*$/.test(l) && !/\|.*\|/.test(lines[i - 1] ?? '')));
}

/** Why a writer's output is not usable as what it writes, or null. */
function problem(writes, out) {
  if (typeof out !== 'string') return `wrote ${typeof out}, not text`;
  if (writes === 'html' || writes === 'revealjs') return htmlProblem(out);
  if (['docbook', 'opml', 'dita', 'ssml', 'mjml'].includes(writes)) return xmlProblem(out);
  if (writes === 'xml') return xmlProblem(out, true);
  if (writes === 'docx') return xmlProblem(out) ?? (/<w:body>[\s\S]*<w:p\b[\s\S]*<w:sectPr/.test(out) ? null : 'a body with no paragraph');
  if (writes === 'latex' || writes === 'latex article') return latexProblem(out, writes === 'latex article');
  if (writes === 'rtf') return rtfProblem(out);
  if (writes === 'jsonl') {
    try {
      out.split('\n').filter(Boolean).forEach((line) => JSON.parse(line));
    } catch (e) {
      return e.message;
    }
  }
  if (writes === 'markdown' && /^[ \t]*(?:[-*+]|\d+[.)])[ \t]*$/m.test(out)) return 'a list marker alone on its line';
  if (writes === 'markdown' && noColumns(out)) return 'a table with no columns';
  return null;
}

/** What each writer gets wrong, as `writer|case: why`, run once for every test below. */
function run() {
  const wrong = new Map();
  for (const w of ALL) {
    const frame = w.write([]).output;
    for (const [name, c] of Object.entries(CASES)) {
      let why;
      try {
        const { output, readBack } = w.write(c.blocks);
        why = problem(w.writes, output);
        // A kept block reads back as a block of its type; the reader may give it an id and its own fields.
        const types = (blocks) => JSON.stringify(blocks.map((b) => b.type));
        if (!why && c.nothing && readBack) why = types(readBack) === types(c.blocks) ? null : `reads back as ${JSON.stringify(readBack)}`;
        else if (!why && c.nothing && output !== frame) why = `adds ${JSON.stringify(output.slice(0, 200))} to its output for no blocks`;
      } catch (error) {
        why = `threw ${error.message}`;
      }
      if (why) wrong.set(`${w.name}|${name}`, why);
    }
  }
  return wrong;
}
const wrong = run();
const excused = new Set(EXCUSED.flatMap(([w, cases]) => cases.map((c) => `${w}|${c}`)));

test('every writer writes no blocks, a title only and each empty block as valid output with nothing added for the empty block', () => {
  const left = [...wrong].filter(([key]) => !excused.has(key)).map(([key, why]) => `${key}: ${why}`);
  assert.deepEqual(left, []);
});

test('every excused row has a reason and excuses a case the run fails', () => {
  const names = new Set(ALL.map((w) => w.name));
  for (const [w, cases, why] of EXCUSED) {
    assert.ok(names.has(w) && why?.trim(), `${w}: a row names a writer and why`);
    for (const c of cases) assert.ok(wrong.has(`${w}|${c}`), `${w} on ${c} passes now: take it out of EXCUSED`);
  }
});

test('the checks fail the stray markup they look for', () => {
  assert.equal(problem('markdown', '-\n'), 'a list marker alone on its line');
  assert.equal(problem('markdown', '|\n| --- |\n'), 'a table with no columns');
  assert.equal(problem('markdown', '| --- |\n'), 'a table with no columns');
  assert.equal(problem('markdown', '| | |\n| --- | --- |\n| | |\n'), null);
  assert.ok(problem('html', '<ul><li>a</ul></div>'));
  assert.ok(problem('docbook', '<article><para>a & b</para></article>'));
  assert.ok(problem('latex article', '\\documentclass{article}\n'));
  assert.ok(problem('docx', '<w:document><w:body><w:sectPr/></w:body></w:document>'));
  assert.equal(problem('docx', '<w:document><w:body><w:p/><w:sectPr/></w:body></w:document>'), null);
});
