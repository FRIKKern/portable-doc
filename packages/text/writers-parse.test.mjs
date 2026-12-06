// Every writer's output parses as its own format. The keep tests read a writer's output back for
// meaning; this one asks only that the file is usable at all: one stray & in DocBook, an unclosed
// <li> in email HTML or a trailing comma in Block Kit JSON breaks the file while every word test
// passes. Each writer in the registry (scripts/lib/writers.mjs), and each render format outside it
// (packages/cli/formats.js), writes every shared case in fixtures/, every golden and a hostile doc
// (every format's markup characters in text, attribute values and code). Then: HTML parses with
// parse5, jsdom's HTML parser, with no parse error and balanced elements; XML is well-formed by the
// small checker below, the XML parts of docx, odt and pptx too; JSON goes through JSON.parse. A
// writer with no row in PARSE fails by name. The HTML writers are @portable-doc/react's built dist:
// the root test run builds it first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// parse5 is the HTML parser inside jsdom, the repo's HTML reader; its onParseError is its strict mode.
import { parse, parseFragment } from 'parse5';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, declared, excusedOf } from '../../scripts/lib/writers.mjs';
import { FORMATS } from '../cli/formats.js';
import { unzip } from '../cli/zip.js';
import { goldenBlocks } from './golden-reads.mjs';

const none = (why) => ({ as: null, why });
const [html, xml, fragment, json, jsonl, zip, rtf] = ['html', 'xml', 'xml fragment', 'json', 'jsonl', 'zip', 'rtf'].map((as) => ({ as }));

/**
 * How each writer's output is parsed, by registry name, and `render <name>` for a render format
 * whose writer the registry does not run. `as: null` says why that format has no parse to fail.
 */
// Each writer's own, from its file: keeps['parse'].parse in its file's keeps.
export const PARSE = {
  ...declared('parse', 'parse'),
  'render email': html,
  'render docx': zip,
  'render odt': zip,
  'render ipynb': json,
  'render slack-blocks': json,
  'render canvas': json,
  'render slides': none("a page of renderPortableDocument's HTML, a slide per section, built by commands/render.js; the HTML rows above parse that writer"),
  'render pptx': zip,
  'render gift': none('Moodle GIFT quiz questions, a text format with no parser here; packages/text/gift-writer.test.mjs pins its questions and escapes'),
  'render mindmap': none('Mermaid mindmap text, which no parser in this repo reads: packages/text/mindmap-writer.test.mjs pins its quoting, so no doc text ends a node'),
  'render kanban': none('an Obsidian Kanban board in Markdown, whose grammar takes any text: packages/text/kanban-writer.test.mjs pins its lanes, cards and escapes, so no doc text opens markup'),
  'render anki': none("Anki's tab-separated import text with HTML fields, which no parser in this repo reads: packages/text/anki-writer.test.mjs pins its rows and escapes, so no doc text opens a cloze, a tag or a new row"),
};

/**
 * [writer, why, task that fixes it]: a writer whose output does not parse yet. The list only
 * shrinks: a row no output needs fails.
 */
export const EXCUSED = excusedOf('parse');

const covered = new Set(WRITERS.map((w) => `${w.package} ${w.export}`));
/** Every writer as { name, write(blocks) gives a string or bytes }: the registry's, then each render format it does not run. */
const ALL = [
  ...WRITERS.map((w) => ({ name: w.name, write: (blocks) => w.write(blocks).output })),
  ...FORMATS.filter((row) => !covered.has(row.writer)).map((row) => ({
    name: `render ${row.name}`,
    write: (blocks) => {
      if (!row.write) return null;
      const value = row.write({ blocks });
      return row.binary ? value.data : row.print ? row.print(value) : value;
    },
  })),
];

/** The names in `names` with no row in `table`. */
export const missingRows = (names, table = PARSE) => names.filter((n) => !Object.hasOwn(table, n));

/** The failure for writers with no parse row: each by name, and where its row belongs (its writer file's keeps, not PARSE here). */
export const missingRowsMessage = (missing) =>
  missing
    .map((n) => `${n} has no parse row: declare it in its writer file's keeps as keeps['${n}'].parse.parse = { as: '<kind>' } or { as: null, why: '<why>' } (see CONTRIBUTING.md, Adding a writer); do not add it to PARSE here`)
    .join('\n');

const at = (s, i) => ` at ${i}: ${JSON.stringify(s.slice(Math.max(0, i - 30), i + 40))}`;
const CONTROL_CHAR = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/;
const legal = (n) => n === 9 || n === 10 || n === 13 || (n >= 0x20 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff);
/** The first bad reference in text or an attribute value: only the five entities or a numeric reference to a legal character. */
function badReference(s) {
  for (const m of s.matchAll(/&([^;&\s<]*;?)/g)) {
    const ref = /^(?:amp|lt|gt|quot|apos);$|^#(\d+);$|^#x([\da-fA-F]+);$/.exec(m[1]);
    if (!ref || ((ref[1] || ref[2]) && !legal(ref[1] ? Number(ref[1]) : parseInt(ref[2], 16)))) return m.index;
  }
  return -1;
}
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_:][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTR = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Why `s` is not well-formed XML, or null: balanced tags, quoted attributes, known references, no control characters, one root unless a fragment. */
export function xmlProblem(s, { isFragment = false } = {}) {
  const ctl = CONTROL_CHAR.exec(s);
  if (ctl) return `a control character U+${ctl[0].codePointAt(0).toString(16).padStart(4, '0')}${at(s, ctl.index)}`;
  const open = [];
  let roots = 0;
  for (let i = 0; i < s.length; ) {
    const lt = s.indexOf('<', i);
    const text = s.slice(i, lt < 0 ? s.length : lt);
    const bad = badReference(text);
    if (bad >= 0) return `a bare & or unknown reference${at(s, i + bad)}`;
    if (text.includes(']]>')) return `]]> in text${at(s, i + text.indexOf(']]>'))}`;
    if (!open.length && !isFragment && text.trim()) return `text outside the root element${at(s, i)}`;
    if (lt < 0) break;
    const skip = [['<!--', '-->'], ['<![CDATA[', ']]>'], ['<?', '?>'], ['<!DOCTYPE', '>']].find(([a]) => s.startsWith(a, lt));
    if (skip) {
      const end = s.indexOf(skip[1], lt + skip[0].length);
      if (end < 0) return `an unclosed ${skip[0]}${at(s, lt)}`;
      if (skip[0] === '<!--' && s.slice(lt + 4, end).includes('--')) return `-- inside a comment${at(s, lt)}`;
      if (skip[0] === '<![CDATA[' && !open.length) return `CDATA outside an element${at(s, lt)}`;
      i = end + skip[1].length;
      continue;
    }
    TAG.lastIndex = lt;
    const m = TAG.exec(s);
    if (!m) return `a broken tag${at(s, lt)}`;
    const [whole, close, name, attrs, self] = m;
    if (close) {
      if (attrs || self) return `a closing tag with attributes${at(s, lt)}`;
      if (open.at(-1) !== name) return `</${name}> closes <${open.at(-1) ?? 'nothing'}>${at(s, lt)}`;
      open.pop();
    } else {
      const names = [...attrs.matchAll(ATTR)].map((a) => a[1]);
      if (new Set(names).size !== names.length) return `a repeated attribute${at(s, lt)}`;
      for (const a of attrs.matchAll(ATTR)) if (badReference(a[2] ?? a[3]) >= 0) return `a bare & or unknown reference in an attribute${at(s, lt)}`;
      if (!open.length && ++roots > 1 && !isFragment) return `a second root element${at(s, lt)}`;
      if (!self) open.push(name);
    }
    i = lt + whole.length;
  }
  if (open.length) return `<${open.at(-1)}> is never closed`;
  return roots || isFragment ? null : 'no root element';
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const HTML_TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|textarea|title)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

/** Why `s` is not clean HTML, or null: a parse5 parse error, or an element closed out of order or never. */
export function htmlProblem(s) {
  const errors = [];
  (/^\s*<!doctype/i.test(s) ? parse : parseFragment)(s, { onParseError: (e) => errors.push(e) });
  if (errors.length) return `${errors[0].code}${at(s, errors[0].startOffset)}`;
  const open = [];
  for (const m of s.matchAll(HTML_TOKEN)) {
    const [, , close, tag, attrs] = m;
    if (!tag) continue;
    const name = tag.toLowerCase();
    if (close) {
      if (open.at(-1) !== name) return `</${name}> closes <${open.at(-1) ?? 'nothing'}>${at(s, m.index)}`;
      open.pop();
    } else if (!VOID.has(name) && !/\/\s*$/.test(attrs)) open.push(name);
  }
  return open.length ? `<${open.at(-1)}> is never closed` : null;
}

/** Why `s` is no RTF file, or null: one {\rtf1 group, ASCII only, each backslash a control word, symbol, \' byte or \uN, groups balanced. */
export function rtfProblem(s) {
  if (!s.startsWith('{\\rtf1')) return 'no {\\rtf1 at the start';
  const wide = /[^\x09\x0a\x0d\x20-\x7e]/.exec(s);
  if (wide) return `a character past ASCII${at(s, wide.index)}`;
  let depth = 0;
  for (const m of s.matchAll(/\\[a-z]{1,32}(?:-?\d{1,10})? ?|\\'[0-9a-f]{2}|\\[\\{}*~_|:-]|\\|[{}]/g)) {
    if (m[0] === '\\') return `a backslash that opens nothing${at(s, m.index)}`;
    depth += m[0] === '{' ? 1 : m[0] === '}' ? -1 : 0;
    if (depth === 0 && s.slice(m.index + 1).trim() !== '') return `text after the file's group closes${at(s, m.index)}`;
  }
  return depth ? 'a group is never closed' : null;
}

/** Why a writer's output does not parse as `as`, or null. */
function problem(as, out) {
  if (as === 'rtf') return rtfProblem(out);
  if (as === 'html') return htmlProblem(out);
  if (as === 'xml' || as === 'xml fragment') return xmlProblem(out, { isFragment: as === 'xml fragment' });
  if (as === 'zip') {
    const parts = unzip(Buffer.from(out)).filter((e) => /\.(?:xml|rels)$/.test(e.name));
    if (!parts.length) return 'no XML part';
    for (const e of parts) {
      const why = xmlProblem(e.data.toString('utf8'));
      if (why) return `${e.name}: ${why}`;
    }
    return null;
  }
  try {
    if (as === 'json') JSON.parse(out);
    else out.split('\n').filter(Boolean).forEach((line) => JSON.parse(line));
    return null;
  } catch (e) {
    return e.message;
  }
}

// Every format's markup characters, and references real and broken.
const MARKUP = '& && &amp &amp; &nbsp; &#0; &bogus; < > <b>b</b> </p> </li> <!-- -- --> ]]> <![CDATA[ " \' ` * _ ~ [x](y) {z} # | \\ $ % ^';
const t = (where, marks) => ({ type: 'text', value: `${where} ${MARKUP}`, ...(marks && { marks }) });
const HREF = 'https://example.com/?a=1&b="2"\'3\'<4>&nbsp;';
/** A doc with markup of every format in its text, its attribute values and its code. */
export const HOSTILE = [
  { type: 'heading', level: 2, content: [t('heading')] },
  { type: 'paragraph', content: [t('text'), t('bold', ['strong', 'em']), t('code', ['code']), t('link', [{ type: 'link', attrs: { href: HREF } }])] },
  { type: 'list', ordered: false, items: [[t('item')], { content: [t('item two')], children: [{ type: 'paragraph', content: [t('under')] }] }] },
  { type: 'table', head: [[t('head')], [t('head two')]], rows: [[[t('cell')], [t('cell two')]]] },
  { type: 'image', src: HREF, alt: `alt ${MARKUP}`, title: `title ${MARKUP}` },
  { type: 'callout', tone: 'warning', title: `callout ${MARKUP}`, content: [t('callout')] },
  { type: 'blockquote', cite: `cite ${MARKUP}`, content: [t('quote')] },
  { type: 'code', lang: 'x"<&>', value: `code ${MARKUP}\n]]>]]>\n</script></pre>` },
  { type: 'code-tabs', tabs: [{ label: `tab ${MARKUP}`, language: 'js', value: `tab code ${MARKUP}` }] },
  { type: 'footnote', notes: [{ id: 'fn"1', text: `note ${MARKUP}` }] },
];

// Control characters, which XML forbids outright. The XML and JSON writers are held to them; the
// HTML writers pass them through (parse5's control-character-in-input-stream, drawn as nothing),
// left for a fix of their own, so this doc is not read as HTML yet.
const CONTROL = { name: 'control characters', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'a\u0001b\u000bc\u001fd\u007fe' }] }, { type: 'code', value: 'x\u0000y\u0008z' }], notAs: 'html' };

/** Every case as { name, blocks, notAs? }: the shared cases, each golden block, the hostile doc and the control characters. */
async function allCases() {
  const golden = goldenBlocks({ has: () => true }).map(({ file, block }) => ({ name: `goldens/blocks/${file}`, blocks: [block] }));
  return [...(await fixtureCases()).map((c) => ({ name: `${c.folder}/${c.name}`, blocks: c.blocks })), ...golden, { name: 'the hostile doc', blocks: HOSTILE }, CONTROL];
}

test('every writer has a row in PARSE, and every row a writer', () => {
  const names = ALL.map((w) => w.name);
  const missing = missingRows(names);
  assert.deepEqual(missing, [], missingRowsMessage(missing));
  assert.deepEqual(Object.keys(PARSE).filter((n) => !names.includes(n)), [], 'rows no writer has: take them out');
  for (const [name, row] of Object.entries(PARSE)) assert.ok(row.as || row.why?.trim(), `${name}: a row with no parse says why`);
  assert.deepEqual(missingRows(['HTML', 'a new writer']), ['a new writer']);
});

test('a missing parse row points to the writer file\'s keeps, not to PARSE', () => {
  const message = missingRowsMessage(['render kanban']);
  for (const word of ['render kanban', 'keeps', 'parse.parse', 'CONTRIBUTING.md']) assert.ok(message.includes(word), word);
  assert.doesNotMatch(message, /add (?:a|its) row to PARSE/i);
  assert.equal(missingRowsMessage(['a', 'b']).split('\n').length, 2);
});

test('the checkers fail broken output', () => {
  for (const bad of ['<a>&</a>', '<a>&nbsp;</a>', '<a><b></a></b>', '<a x=1/>', '<a x="1" x="2"/>', '<a>\u0001</a>', '<a/><b/>', '<a>', 'x<a/>', '<a>&#0;</a>']) assert.ok(xmlProblem(bad), bad);
  for (const good of ['<?xml version="1.0"?>\n<a x="&amp;&#10;">&lt;<![CDATA[<&]]><!-- c --><b/></a>\n', '<!DOCTYPE a PUBLIC "x" "y">\n<a/>']) assert.equal(xmlProblem(good), null, good);
  assert.equal(xmlProblem('<a/><b/>', { isFragment: true }), null);
  for (const bad of ['<ul><li>a</ul>', '<p>a & b</p></div>', '<div/>x', '<p a="1" a="2">x</p>', '<p>']) assert.ok(htmlProblem(bad), bad);
  for (const good of ['<p>a <br> b<img src="x"></p>', '<!doctype html>\n<html><head><title>a < b</title></head><body><svg><path d="M0"/></svg></body></html>']) assert.equal(htmlProblem(good), null, good);
  assert.ok(problem('json', '{"a":1,}'));
  assert.ok(problem('jsonl', '{"a":1}\n{a}\n'));
});

test('every writer writes every shared case, every golden and the hostile doc as its own format', async () => {
  const cases = await allCases();
  assert.ok(cases.length > 200, `${cases.length} cases`);
  const wrong = [];
  const used = new Set();
  for (const writer of ALL) {
    const { as } = PARSE[writer.name];
    if (!as) continue;
    for (const c of cases.filter((c) => c.notAs !== as)) {
      let why;
      try {
        why = problem(as, writer.write(c.blocks));
      } catch (error) {
        why = `threw ${error.message}`;
      }
      if (!why) continue;
      const row = EXCUSED.find(([w]) => w === writer.name);
      if (row) used.add(row);
      else wrong.push(`${writer.name} on ${c.name}: ${why}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} outputs do not parse`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w]) => w), [], 'excused rows no output needs: take them out');
  for (const [w, why, task] of EXCUSED) assert.ok(why?.trim() && /^task-[\da-f]{16}$/.test(task), `${w}: an excused row names why and the task that fixes it`);
});
