// Every writer shows a doc's title once and its language where the format has a place for it.
// The title sits in the format's title place (an HTML page's <title>, LaTeX's \title, an EPUB's
// dc:title, round-trip Markdown's front matter, a man page's .TH) or is shown in the body (a Word
// Title line, LaTeX's \maketitle, a man page's NAME). One rule for a writer that shows it in the
// body: not when the doc's first block is a heading that says it already, so it is never shown
// twice. The language: an HTML page's lang, LaTeX's babel option, an EPUB's dc:language and its
// pages' lang, Word's w:lang, round-trip Markdown's front matter. Each writer in the registry
// (scripts/lib/writers.mjs) is read, with the LaTeX article, Word and EPUB the CLI writes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WRITERS, rtfText, ssmlText } from '../../scripts/lib/writers.mjs';
import { toDocx } from '../cli/docx.js';
import { unzip } from '../cli/zip.js';
import { toLatex } from './index.js';

const TITLE = 'Veiledning';
const t = (value) => [{ type: 'text', value }];
const para = { type: 'paragraph', content: t('Les dette først.') };
const DOCS = {
  'a doc titled Veiledning with no heading': { title: TITLE, meta: { lang: 'nb' }, blocks: [para] },
  'a doc whose h1 is its title': { title: TITLE, meta: { lang: 'nb' }, blocks: [{ type: 'heading', level: 1, content: t(TITLE) }, para] },
};

const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-title-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let books = 0;
/** The EPUB `portable-doc book` makes of `doc`, as its zip entries by name. */
function book(doc) {
  const file = path.join(tmp, `doc-${++books}.json`);
  const out = path.join(tmp, `book-${books}.epub`);
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = spawnSync(process.execPath, [bin, 'book', file, '-o', out], { cwd: path.dirname(path.dirname(bin)), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return new Map(unzip(fs.readFileSync(out)).map((e) => [e.name, e.data.toString('utf8')]));
}

// The CLI's writers that are no registry writers: render --format latex and docx, and book.
const EXTRA = [
  { name: 'LaTeX article', writes: 'latex', write: (doc) => ({ output: toLatex(doc) }) },
  { name: 'Word', writes: 'docx', write: (doc) => ({ output: new Map(unzip(toDocx(doc).data).map((e) => [e.name, e.data.toString('utf8')])) }) },
  { name: 'EPUB', writes: 'epub', write: (doc) => ({ output: book(doc) }) },
];

// Writers this test does not run, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with a title: Barkpark writes it",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with a title: Barkpark writes it",
  'Slack messages': "chat messages post a doc's blocks in a channel, which has no title or language of a doc",
  'Discord messages': "chat messages post a doc's blocks in a channel, which has no title or language of a doc",
  'search chunks': "an index's chunks are a doc's sections, each with its heading path; a chunk has no field for the doc's title or language",
};
// Checks a writer fails today, each with why. This list only shrinks: an excuse whose check passes fails the test.
const BODY = 'a body to place in a page of your own, which holds the title';
const EXCUSED = {
  'readable Markdown': { title: `${BODY}; --front-matter writes it as the title key` },
  'plain text': { title: BODY },
  LaTeX: { title: `${BODY}; the article writes \\title` },
  Confluence: { title: "the page's own title field holds it, outside the storage format" },
  HTML: { title: `${BODY}; renderPage writes <title>`, lang: '<PortableDoc> and renderPage write lang on their root; the fragment has none' },
  'HTML with field and embed blocks': { title: `${BODY}; render --standalone writes <title>`, lang: 'render --standalone writes lang on <html>; the fragment has none' },
};
// The language each writer writes for meta.lang nb, as its format names it; null: the format has no place for it.
const LANG = {
  'readable Markdown': null,
  'plain text': null,
  LaTeX: null,
  Confluence: null,
  'man page': null,
  wikitext: null,
  reStructuredText: null,
  Org: 'nb',
  AsciiDoc: 'nb',
  DocBook: 'nb',
  OPML: null,
  Jira: null,
  Typst: 'nb',
  DITA: 'nb',
  Textile: null,
  BBCode: null,
  // RTF names a language by a Windows number (\langN), not a BCP 47 tag: the writer writes none.
  RTF: null,
  SSML: 'nb',
  MJML: 'nb',
  'reveal.js': null,
  'round-trip Markdown': 'nb',
  HTML: 'nb',
  'HTML page': 'nb',
  'HTML with field and embed blocks': 'nb',
  'LaTeX article': 'norsk',
  Word: 'nb',
  EPUB: 'nb',
};

const count = (s) => s.split(TITLE).length - 1;
const textOf = (html) => html.replace(/<[^>]*>/g, '');

/* ── where each format holds the title and the language: { place, body, lang } ── */

function markdown(out) {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(out);
  const lang = front && /^lang: *["']?([^"'\n]+?)["']? *$/m.exec(front[1]);
  return { place: front ? count(front[1]) : 0, body: count(front ? out.slice(front[0].length) : out), lang: lang?.[1] ?? null };
}

function latex(out) {
  const at = out.indexOf('\\begin{document}');
  const [pre, doc] = at === -1 ? ['', out] : [out.slice(0, at), out.slice(at)];
  return { place: count(pre), body: count(doc) + (doc.includes('\\maketitle') ? 1 : 0), lang: /\\usepackage\[([^\]]+)\]\{babel\}/.exec(pre)?.[1] ?? null };
}

// A man page's .TH holds the title upper-cased; its NAME shows it.
function roff(out) {
  const lines = out.split('\n');
  const head = lines.filter((l) => l.startsWith('.TH '));
  return { place: head.join('\n').split(TITLE.toUpperCase()).length - 1, body: count(lines.filter((l) => !l.startsWith('.TH ')).join('\n')), lang: null };
}

function html(out) {
  const at = out.indexOf('<body>');
  const title = /<title>([\s\S]*?)<\/title>/.exec(out);
  return { place: title ? count(title[1]) : 0, body: count(textOf(at === -1 ? out : out.slice(at))), lang: /<html[^>]*\slang="([^"]*)"/.exec(out)?.[1] ?? null };
}

// An Org file's #+TITLE holds the title and #+LANGUAGE the language; the rest is its body.
function org(out) {
  const lines = out.split('\n');
  const place = lines.filter((l) => l.startsWith('#+TITLE: '));
  return { place: count(place.join('\n')), body: count(lines.filter((l) => !l.startsWith('#+TITLE: ')).join('\n')), lang: /^#\+LANGUAGE: (.+)$/m.exec(out)?.[1] ?? null };
}

// An AsciiDoc file's = line holds the title and :lang: the language; the rest is its body.
function asciidoc(out) {
  const lines = out.split('\n');
  const place = lines.filter((l) => l.startsWith('= '));
  return { place: count(place.join('\n')), body: count(lines.filter((l) => !l.startsWith('= ')).join('\n')), lang: /^:lang: (.+)$/m.exec(out)?.[1] ?? null };
}

// A DocBook article's <info> holds the title and its root's xml:lang the language; the rest is its body.
function docbook(out) {
  const info = /<info>([\s\S]*?)<\/info>/.exec(out);
  return { place: info ? count(info[1]) : 0, body: count(info ? out.replace(info[0], '') : out), lang: /<article[^>]*\sxml:lang="([^"]*)"/.exec(out)?.[1] ?? null };
}

const docx = (parts) => ({ place: 0, body: count(parts.get('word/document.xml')), lang: /<w:lang w:val="([^"]+)"\/>/.exec(parts.get('word/styles.xml'))?.[1] ?? null });

// The book's dc:title holds it, its one chapter's page shows it; dc:language and the page's lang say the same.
function epub(parts) {
  const opf = parts.get('EPUB/package.opf');
  const page = parts.get('EPUB/chapter-1.xhtml');
  const langs = [/<dc:language>([^<]*)</.exec(opf)?.[1], /<html[^>]*\slang="([^"]*)"/.exec(page)?.[1]];
  return { place: count(/<dc:title>([^<]*)</.exec(opf)?.[1] ?? ''), body: count(textOf(page.slice(page.indexOf('<body>')))), lang: langs[0] === langs[1] ? (langs[0] ?? null) : langs.join(' or ') };
}

// A DITA topic's own <title> holds the title and its root's xml:lang the language; the rest is its body.
function dita(out) {
  const head = /(<topic[^>]*>)\n<title>([^<]*)<\/title>/.exec(out);
  return { place: head ? count(head[2]) : 0, body: count(head ? out.replace(head[0], '') : out), lang: /<topic[^>]*\sxml:lang="([^"]*)"/.exec(out)?.[1] ?? null };
}

// An OPML outline's <head> holds the title; its outlines are the body. OPML has no place for a language.
function opml(out) {
  const head = /<head>([\s\S]*?)<\/head>/.exec(out);
  return { place: head ? count(head[1]) : 0, body: count(head ? out.replace(head[0], '') : out), lang: null };
}

// A Typst file's #set document holds the title and #set text the language; the rest is its body.
function typst(out) {
  const lines = out.split('\n');
  const set = (l) => l.startsWith('#set document(');
  return { place: count(lines.filter(set).join('\n')), body: count(lines.filter((l) => !set(l)).join('\n')), lang: /^#set text\(lang: "([^"]*)"/m.exec(out)?.[1] ?? null };
}

// MJML's <mj-title> holds the title and its root's lang the language; its body is all after </mj-head>.
function mjml(out) {
  const title = /<mj-title>([\s\S]*?)<\/mj-title>/.exec(out);
  const at = out.indexOf('</mj-head>');
  return { place: title ? count(title[1]) : 0, body: count(textOf(at === -1 ? out : out.slice(at))), lang: /^<mjml lang="([^"]*)"/.exec(out)?.[1] ?? null };
}
// reveal.js's <div class="slides"> shows the title on its title slide; its language is the page's, which a team's own page holds.
const revealjs = (out) => ({ place: 0, body: count(textOf(out)), lang: null });

// An RTF file's {\info} holds the title, the place a word processor's document properties show; the rest is its body.
const rtf = (out) => ({ place: count(/\{\\info\{\\title ((?:\\[\s\S]|[^{}\\])*)\}/.exec(out)?.[1] ?? ''), body: count(rtfText(out)), lang: null });

const READ = { markdown, text: (out) => ({ place: 0, body: count(out), lang: null }), latex, xml: (out) => ({ place: 0, body: count(out), lang: null }), roff, wikitext: (out) => ({ place: 0, body: count(out), lang: null }), rst: (out) => ({ place: 0, body: count(out), lang: null }), org, asciidoc, docbook, dita, opml, jira: (out) => ({ place: 0, body: count(out), lang: null }), typst, textile: (out) => ({ place: 0, body: count(out), lang: null }), bbcode: (out) => ({ place: 0, body: count(out), lang: null }), rtf, ssml: (out) => ({ place: 0, body: count(ssmlText(out)), lang: /<speak\b[^>]*\bxml:lang="([^"]*)"/.exec(out)?.[1] ?? null }), mjml, revealjs, html, docx, epub };

/** What `writer` gets wrong for each doc: { title: [why], lang: [why] }. */
function wrongs(writer) {
  const found = { title: [], lang: [] };
  for (const [name, doc] of Object.entries(DOCS)) {
    const { place, body, lang } = READ[writer.writes](writer.write(doc).output);
    if (place + body === 0) found.title.push(`${name}: the title is not shown`);
    if (place > 1 || body > 1) found.title.push(`${name}: the title is shown ${place} times in its place and ${body} in the body`);
    if (LANG[writer.name] !== null && lang !== LANG[writer.name]) found.lang.push(`${name}: language ${lang}, not ${LANG[writer.name]}`);
  }
  return found;
}

test('every writer shows the title once and the language where its format has a place, with only the listed excuses', () => {
  const all = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];
  const names = new Set([...WRITERS, ...EXTRA].map((w) => w.name));
  for (const list of [UNREAD, EXCUSED, LANG]) assert.deepEqual(Object.keys(list).filter((n) => !names.has(n)), [], 'names a writer there is none of');
  const bad = [];
  for (const writer of all) {
    assert.ok(READ[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    assert.ok(Object.hasOwn(LANG, writer.name), `${writer.name}: say in LANG what its language is, or null when its format has no place for one`);
    const found = wrongs(writer);
    for (const check of ['title', 'lang']) {
      const excuse = EXCUSED[writer.name]?.[check];
      if (excuse && !found[check].length) bad.push(`${writer.name}: keeps the ${check} now; take its excuse out of EXCUSED`);
      if (!excuse) bad.push(...found[check].map((why) => `${writer.name}: ${why}`));
    }
  }
  assert.deepEqual(bad, []);
});

test('a doc whose first heading says its title shows it once in the LaTeX article and in Word, and the language in each', () => {
  const [plain, headed] = Object.values(DOCS);
  const article = toLatex(headed);
  assert.ok(article.includes('\\usepackage[norsk]{babel}\n'), article);
  assert.ok(article.includes('\\title{Veiledning}') && !article.includes('\\maketitle') && article.includes('\\section{Veiledning}'), article);
  assert.ok(toLatex(plain).includes('\\begin{document}\n\\maketitle\n'), 'no heading says it: \\maketitle shows it');
  assert.ok(!toLatex({ ...plain, meta: { lang: 'constructor' } }).includes('{babel}'), 'a language babel does not name gets no babel line');
  const word = docx(EXTRA[1].write(headed).output);
  assert.deepEqual(word, { place: 0, body: 1, lang: 'nb' });
  assert.match(EXTRA[1].write(plain).output.get('word/document.xml'), /<w:pStyle w:val="Title"\/><\/w:pPr><w:r><w:t xml:space="preserve">Veiledning<\/w:t>/);
});
