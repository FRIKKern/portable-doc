// Every writer marks a blockquote as a quote and keeps its source: each blockquote in the shared
// cases (fixtures/), in the goldens and in this test's own (marks and a link inside, attribution
// only, cite only, in a list item, a source with < and &) is written by every writer in the
// registry (scripts/lib/writers.mjs). The output is read back in its format's way: > in Markdown,
// <blockquote> in HTML, email and Confluence, quote in LaTeX, ____ in AsciiDoc, #+begin_quote in Org,
// quotation marks in plain text, and so on. The quote's words must be inside that mark, and its
// source (cite; attribution is cite's old name, packages/text/alias-table.js) must come out whole,
// where the format puts a quote's source. The word test (writers-keep-words.test.mjs) passes a
// writer that prints the words as a plain paragraph and drops the source; this one does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, opmlText, rtfText } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { toEmailHtml } from './index.js';
import { fieldOf } from './read-aliases.js';
import { isMap, nonblank } from './util.js';

// The writer of quotes that is no registry writer: the email body.
const EXTRA = [{ name: 'email', writes: 'html', write: (blocks) => ({ output: toEmailHtml(blocks) }) }];
const ALL = [...WRITERS, ...EXTRA];

// What a writer gets wrong of a quote, each with why: [writer, 'mark' | 'words' | 'source', why].
// This list only shrinks: each row must excuse a quote in this run.
const EXCUSED = [
  ['SSML', 'mark', 'SSML 1.1 has no quote element: a quote is spoken as its paragraphs, its source as one more, so nothing tells a listener where the quote is'],
  ['editor source', 'source', "the synced editor's source mode (packages/editor, decision 0012) reads a blank cite back as no source, where the others fall back to attribution; Barkpark writes it, so the fix lands there first"],
  ['editor source', 'mark', "the synced editor's source mode (packages/editor, decision 0012) keeps a list item's words only, so a quote in a list item is gone on read back; Barkpark writes it, so the fix lands there first"],
  ['editor export', 'source', "the synced editor's Markdown (packages/editor, decision 0012) reads a blank cite as no source, where the others fall back to attribution; Barkpark writes it, so the fix lands there first"],
];

/* ── how each format reads back ── */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const entities = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => point(parseInt(n, 16)))
    .replace(/&(\w+);/g, (_, e) => ENTITIES[e] ?? ' ');
// Each format's text: what a reader of it sees. A < or & left bare where the format reads it as
// markup comes out changed, so the source no longer matches.
const markup = (s) => entities(s.replace(/<[^>]*>/g, ' '));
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
  rtf: rtfText,
  // A <nowiki> run is read as it stands: its < is no tag.
  wikitext: (s) => markup(s.replace(/<nowiki>([\s\S]*?)<\/nowiki>/g, (_, x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;'))),
  // <url|text> is a link's text; any other <…> is markup.
  slack: (s) => entities(s.replace(/<[^|>]*\|([^>]*)>/g, '$1').replace(/<[^>]*>/g, ' ')),
  // A bare & is LaTeX's column break, never the character.
  latex: (s) => s.replace(/(?<!\\)&/g, '\u0000').replace(/\\([&%$#_{}])/g, '$1'),
  roff: (s) => s.replace(/^\.[A-Z]{2}\b.*$/gm, ' ').replace(/\\f\[\w*\]|\\&/g, '').replace(/\\\[\w+\]/g, ' ').replace(/\\-/g, '-'),
};
const decode = (writer, s) => (DECODE[writer.writes] ?? ((x) => x))(s);

/** The first quote's mark in `re`'s match: body, then source; the source split off at its last dash line. */
const dashed = (re, dash) => (out) => {
  const m = re.exec(out);
  if (!m) return null;
  const at = m[1].lastIndexOf(dash);
  return at === -1 ? { body: m[1], source: '' } : { body: m[1].slice(0, at), source: m[1].slice(at + dash.length) };
};
/** A Markdown quote: its lines behind >, in every message a chat cut it into; its last paragraph the source when it opens with —. */
const markdownQuote = (out) => {
  const lines = out.split('\n').filter((l) => /^[ \t]*>/.test(l)).map((l) => l.replace(/^[ \t]*> ?/, ''));
  return lines.length ? dashed(/^([\s\S]*)$/, '\n— ')(`\n${lines.join('\n')}`) : null;
};
const plainQuote = dashed(/(“[\s\S]*)/, '— ');
const htmlQuote = (rootRe) => (out) => {
  const m = rootRe.exec(out);
  if (!m) return null;
  const cite = /<cite\b[^>]*>([\s\S]*?)<\/cite>/.exec(m[1]);
  return cite ? { body: m[1].slice(0, cite.index), source: cite[1] } : dashed(/^([\s\S]*)$/, '— ')(m[1]);
};
const ownSource = (re) => (out) => {
  const m = re.exec(out);
  return m ? { source: m[1] ?? '', body: m[2] } : null;
};
// Each writer: (output) → { body, source } of its first quote, or null when it marks none.
// round-trip Markdown and editor source read their output back as blocks instead.
const READ_BACK = 'read back';
const QUOTE = {
  'readable Markdown': markdownQuote,
  'editor export': markdownQuote,
  'Slack messages': markdownQuote,
  'Discord messages': markdownQuote,
  'round-trip Markdown': READ_BACK,
  'editor source': READ_BACK,
  // Plain text and what is written as it: the words in quotation marks, the source after a dash.
  'plain text': plainQuote,
  OPML: (out) => plainQuote(opmlText(out)),
  'search chunks': (out) => plainQuote(chunkText(out)),
  LaTeX: dashed(/\\begin\{quote\}([\s\S]*)\\end\{quote\}/, '--- '),
  'man page': dashed(/^\.RS\n([\s\S]*)^\.RE$/m, '\\[em] '),
  reStructuredText: dashed(/^[ \t]*\.\.\n\n((?:[ \t]{3,}.*\n?|\n)+)/m, '-- '),
  Org: dashed(/#\+BEGIN_QUOTE\n([\s\S]*?)#\+END_QUOTE/i, '— '),
  Jira: dashed(/\{quote\}([\s\S]*?)\{quote\}/, '— '),
  BBCode: dashed(/\[quote\]([\s\S]*?)\[\/quote\]/, '— '),
  // RTF: paragraphs in the Quote style, indented a half inch on both sides; the source the last, after an em dash.
  RTF: dashed(/((?:^\\pard\\plain\\s7[^ ]*\\ri720.*\n?)+)/m, '\\u8212? '),
  Textile: dashed(/^bq\. ((?:.+\n?)+)/m, '— '),
  wikitext: dashed(/<blockquote>([\s\S]*?)<\/blockquote>/, '<br />— '),
  Confluence: dashed(/<blockquote>([\s\S]*?)<\/blockquote>/, '<p>— '),
  MJML: dashed(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/, '<br/>\n— '),
  'reveal.js': dashed(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/, '<br/>\n— '),
  email: dashed(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/, '<br>— '),
  HTML: htmlQuote(/<blockquote class="bp-blockquote">([\s\S]*?)<\/blockquote>/),
  'HTML page': htmlQuote(/<blockquote class="bp-blockquote">([\s\S]*?)<\/blockquote>/),
  'HTML with field and embed blocks': htmlQuote(/<blockquote class="bp-blockquote">([\s\S]*?)<\/blockquote>/),
  DITA: htmlQuote(/<lq>([\s\S]*?)<\/lq>/),
  // Formats with a place for the source in the quote's own markup, which they show after it.
  DocBook: ownSource(/<blockquote>(?:<attribution>([\s\S]*?)<\/attribution>)?([\s\S]*?)<\/blockquote>/),
  AsciiDoc: ownSource(/^(?:\[quote(?:,(.*))?\]\n)?____\n([\s\S]*?)\n____$/m),
  Typst: ownSource(/#quote\(block: true(?:, attribution: \[((?:\\.|[^\]\\])*)\])?\)\[([\s\S]*)\]/),
  SSML: () => null,
};

/* ── words ── */

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const NOT_WORDS = new Set(['type', '_type', 'id', 'href', 'src', 'url', 'marks', 'attrs', 'role', 'cite', 'attribution', 'locked']);
function stringsOf(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) stringsOf(y, out);
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) if (!NOT_WORDS.has(k)) stringsOf(v, out);
  return out;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
/** A quote's source as the writers read it: cite, else its old name attribution. */
const sourceOf = (b) => oneLine(nonblank(fieldOf(b, 'cite')));
/** Whether `seq` follows in `words`, in order. */
function follows(words, seq) {
  let at = 0;
  for (const w of seq) {
    while (at < words.length && words[at] !== w) at++;
    if (at++ === words.length) return false;
  }
  return true;
}

/** Every blockquote in `x`, as [path, quote]. */
function quotesIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => quotesIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'blockquote') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) quotesIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** What `writer` gets wrong of quote `b` at `at` in `blocks`: a list of 'mark', 'words' and 'source'; null when it says it lost the quote. */
function wrongs(writer, b, blocks, at) {
  const words = wordsIn(stringsOf([b.content, b.text]).join(' '));
  const source = sourceOf(b);
  const { output, readBack, lost = [] } = writer.write(blocks);
  if (lost.some((path) => `/blocks${at}/`.startsWith(`${path}/`))) return null;
  const read = QUOTE[writer.name] === READ_BACK ? quotesIn(readBack)[0]?.[1] : null;
  const got = read ? { body: stringsOf([read.content, read.text]).join(' '), source: sourceOf(read) } : QUOTE[writer.name] === READ_BACK ? null : QUOTE[writer.name](output);
  if (!got) return ['mark'];
  const found = [];
  if (!follows(wordsIn(read ? got.body : decode(writer, got.body)), words)) found.push('words');
  if (source && oneLine(read ? got.source : decode(writer, got.source)) !== source) found.push('source');
  return found;
}

/* ── the quotes ── */

const t = (value, marks) => ({ type: 'text', value, ...(marks && { marks }) });
const q = (content, extra) => ({ type: 'blockquote', content, ...extra });
// A source with < and &, which markup formats must escape.
const ESCAPE = q([t('Keep it plain')], { cite: 'Ann <B> & Co' });
const OWN = {
  'marks and a link inside': [q([t('Read the '), t('guide', [{ type: 'link', href: 'https://example.com/guide' }, 'em']), t(' and '), t('stay', ['strong']), t(' calm')], { cite: 'Grace Hopper' })],
  'attribution only': [q([t('Ship it today')], { attribution: 'Margaret Hamilton' })],
  'cite only, an address': [q([t('Write the test first')], { cite: 'https://example.com/talks/testing' })],
  'in a list item': [{ type: 'list', items: [{ content: [t('Before you start')], children: [q([t('Measure twice')], { cite: 'Old Carpenter' })] }] }],
  'a source with < and &': [ESCAPE],
};

/** Every blockquote of every shared case, golden and this test's own, as { where, quote, blocks }, each once. */
async function sharedQuotes() {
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
    // A generated case past KEEP_BYTES (the text-work ones) would write each of its quotes again whole.
    if (JSON.stringify(blocks).length > KEEP_BYTES) continue;
    for (const [path, quote] of quotesIn(blocks)) {
      const key = JSON.stringify(quote);
      if (seen.has(key)) continue;
      seen.add(key);
      // A shared quote is written alone; this test's own are written whole, so the one in a list item is read there.
      const own = doc.startsWith('this test: ');
      out.push({ where: `${path} of ${doc}`, quote, blocks: own ? blocks : [quote], at: own ? path : '/0' });
    }
  }
  return out;
}

test('every writer marks each blockquote as a quote, its words inside, its source kept whole, or a listed row excuses it', async () => {
  const quotes = await sharedQuotes();
  assert.ok(quotes.length >= 30, `${quotes.length} quotes`);
  assert.ok(quotes.filter(({ where }) => !where.includes(' of this test: ')).length >= 20, 'the shared cases and goldens hold quotes');
  assert.ok(quotes.some(({ where }) => where.includes('goldens/')), 'a golden quote');
  assert.ok(quotes.some(({ quote }) => quote.attribution !== undefined && quote.cite === undefined), 'a quote with attribution only');
  assert.ok(quotes.some(({ where }) => /\/items\//.test(where)), 'a quote in a list item');

  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of ALL) {
    assert.ok(QUOTE[writer.name], `${writer.name}: say in QUOTE how its format marks a quote and where its source goes`);
    let n = 0;
    for (const { where, quote, blocks, at } of quotes) {
      const found = wrongs(writer, quote, blocks, at);
      if (found === null) continue;
      n++;
      for (const what of found) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name}: the ${what} of the quote at ${where}`);
      }
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} quotes lose their mark, words or source`);
  // No skip-pass (Z8): each writer read most quotes.
  assert.deepEqual([...read].filter(([, n]) => n < quotes.length / 2).map(([w]) => w), [], 'a writer read too few quotes');
  assert.deepEqual(Object.keys(QUOTE).filter((name) => !ALL.some((w) => w.name === name)), [], 'QUOTE names a writer the registry does not have');
  assert.deepEqual(EXCUSED.filter(([, , why]) => nonblank(why).length < 20).map(([w, a]) => `${w} ${a}`), [], 'excused rows with no why');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no quote needs: take them out');
});

test('a source with < and & comes out escaped where the format reads them as markup: the reader would catch them bare', () => {
  // Each format whose reader above turns a bare <B> or & into something else, as the format does.
  const NEEDS = ['html', 'xml', 'docbook', 'dita', 'ssml', 'mjml', 'revealjs', 'textile', 'markdown', 'discord', 'typst', 'wikitext', 'slack', 'latex'];
  for (const writes of NEEDS) assert.notEqual(decode({ writes }, ESCAPE.cite), ESCAPE.cite, `${writes}: a bare < or & would pass`);
  for (const writer of ALL.filter((w) => NEEDS.includes(w.writes) && typeof QUOTE[w.name] === 'function')) {
    const got = QUOTE[writer.name](writer.write([ESCAPE]).output);
    if (got === null) continue;
    assert.equal(oneLine(decode(writer, got.source)), ESCAPE.cite, `${writer.name}: ${got.source}`);
  }
});

test('the plain text, Markdown and HTML of a quote read as a quote, then its source', () => {
  const out = (name) => ALL.find((w) => w.name === name).write(OWN['attribution only']).output;
  assert.equal(out('plain text'), '“Ship it today”\n— Margaret Hamilton\n');
  assert.equal(out('readable Markdown'), '> Ship it today\n>\n> — Margaret Hamilton\n');
  assert.equal(out('HTML'), '<blockquote class="bp-blockquote"><p>Ship it today</p><cite class="bp-blockquote__cite">Margaret Hamilton</cite></blockquote>');
});
