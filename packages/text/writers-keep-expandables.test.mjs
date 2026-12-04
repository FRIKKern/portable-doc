// Every writer keeps an expandable's summary, body and open state: each expandable in the shared
// cases (fixtures/), in the goldens and in this test's own (open and closed, a body with a list and
// a code block, in a list item, two nested, a summary holding Markdown and HTML characters) is
// written alone by every writer in the registry (scripts/lib/writers.mjs), the email writer and
// Notion-, GitLab- and GitHub-flavoured Markdown. Each output marks the summary as its format's
// summary (<summary> in HTML and email, <details><summary> in GitLab and GitHub Markdown, the
// toggle line in Notion's, the expand macro's title in Confluence, .Title over [%collapsible] in
// AsciiDoc, DocBook's sidebar title), else as a bold line, else as its own line where the format has
// no bold (plain text, chat, speech); then the body's blocks, in order; and open where the format
// carries it (<details open>, [%collapsible%open]). The word test passes a fold flattened into
// paragraphs; this one checks the summary still reads as the summary.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, rtfText } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { toEmailHtml, toMarkdown } from './index.js';
import { fieldOf } from './read-aliases.js';
import { asList, isMap, nonblank } from './util.js';

// The writers of expandables that are no registry writer: the email body and three Markdown flavours.
const EXTRA = [
  { name: 'email', writes: 'html', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  { name: 'Notion Markdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { flavor: 'notion' }) }) },
  { name: 'GitLab Markdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { flavor: 'gitlab' }) }) },
  { name: 'GitHub Markdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'github' }) }) },
];
const ALL = [...WRITERS, ...EXTRA];

// Writers this test does not read, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its fold is pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): it carries an expandable whole as JSON in a comment, which Barkpark pins",
  'search chunks': "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, so its expandables are read where plain text's are",
  OPML: 'an outline has no fold: an expandable is one outline of its plain text, written by toPlainText as the plain text row is',
};

// What a writer gets wrong of an expandable, each with why: [writer, 'summary' | 'open' | 'body' |
// 'order', why]. This list only shrinks: each row must excuse an expandable in this run.
const EXCUSED = [
  ['GitHub Markdown', 'summary', "callouts: 'github' changes only callouts, so an expandable is readable Markdown's bold line over its body, not the <details><summary> GitHub folds; gitlab-flavor.js's gitlabDetails is the form to reuse"],
];

/* ── how each format marks the summary ── */

// The summary's text in its mark, the first in the output (a capture group), and where the format
// carries open, the first fold's open flag (a capture group that matches only when open).
const DETAILS = { mark: /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>/, open: /<details( open)?[\s>]/ };
const BOLD_MD = { mark: /^\*\*(.+)\*\*$/m };
const STAR = { mark: /^\*(.+)\*$/m };
const STRONG = { mark: /<p\b[^>]*><strong>([\s\S]*?)<\/strong><\/p>/ };
// No bold in the format: the summary is the first line, the body after it.
const LINE = { mark: /^[ \t]*(\S.*)$/m };
const MARKS = {
  HTML: DETAILS,
  'HTML page': DETAILS,
  'HTML with field and embed blocks': DETAILS,
  email: DETAILS,
  'GitLab Markdown': DETAILS,
  'GitHub Markdown': DETAILS,
  'Notion Markdown': { mark: /^[ \t]*- ▸ (.+)$/m },
  Confluence: { mark: /<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">([^<]*)<\/ac:parameter>/ },
  AsciiDoc: { mark: /^\.(\S.*)\n\[%collapsible(?:%open)?\]$/m, open: /^\[%collapsible(%open)?\]$/m },
  DocBook: { mark: /<sidebar><title>([^<]*)<\/title>/ },
  DITA: { mark: /<div outputclass="expandable"><p><b>([\s\S]*?)<\/b><\/p>/ },
  'readable Markdown': BOLD_MD,
  'round-trip Markdown': BOLD_MD,
  reStructuredText: BOLD_MD,
  Org: STAR,
  Jira: STAR,
  Textile: STAR,
  Typst: STAR,
  LaTeX: { mark: /^\\textbf\{(.+)\}$/m },
  'man page': { mark: /^\\f\[B\](.+)\\f\[R\]$/m },
  wikitext: { mark: /^'''(.+)'''$/m },
  BBCode: { mark: /^\[b\](.+)\[\/b\]$/m },
  // RTF: a paragraph of the summary in a {\b } group.
  RTF: { mark: /^\\pard\\plain\\s0[^ ]* \{\\b (.*)\}\\par$/m },
  MJML: STRONG,
  'reveal.js': STRONG,
  SSML: { mark: /<p>([^\n]*?)<\/p>/ },
  'plain text': LINE,
  'Slack messages': LINE,
  'Discord messages': LINE,
};

/* ── words, and where they are ── */

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const entities = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => point(parseInt(n, 16)))
    .replace(/&(\w+);/g, (_, e) => ENTITIES[e] ?? ' ');
const MARKUP = new Set(['html', 'xml', 'ssml', 'mjml', 'revealjs', 'docbook', 'dita']);
/** An output's text: RTF's by rtfText; in markup, a CDATA section's words kept (Confluence's code) and tags as spaces; entities as their characters everywhere. */
const textOf = (writer, s) => (writer.writes === 'rtf' ? rtfText(s) : entities(MARKUP.has(writer.writes) ? s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, ' $1 ').replace(/<[^>]*>/g, ' ') : s));

// Fields that hold no words of an expandable's body: names, addresses, settings.
const NOT_WORDS = new Set(['type', '_type', 'id', 'tone', 'href', 'src', 'url', 'lang', 'language', 'marks', 'attrs', 'align', 'role', 'style', 'mode', 'kind']);
/** Every string of `x` but its settings, in order. */
function stringsOf(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) stringsOf(y, out);
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) if (!NOT_WORDS.has(k)) stringsOf(v, out);
  return out;
}

/** Where `seq` stops following in `words`, in order: the index of the first of it not found after the one before, else -1. */
function follows(words, seq) {
  let at = 0;
  for (let i = 0; i < seq.length; i++) {
    while (at < words.length && words[at] !== seq[i]) at++;
    if (at === words.length) return i;
    at++;
  }
  return -1;
}

/** Every expandable in `x`, as [path, expandable], an expandable before those in it. */
function expandablesIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => expandablesIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'expandable') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) expandablesIn(value, `${path}/${key}`, out);
  }
  return out;
}

// The words a writer writes of an expandable with no summary and no body: its own markup, which no
// body word is looked for as.
const bare = new Map();
function markupWords(writer) {
  if (!bare.has(writer.name)) {
    const words = [false, true].flatMap((open) => wordsIn(textOf(writer, writer.write([{ type: 'expandable', summary: '', open, blocks: [] }]).output)));
    bare.set(writer.name, new Set(words));
  }
  return bare.get(writer.name);
}

/** What `writer` gets wrong of expandable `b`, written alone: a list of 'summary', 'open', 'body' and 'order'. */
function wrongs(writer, b) {
  const { mark, open } = MARKS[writer.name];
  const { output, lost = [] } = writer.write([b]);
  const found = [];
  const summary = wordsIn(nonblank(b.summary));
  const m = mark.exec(output);
  if (summary.length && (!m || follows(wordsIn(textOf(writer, m[1])), summary) !== -1)) found.push('summary');
  else if (open && (open.exec(output)?.[1] !== undefined) !== (b.open === true)) found.push('open');
  // Each body block's first word the writer wrote that is no word of its markup, the summary or a block before.
  const words = wordsIn(textOf(writer, output));
  const present = new Set(words);
  const before = new Set([...markupWords(writer), ...summary]);
  const seq = [...summary];
  asList(fieldOf(b, 'blocks')).forEach((block, i) => {
    const own = wordsIn(stringsOf(block).join(' ')).filter((w) => !before.has(w));
    const first = own.find((w) => present.has(w));
    // A block the writer says it did not write (SSML's code) owes no word.
    const said = lost.some((p) => new RegExp(`^/blocks/0/(blocks|children)/${i}(/|$)`).test(p));
    if (first) seq.push(first);
    else if (own.length && !said && !found.includes('body')) found.push('body');
    for (const w of own) before.add(w);
  });
  if (follows(words, seq) !== -1) found.push('order');
  return found;
}

/* ── the expandables ── */

const t = (value) => [{ type: 'text', value }];
const p = (value) => ({ type: 'paragraph', content: t(value) });
// The one the pinned test names: open, a list and a code block in its body.
const TRACE = {
  type: 'expandable',
  summary: 'Show the trace',
  open: true,
  blocks: [p('First lines'), { type: 'list', items: [t('apple pie'), t('plum jam')] }, { type: 'code', lang: 'js', value: 'let zeta = 1' }],
};
const CLOSED = { type: 'expandable', summary: 'Folded notes', open: false, blocks: [p('Hidden steps'), { type: 'code', value: 'echo quartz' }] };
const IN_ITEM = { type: 'list', items: [{ content: t('Before you start'), children: [{ type: 'expandable', summary: 'Pack light', blocks: [p('Leave the rest')] }] }] };
const NESTED = {
  type: 'expandable',
  summary: 'Outer fold',
  blocks: [p('Read on'), { type: 'expandable', summary: 'Inner fold', open: true, blocks: [p('Deep words')] }, p('Outer tail')],
};
// A summary is plain text: its Markdown and HTML characters are words to escape, not marks.
const MARKED = { type: 'expandable', summary: 'Read the *notes* & [guide](https://example.com) <b>now</b>', blocks: [p('Kept as written')] };
const OWN = { 'open with a list and code': [TRACE], closed: [CLOSED], 'in a list item': [IN_ITEM], 'two nested': [NESTED], 'a summary with marks and a link': [MARKED] };

/** Every expandable of every shared case, golden and this test's own, as { where, expandable }, each once. */
async function sharedExpandables() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their expandables only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, blocks] of Object.entries(OWN)) docs.push([`this test: ${name}`, blocks]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    // A generated case past KEEP_BYTES (the text-work ones) would write each of its expandables again whole.
    if (JSON.stringify(blocks).length > KEEP_BYTES) continue;
    for (const [path, expandable] of expandablesIn(blocks)) {
      const key = JSON.stringify(expandable);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, expandable });
    }
  }
  return out;
}

test('every writer marks each expandable summary as its format does, writes its body after it in order and keeps open where the format can, or a listed row excuses it', async () => {
  const expandables = await sharedExpandables();
  assert.ok(expandables.length >= 8, `${expandables.length} expandables`);
  assert.ok(expandables.some(({ expandable }) => expandable.open === true) && expandables.some(({ expandable }) => expandable.open !== true), 'open and closed');
  for (const place of [/^\/\d+ of /, /\/items\//, /\/blocks\/\d+ of /, /\/tabs\//]) assert.ok(expandables.some(({ where }) => place.test(where)), `no expandable at ${place}`);
  assert.ok(expandables.filter(({ where }) => !where.includes(' of this test: ')).length >= 3, 'the shared cases and goldens hold expandables');

  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of ALL.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(MARKS[writer.name], `${writer.name}: say in MARKS how its format marks an expandable's summary, or name it in UNREAD with why`);
    let n = 0;
    for (const { where, expandable } of expandables) {
      for (const what of wrongs(writer, expandable)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name}: the ${what} of the expandable at ${where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} expandables lose their summary, body, open state or order`);
  // No skip-pass (Z8): each writer read every expandable.
  assert.deepEqual([...read].filter(([, n]) => n < expandables.length).map(([w]) => w), [], 'a writer read too few expandables');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no expandable needs: take them out');
  for (const [, , why] of EXCUSED) assert.ok(nonblank(why), 'each excused row says why');
});

test('an open expandable "Show the trace" folds open in HTML, email, GitLab Markdown and AsciiDoc, toggles in Notion Markdown, expands in Confluence, and is its summary line then its body in plain text and chat', () => {
  const out = (name) => ALL.find((w) => w.name === name).write([TRACE]).output;
  assert.match(out('HTML'), /^<details open class="bp-expandable"><summary>Show the trace<\/summary><div class="bp-expandable__body"><p>First lines<\/p>/);
  assert.match(out('email'), /<details open style="[^"]*"><summary style="cursor:pointer;font-weight:bold">Show the trace<\/summary><div style="margin-top:8px"><p style="[^"]*">First lines<\/p><ul /);
  assert.ok(out('GitLab Markdown').startsWith('<details open><summary>Show the trace</summary>\n\nFirst lines\n\n- apple pie\n'), out('GitLab Markdown'));
  assert.ok(out('AsciiDoc').startsWith('.Show the trace\n[%collapsible%open]\n====\nFirst lines\n'), out('AsciiDoc'));
  assert.ok(out('Notion Markdown').startsWith('- ▸ Show the trace\n\n  First lines\n\n  - apple pie\n'), out('Notion Markdown'));
  assert.ok(out('Confluence').startsWith('<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Show the trace</ac:parameter><ac:rich-text-body><p>First lines</p>'), out('Confluence'));
  for (const name of ['plain text', 'Slack messages', 'Discord messages']) assert.ok(out(name).startsWith('Show the trace\n\nFirst lines\n\n- apple pie\n'), `${name}: ${out(name)}`);
  // Closed, it folds shut.
  const closed = (name) => ALL.find((w) => w.name === name).write([CLOSED]).output;
  assert.match(closed('email'), /^<div style="[^"]*"><details style="/);
  assert.match(closed('AsciiDoc'), /^\.Folded notes\n\[%collapsible\]\n/);
});
