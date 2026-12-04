// Every writer keeps an expandable's summary, body and open state: each expandable with a summary
// in the shared cases (fixtures/), in the goldens and in this test's own (open and closed, a body
// with a list and a code block, one in a list item, two nested, a summary with marks and a link)
// is written by every writer in the registry (scripts/lib/writers.mjs), the email body and the
// Notion and GitLab flavours of Markdown. The output is read back in its format's way: <summary>
// in <details> in HTML, email and GitLab Markdown, the - ▸ toggle line in Notion Markdown, the
// expand macro's title in Confluence, .Title over [%collapsible] in AsciiDoc, a <sidebar> title in
// DocBook, a bold line in LaTeX, man, rst, Org and the other markups, a line of its own in plain
// text and chat. The summary's words must be the marked words, the body's blocks must follow in
// order, and open must come out where the format carries it (<details open>, [%collapsible%open]).
// The word test (writers-keep-words.test.mjs) passes a writer that runs the summary into the body
// or drops the open state; this one does not. An expandable with no summary has none to mark.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, opmlText } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { toEmailHtml, toMarkdown } from './index.js';
import { fieldOf } from './read-aliases.js';
import { isMap, nonblank, str } from './util.js';

// The writers of expandables that are no registry writer: the email body, and the two Markdown
// flavours that fold one (GitLab's <details>, which GitHub reads too, and Notion's toggle).
const EXTRA = [
  { name: 'email', writes: 'html', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  { name: 'GitLab Markdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { flavor: 'gitlab' }) }) },
  { name: 'Notion Markdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { flavor: 'notion' }) }) },
];
const ALL = [...WRITERS, ...EXTRA];

// What a writer gets wrong of an expandable, each with why: [writer, 'mark' | 'body' | 'open', why].
// This list only shrinks: each row must excuse an expandable in this run.
const EXCUSED = [
  ['OPML', 'mark', 'an expandable is one outline of its plain text, so the summary runs into the words of its body on one line; an outline holding its body as child outlines would mark it'],
  ['editor source', 'mark', "the synced editor's source mode (packages/editor, decision 0012) keeps a list item's words only, so an expandable in a list item is gone on read back; Barkpark writes it, so the fix lands there first"],
];

// The writers whose format folds an expandable: none of them may be excused.
const FOLDING = ['HTML', 'HTML page', 'HTML with field and embed blocks', 'email', 'GitLab Markdown', 'Notion Markdown', 'Confluence', 'AsciiDoc'];

/* ── how each format reads back ── */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const entities = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => point(parseInt(n, 16)))
    .replace(/&(\w+);/g, (_, e) => ENTITIES[e] ?? ' ');
// A CDATA section (Confluence's code macro) is its text; any other tag a space.
const markup = (s) => entities(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, ' $1 ').replace(/<[^>]*>/g, ' '));
const escaped = (s) => s.replace(/(?<!\\)<[A-Za-z/][^>]*>/g, ' ').replace(/\\(.)/g, '$1');
const DECODE = {
  html: markup,
  xml: markup,
  docbook: markup,
  dita: markup,
  ssml: markup,
  mjml: markup,
  revealjs: markup,
  textile: markup,
  markdown: escaped,
  discord: escaped,
  typst: escaped,
  rst: (s) => s.replace(/\\(.)/g, '$1'),
  wikitext: (s) => markup(s.replace(/<nowiki>([\s\S]*?)<\/nowiki>/g, (_, x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;'))),
  slack: (s) => entities(s.replace(/<[^|>]*\|([^>]*)>/g, '$1').replace(/<[^>]*>/g, ' ')),
  latex: (s) => s.replace(/\\([&%$#_{}])/g, '$1'),
  roff: (s) => s.replace(/^\.[A-Z]{2}\b.*$/gm, ' ').replace(/\\f\[\w*\]|\\&/g, '').replace(/\\\[\w+\]/g, ' ').replace(/\\-/g, '-'),
};
const decode = (writer, s) => (DECODE[writer.writes] ?? ((x) => x))(s);

// Each writer: the mark its format gives a summary, as a global pattern whose `s` group is the
// summary and whose `open` group, where the format carries it, is there when the expandable opens
// shown; `text` first turns the output into the text a reader sees. round-trip Markdown and
// editor source read their output back as blocks instead.
const READ_BACK = 'read back';
const bold2 = { re: /\*\*(?<s>.+)\*\*/g };
const bold1 = { re: /\*(?<s>.+)\*/g };
const line = { re: /^[ \t]*(?<s>\S.*)$/gm };
const details = { re: /<details(?<open> open)? class="bp-expandable"><summary>(?<s>[\s\S]*?)<\/summary>/g };
const strong = { re: /<strong>(?<s>[\s\S]*?)<\/strong>/g };
const MARK = {
  'readable Markdown': bold2,
  'editor export': bold2,
  reStructuredText: bold2,
  Org: bold1,
  Jira: bold1,
  Textile: bold1,
  Typst: bold1,
  // Formats with no folding and no bold: the summary is a line of its own, before the body.
  'plain text': line,
  'Slack messages': line,
  'Discord messages': line,
  'search chunks': { ...line, text: chunkText },
  OPML: { ...line, text: opmlText },
  SSML: { re: /<p>(?<s>[\s\S]*?)<\/p>/g },
  LaTeX: { re: /\\textbf\{(?<s>.*)\}/g },
  'man page': { re: /\\f\[B\](?<s>.*?)\\f\[R\]/g },
  wikitext: { re: /(?:'''|<b>)(?<s>.+)(?:'''|<\/b>)/g },
  BBCode: { re: /\[b\](?<s>[\s\S]*?)\[\/b\]/g },
  MJML: strong,
  'reveal.js': strong,
  DocBook: { re: /<sidebar><title>(?<s>[\s\S]*?)<\/title>/g },
  DITA: { re: /<div outputclass="expandable"><p><b>(?<s>[\s\S]*?)<\/b><\/p>/g },
  Confluence: { re: /<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">(?<s>[\s\S]*?)<\/ac:parameter>/g },
  AsciiDoc: { re: /^\.(?<s>.+)\n\[%collapsible(?<open>%open)?\]\n=+$/gm },
  HTML: details,
  'HTML page': details,
  'HTML with field and embed blocks': details,
  email: { re: /<details(?<open> open)?[^>]*><summary[^>]*>(?<s>[\s\S]*?)<\/summary>/g },
  'GitLab Markdown': { re: /<details(?<open> open)?><summary>(?<s>[\s\S]*?)<\/summary>/g },
  'Notion Markdown': { re: /^[ \t]*- ▸ (?<s>.+)$/gm },
  'round-trip Markdown': READ_BACK,
  'editor source': READ_BACK,
};
// The writers whose format says whether an expandable opens shown.
const carriesOpen = (name) => MARK[name] === READ_BACK || /\(\?<open>/.test(MARK[name].re.source);

/* ── words ── */

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const NOT_WORDS = new Set(['type', '_type', 'id', 'href', 'src', 'url', 'marks', 'attrs', 'role', 'lang', 'language', 'locked']);
function stringsOf(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) stringsOf(y, out);
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) if (!NOT_WORDS.has(k)) stringsOf(v, out);
  return out;
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const same = (a, b) => a.length === b.length && a.every((w, i) => w === b[i]);
/** Whether `seq` follows in `words`, in order. */
function follows(words, seq) {
  let at = 0;
  for (const w of seq) {
    while (at < words.length && words[at] !== w) at++;
    if (at++ === words.length) return false;
  }
  return true;
}
/** The words of an expandable's body, its blocks under either name (blocks; children is its old name). */
const bodyWords = (b) => wordsIn(stringsOf(fieldOf(b, 'blocks')).join(' '));

/** Every expandable in `x`, as [path, expandable]. */
function expandablesIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => expandablesIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'expandable') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) expandablesIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** The first mark in `output` whose words are the summary's: { open, after }, the output after it; null when none. */
function marked(writer, output, summary) {
  const { re, text = (s) => s } = MARK[writer.name];
  const out = text(output);
  for (const m of out.matchAll(re)) {
    if (same(wordsIn(decode(writer, m.groups.s)), summary)) return { open: m.groups.open !== undefined, after: out.slice(m.index + m[0].length) };
  }
  return null;
}

/** What `writer` gets wrong of expandable `b` at `at` in `blocks`: a list of 'mark', 'body' and 'open'; null when it says it lost it. */
function wrongs(writer, b, blocks, at) {
  const summary = wordsIn(oneLine(b.summary));
  const body = bodyWords(b);
  const { output, readBack, lost = [] } = writer.write(blocks);
  if (lost.some((path) => `/blocks${at}/`.startsWith(`${path}/`))) return null;
  // A part of the body the writer says it did not write (SSML's code) is not held against it.
  const bodyLost = lost.some((path) => path.startsWith(`/blocks${at}/`));
  let got;
  if (MARK[writer.name] === READ_BACK) {
    const read = expandablesIn(readBack).map(([, x]) => x).find((x) => same(wordsIn(oneLine(x.summary)), summary));
    got = read && { open: read.open === true, words: bodyWords(read) };
  } else {
    const m = marked(writer, output, summary);
    got = m && { open: m.open, words: wordsIn(decode(writer, m.after)) };
  }
  if (!got) return ['mark'];
  const found = [];
  if (!bodyLost && !follows(got.words, body)) found.push('body');
  if (carriesOpen(writer.name) && got.open !== (b.open === true)) found.push('open');
  return found;
}

/* ── the expandables ── */

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const x = (summary, blocks, extra) => ({ type: 'expandable', summary, blocks, ...extra });
const OWN = {
  'open true': [x('Show the build log', [p('The build ran for two minutes.')], { open: true })],
  'open false': [x('Hide the old notes', [p('These notes are out of date.')], { open: false })],
  'a list and a code block in the body': [
    x('How to install', [
      p('First get the tools.'),
      { type: 'list', items: [{ content: [t('Clone the repository')] }, { content: [t('Install the packages')] }] },
      { type: 'code', lang: 'bash', value: 'npm install\nnpm run build' },
    ]),
  ],
  'in a list item': [{ type: 'list', items: [{ content: [t('Before you start')], children: [x('Check the version', [p('Run it with the version flag.')])] }] }],
  'two nested': [x('Outer checks', [p('Before the inner one.'), x('Inner checks', [p('Deep inside words.')], { open: true }), p('After the inner one.')])],
  'a summary with marks and a link': [x('Read the *setup* notes at https://example.com/setup', [p('Then come back here.')])],
};

/** Every expandable with a summary in the shared cases, goldens and this test's own, as { where, expandable, blocks, at }, each once. */
async function sharedExpandables() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, blocks] of Object.entries(OWN)) docs.push([`this test: ${name}`, blocks]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    if (JSON.stringify(blocks).length > KEEP_BYTES) continue;
    for (const [path, expandable] of expandablesIn(blocks)) {
      if (nonblank(expandable.summary) === '') continue;
      const key = JSON.stringify(expandable);
      if (seen.has(key)) continue;
      seen.add(key);
      // A shared expandable is written alone; this test's own are written whole, so the one in a list item is read there.
      const own = doc.startsWith('this test: ');
      out.push({ where: `${path} of ${doc}`, expandable, blocks: own ? blocks : [expandable], at: own ? path : '/0' });
    }
  }
  return out;
}

test('every writer marks each expandable summary as its summary, its body after it in order, its open state where the format has one, or a listed row excuses it', async () => {
  const all = await sharedExpandables();
  assert.ok(all.length >= 8, `${all.length} expandables`);
  assert.ok(all.filter(({ where }) => !where.includes(' of this test: ')).length >= 2, 'the shared cases and goldens hold expandables');
  assert.ok(all.some(({ where }) => where.includes('goldens/')), 'a golden expandable');
  assert.ok(all.some(({ expandable }) => expandable.open === true), 'an expandable that opens shown');
  assert.ok(all.some(({ where }) => /\/items\//.test(where)), 'an expandable in a list item');
  assert.ok(all.some(({ where }) => /\/blocks\/\d+ of this test: /.test(where)), 'an expandable inside another');

  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of ALL) {
    assert.ok(MARK[writer.name], `${writer.name}: say in MARK how its format marks an expandable's summary`);
    let n = 0;
    for (const { where, expandable, blocks, at } of all) {
      const found = wrongs(writer, expandable, blocks, at);
      if (found === null) continue;
      n++;
      for (const what of found) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name}: the ${what} of the expandable at ${where}`);
      }
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} expandables lose their summary's mark, their body or their open state`);
  // No skip-pass (Z8): each writer read most expandables.
  assert.deepEqual([...read].filter(([, n]) => n < all.length / 2).map(([w]) => w), [], 'a writer read too few expandables');
  assert.deepEqual(Object.keys(MARK).filter((name) => !ALL.some((w) => w.name === name)), [], 'MARK names a writer the registry does not have');
  assert.deepEqual(EXCUSED.filter(([, , why]) => nonblank(why).length < 20).map(([w, a]) => `${w} ${a}`), [], 'excused rows with no why');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no expandable needs: take them out');
});

test('the formats that fold an expandable keep it whole, open state too where they have one: none is excused', () => {
  assert.deepEqual(EXCUSED.filter(([w]) => FOLDING.includes(w)).map(([w, a]) => `${w} ${a}`), []);
  for (const name of ['HTML', 'HTML page', 'HTML with field and embed blocks', 'email', 'GitLab Markdown', 'AsciiDoc']) assert.ok(carriesOpen(name), name);
  for (const name of FOLDING) assert.ok(ALL.some((w) => w.name === name), name);
});

test('the reader catches a summary written as a plain paragraph, a body left out and an open state dropped', () => {
  const [b] = OWN['open true'];
  const html = ALL.find((w) => w.name === 'HTML');
  const flat = { ...html, write: () => ({ output: '<p><strong>Show the build log</strong></p><p>The build ran for two minutes.</p>' }) };
  assert.deepEqual(wrongs(flat, b, [b], '/0'), ['mark']);
  const shut = { ...html, write: () => ({ output: '<details class="bp-expandable"><summary>Show the build log</summary><div class="bp-expandable__body"></div></details>' }) };
  assert.deepEqual(wrongs(shut, b, [b], '/0'), ['body', 'open']);
  const asciidoc = ALL.find((w) => w.name === 'AsciiDoc');
  const closed = { ...asciidoc, write: () => ({ output: '.Show the build log\n[%collapsible]\n====\nThe build ran for two minutes.\n====\n' }) };
  assert.deepEqual(wrongs(closed, b, [b], '/0'), ['open']);
});

test('AsciiDoc and email write an expandable that opens shown as open, and one that does not as closed', () => {
  const write = (name, blocks) => ALL.find((w) => w.name === name).write(blocks).output;
  assert.match(write('AsciiDoc', OWN['open true']), /^\.Show the build log\n\[%collapsible%open\]\n====\nThe build ran for two minutes\.\n====$/m);
  assert.match(write('AsciiDoc', OWN['open false']), /^\.Hide the old notes\n\[%collapsible\]\n====\nThese notes are out of date\.\n====$/m);
  assert.match(write('email', OWN['open true']), /<details open style="[^"]*"><summary style="[^"]*">Show the build log<\/summary><p style="[^"]*">The build ran for two minutes\.<\/p><\/details>/);
  assert.match(write('email', OWN['open false']), /<details style="[^"]*"><summary style="[^"]*">Hide the old notes<\/summary><p style="[^"]*">These notes are out of date\.<\/p><\/details>/);
});
