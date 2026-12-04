// Every writer keeps every code block's source byte for byte, and its language where its format
// has a place for one. Each code, code-tabs and diff block in the shared cases (fixtures/), the
// goldens and the hard cases below (a terminal's code blocks too) is written alone by every writer
// in the registry (scripts/lib/writers.mjs); the code is read back out of the output (a fence's
// body, a <pre>'s text, a verbatim or lstlisting body, a CDATA section, a roff .nf run) and must
// equal the source. The word test (writers-keep-words.test.mjs) passes a writer that turns tabs
// into spaces, trims a trailing space or breaks a fence on a line of three backticks; this one
// does not. Only the line ends a source closes with may go: every format ends code at a line end.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// What a writer may lose of a block's code, each with why: [writer, block type, 'source' |
// 'language', why]. This list only shrinks: each row must excuse a block in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'code', 'language', "the React code block writes its <pre> with no language; Barkpark's figures.ex is its source (Z9), so the language comes there first"]),
  ...HTML.map((w) => [w, 'diff', 'source', "the React diff writes styled rows: a line's +, - or space becomes its colour and git's ---, index and diff --git lines are left out; Barkpark's components.ex is its source (Z9)"]),
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its code is pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its code is pinned there first",
  AsciiDoc: "fromAsciiDoc trims each line's trailing spaces, so it cannot read a source back byte for byte: packages/text/asciidoc.test.mjs pins its code ([source,lang] over ----, the delimiter longer when the source holds a line of dashes)",
  Org: "fromOrg takes a block's common indent off its code, so it cannot read a source back byte for byte: packages/text/org.test.mjs pins its code (#+BEGIN_SRC with its language, a , before a line opening with * or #+)",
  wikitext: 'no wikitext reader here yet: packages/text/wikitext.test.mjs pins its code (<syntaxhighlight> with a lang it knows)',
  Typst: 'no Typst reader here yet: packages/text/typst.test.mjs pins its code (a ```lang raw block, its fence longer than any run of backticks in the code)',
  Jira: 'no Jira reader here yet: packages/text/jira.test.mjs pins its code ({code:lang} with a language Jira names, else {noformat})',
  Textile: 'no Textile reader here yet: packages/text/textile.test.mjs pins its code (<pre><code class="lang"> with a language, else bc. or <pre>, the source as written)',
  BBCode: 'no BBCode reader here yet: packages/text/bbcode.test.mjs pins its code ([code] with the source as written, a zero-width space in each [/code; no language)',
  SSML: 'speech says a code block as its language and size, not its source: packages/text/ssml.test.mjs pins it (Code example in python, 3 lines.)',
  'reveal.js': 'no reveal.js reader here yet: packages/text/revealjs.test.mjs pins its code (<pre><code class="language-x" data-trim> of the source, escaped)',
  MJML: 'no MJML reader here yet: packages/text/mjml.test.mjs pins its code (an <mj-text> in a monospace font round a <pre> of the source, escaped; no language)',
  reStructuredText: 'no rst reader here yet: packages/text/rst.test.mjs pins its code (.. code-block:: with a lang Pygments knows, else text, the body indented)',
  'Slack messages': 'no chat reader here: packages/text/chat.test.mjs pins its code (a fence, closed and reopened between messages, never cut)',
  'Discord messages': 'no chat reader here: packages/text/chat.test.mjs pins its code (a fence with its language, closed and reopened between messages, never cut)',
  'search chunks': "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its code is read where plain text's is; packages/text/chunks.test.mjs pins code kept",
  OPML: 'an outline is one line of words: a code block is an outline of its plain text, its lines joined; the word test holds its words',
};
// The formats that write a code block's language as written; LaTeX's listings and Confluence's
// code macro name only languages from their own closed lists, and plain text and roff have no place.
const NAMES_LANGUAGE = ['markdown', 'html'];
// Round-trip Markdown reads back each block it writes, which takes seconds on a block over KEEP_BYTES.
const SLOW = ['round-trip Markdown'];

const trimEnds = (s) => s.replace(/\n+$/, '');
/** A language as a Markdown fence's info string holds it: its first word, in the characters a fence keeps. */
const fenceLang = (lang) => str(lang).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '');

/**
 * A code, code-tabs or diff block as the one block the writers are given, with only what this
 * test reads: the source under its current name and its language. Its code, each { source, lang }
 * (a diff's lang is its file's, not the code's: null). null when it holds no code.
 */
function unitOf(b) {
  if (b.type === 'code') {
    const block = { type: 'code', value: codeSource(b), lang: str(fieldOf(b, 'lang')) };
    return block.value.trim() === '' ? null : { block, code: [{ source: block.value, lang: block.lang }] };
  }
  if (b.type === 'code-tabs') {
    const tabs = asList(b.tabs).filter(isMap).map((t) => ({ label: str(t.label), language: str(t.language), value: str(itemOf(t, 'code-tabs.tabs[]', 'value')) })).filter((t) => t.value.trim() !== '');
    return tabs.length ? { block: { type: 'code-tabs', tabs }, code: tabs.map((t) => ({ source: t.value, lang: t.language })) } : null;
  }
  const block = { type: 'diff', file: str(b.file), lang: str(b.lang), diff: str(b.diff) };
  return block.diff.trim() === '' ? null : { block, code: [{ source: block.diff, lang: null }] };
}

const CODE_TYPES = ['code', 'code-tabs', 'diff'];
/** Every code, code-tabs and diff block in `x`, at any depth, as [path, block]. */
function codeIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => codeIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (CODE_TYPES.includes(x.type)) out.push([path, x]);
    else for (const [key, value] of Object.entries(x)) codeIn(value, `${path}/${key}`, out);
  }
  return out;
}

/* ── reading the code back out of each format: [{ source, lang }] ── */

/** Markdown: each fence at a line start, closed by a run of its mark at least as long. */
function readFences(output) {
  const out = [];
  let open = null;
  for (const line of output.split('\n')) {
    if (open) {
      const close = /^(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === open.mark[0] && close[1].length >= open.mark.length) {
        out.push({ source: open.lines.join('\n'), lang: open.lang });
        open = null;
      } else open.lines.push(line);
      continue;
    }
    const m = /^(`{3,}|~{3,})(.*)$/.exec(line);
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) open = { mark: m[1], lang: m[2].trim().split(/\s/)[0], lines: [] };
  }
  return out;
}

/** Plain text marks no code: the source is there when it stands as whole lines of the output. */
const readText = (output, want) => (`\n${output}`.includes(`\n${want}\n`) ? [{ source: want, lang: null }] : []);

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITY[e]);
/** HTML: each <pre>'s text, its tags left out; a code tab's language is its panel's data-lang. */
function readHtml(output) {
  return [...output.matchAll(/(?:data-lang="([^"]*)">)?<pre\b[^>]*>([\s\S]*?)<\/pre>/g)].map(([, lang, inner]) => ({
    source: unescapeHtml(inner.replace(/<[^>]*>/g, '')),
    lang: lang === undefined ? null : unescapeHtml(lang),
  }));
}

/** LaTeX: each verbatim or lstlisting body, up to the first \end of its own form, as TeX reads it. */
function readLatex(output) {
  const out = [];
  for (const [, , body] of output.matchAll(/\\begin\{(verbatim|lstlisting)\}(?:\[[^\]\n]*\])?\n([\s\S]*?)\\end\{\1\}/g)) {
    if (body.endsWith('\n')) out.push({ source: body.slice(0, -1), lang: null });
  }
  return out;
}

/** Confluence storage format: each code macro's body, its CDATA sections joined. */
function readXml(output) {
  return [...output.matchAll(/<ac:plain-text-body>([\s\S]*?)<\/ac:plain-text-body>/g)].map(([, inner]) => ({
    source: [...inner.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map((m) => m[1]).join(''),
    lang: null,
  }));
}

/** DocBook: each <programlisting>'s text, its entities read (&#13; a carriage return), and its language. */
function readDocBook(output) {
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#13': '\r' };
  const text = (s) => s.replace(/&(amp|lt|gt|quot|#13);/g, (_, e) => ENTITIES[e]);
  return [...output.matchAll(/<programlisting(?: language="([^"]*)")?>([\s\S]*?)<\/programlisting>/g)].map(([, lang, body]) => ({ source: text(body), lang: lang ?? null }));
}

/** DITA: each <codeblock>'s text, its entities read (&#13; a carriage return), and its language from outputclass. */
function readDita(output) {
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#13': '\r' };
  const text = (s) => s.replace(/&(amp|lt|gt|quot|#13);/g, (_, e) => ENTITIES[e]);
  return [...output.matchAll(/<codeblock(?: outputclass="language-([^"]*)")?>([\s\S]*?)<\/codeblock>/g)].map(([, lang, body]) => ({ source: text(body), lang: lang ?? null }));
}

/** roff: each .nf run, a line's leading \& and the \[rs] and \- escapes read back. */
function readRoff(output) {
  return [...output.matchAll(/^\.nf\n([\s\S]*?)\n\.fi$/gm)].map(([, body]) => ({
    source: body
      .split('\n')
      .map((l) => l.replace(/^\\&/, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\')))
      .join('\n'),
    lang: null,
  }));
}

/** Gemtext: each preformatted block between ``` toggle lines, its alt text the language; a block holding ``` has each line led by a space, taken off. */
function readGemtext(output) {
  const out = [];
  let open = null;
  for (const line of output.split('\n')) {
    if (!line.startsWith('```')) {
      if (open) open.lines.push(line);
    } else if (!open) open = { lang: line.slice(3).trim().split(/\s/)[0], lines: [] };
    else {
      const held = open.lines.some((l) => l.includes('```'));
      out.push({ source: (held ? open.lines.map((l) => l.slice(1)) : open.lines).join('\n'), lang: open.lang });
      open = null;
    }
  }
  return out;
}

/** Read-back blocks: each code, code-tabs and diff block's code, as unitOf reads it. */
const readBlocks = (blocks) => codeIn(blocks).flatMap(([, b]) => unitOf(b)?.code ?? []);

const READERS = { markdown: readFences, html: readHtml, latex: readLatex, xml: readXml, docbook: readDocBook, dita: readDita, roff: readRoff, gemtext: readGemtext };

/** What a writer loses of a unit's code: a Set of 'source' and 'language'. */
function losses(writer, unit) {
  const { output, readBack } = writer.write([unit.block]);
  const lost = new Set();
  for (const want of unit.code) {
    const source = trimEnds(want.source);
    const got = readBack ? readBlocks(readBack) : writer.writes === 'text' ? readText(output, source) : READERS[writer.writes](output);
    const same = got.filter((g) => trimEnds(g.source) === source);
    if (!same.length) lost.add('source');
    else if (want.lang && fenceLang(want.lang) && (readBack || NAMES_LANGUAGE.includes(writer.writes))) {
      const names = (g) => g.lang === want.lang || (writer.writes === 'markdown' && g.lang === fenceLang(want.lang));
      if (!same.some(names)) lost.add('language');
    }
  }
  return lost;
}

const code = (value, lang) => ({ type: 'code', lang, value });
// Code every format has a way to break: each is written as it stands, byte for byte.
const HARD = {
  'tabs and trailing spaces': code('\tconst a = 1;  \n\t\tif (a) {\t\n\t\t\treturn a; \n\t\t}\n  \t', 'js'),
  'a line of ``` and one of ~~~': code('Fenced:\n```\ncode\n```\n~~~\nmore\n~~~', 'md'),
  'lines a man page reads as requests': code(".TH FAKE 1\n'quoted\n.\n\\fBbold\\fR and \\- a dash", 'sh'),
  'the end of an XML CDATA section': code('<a><![CDATA[x]]></a>\n]]>', 'xml'),
  "the end of LaTeX's verbatim": code('\\begin{verbatim}\nin\n\\end{verbatim}\nafter', 'nolang'),
  "the end of a LaTeX listing, in a language listings knows": code("s = '\\end{lstlisting}'", 'python'),
  'a lone carriage return and a CRLF': code('a\rb\r\nc', 'text'),
  'a line of 10,000 characters': code('x'.repeat(10000), 'txt'),
  'code tabs with tabs and a line of ```': {
    type: 'code-tabs',
    tabs: [
      { label: 'Go', language: 'go', value: 'func main() {\n\tfmt.Println("hi")  \n}' },
      { label: 'Shell', language: 'sh', value: 'echo "```"\n```\n' },
    ],
  },
  'a diff of tabs and trailing spaces': { type: 'diff', file: 'a.go', lang: 'go', diff: '--- a/a.go\n+++ b/a.go\n@@ -1 +1 @@\n-\told  \n+\tnew\t\n ```' },
  'a terminal holding code': { type: 'terminal', title: 'build', children: [code('$ make\t# all\n.done  ', 'sh')] },
};

/** Every code unit of the shared cases, the goldens and the hard cases, as { where, unit }, each once. */
async function sharedUnits() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their code only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, block] of Object.entries(HARD)) docs.push([`this test: ${name}`, [block]]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    for (const [path, b] of codeIn(blocks)) {
      const unit = unitOf(b);
      const key = unit && JSON.stringify(unit.block);
      if (!unit || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, hard: doc.startsWith('this test: '), unit });
    }
  }
  return out;
}

test("every writer keeps each code block's source byte for byte, and its language where its format has a place for one, or a listed row excuses it", async () => {
  const units = await sharedUnits();
  // The hard cases and the goldens' code, code-tabs and diff at least.
  assert.ok(units.length >= Object.keys(HARD).length + 3, `${units.length} code blocks`);
  for (const type of CODE_TYPES) assert.ok(units.some((u) => u.unit.block.type === type), `no ${type} block to write`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || writer.writes === 'text' || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    let n = 0;
    for (const { where, unit } of units) {
      if (SLOW.includes(writer.name) && JSON.stringify(unit.block).length > KEEP_BYTES) continue;
      for (const what of losses(writer, unit)) {
        const row = EXCUSED.find(([w, type, a]) => w === writer.name && type === unit.block.type && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the ${unit.block.type} at ${where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} code blocks lose their code`);
  // No skip-pass (Z8): each writer read most code blocks.
  assert.deepEqual([...read].filter(([, n]) => n < units.length / 2).map(([w]) => w), [], 'a writer read too few code blocks');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, type, a]) => `${w} ${type} ${a}`), [], 'excused rows no code block needs: take them out');
});

test('the hard cases (a ``` line, tabs, trailing spaces, a lone CR) come back byte for byte from readable Markdown, round-trip Markdown, plain text, HTML and LaTeX', async () => {
  const hard = (await sharedUnits()).filter((u) => u.hard && u.unit.block.type !== 'diff');
  assert.equal(hard.length, Object.keys(HARD).length - 1);
  for (const name of ['readable Markdown', 'round-trip Markdown', 'plain text', 'LaTeX', ...HTML]) {
    const writer = WRITERS.find((w) => w.name === name);
    for (const { where, unit } of hard) assert.ok(!losses(writer, unit).has('source'), `${name} loses the source at ${where}`);
  }
  // A Markdown fence is longer than any run of backticks in its source, and names its language.
  assert.match(WRITERS.find((w) => w.name === 'readable Markdown').write([HARD['a line of ``` and one of ~~~']]).output, /^````md\n/);
});
