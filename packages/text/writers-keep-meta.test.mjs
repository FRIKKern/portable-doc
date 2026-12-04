// Every writer keeps a doc's author, date and description where its format has a place for them,
// as writers-keep-title does the title and language: an HTML page's <meta>, LaTeX's \author and
// \date, DocBook's <info>, DITA's <prolog>, Word's and PowerPoint's docProps/core.xml, an EPUB's
// dc:creator and dc:date, AsciiDoc's and Org's header, Typst's #set document, Markdown's front
// matter, a man page's .TH, RTF's {\info}. Each value read back is the doc's own, its escapes read.
// A doc with no meta gets none written (no clock), and two runs give the same bytes. No shared case
// in fixtures/ holds meta, so the docs here are made by hand. Each writer in the registry
// (scripts/lib/writers.mjs) is read, with the CLI's LaTeX article, front matter, email, Word,
// PowerPoint and EPUB.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WRITERS, rtfText } from '../../scripts/lib/writers.mjs';
import { toDocx } from '../cli/docx.js';
import { toPptx } from '../cli/pptx.js';
import { unzip } from '../cli/zip.js';
import { frontMatter } from './front-matter.js';
import { toEmailHtml, toLatex, toMarkdown } from './index.js';

const TEXT = 'Les dette først.';
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: TEXT }] }];
const DOCS = {
  'two authors, a time with its zone and a description with < & and quotes': {
    title: 'Veiledning',
    meta: { lang: 'nb', author: ['Ada Lovelace', 'Kari Nordmann'], date: '2026-03-01T09:30:00+01:00', description: `Tips <for> R&D, "fast" & 'safe'` },
    blocks,
  },
  'one author and a day': { title: 'Veiledning', meta: { author: 'Ada Lovelace', date: '2026-03-01', description: 'A short guide.' }, blocks },
};
const BARE = { title: 'Veiledning', blocks };
const FIELDS = ['author', 'date', 'description'];

const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let books = 0;
const parts = (data) => new Map(unzip(data).map((e) => [e.name, e.data.toString('utf8')]));
/** The EPUB `portable-doc book` makes of `doc`, as its zip entries by name. */
function book(doc) {
  const file = path.join(tmp, `doc-${++books}.json`);
  const out = path.join(tmp, `book-${books}.epub`);
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = spawnSync(process.execPath, [bin, 'book', file, '-o', out], { cwd: path.dirname(path.dirname(bin)), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return parts(fs.readFileSync(out));
}

// The CLI's writers that are no registry writers.
const EXTRA = [
  { name: 'LaTeX article', write: (doc) => ({ output: toLatex(doc) }) },
  { name: 'Markdown with --front-matter', write: (doc) => ({ output: toMarkdown(doc, { frontMatter: true }) }) },
  { name: 'email body', write: (doc) => ({ output: toEmailHtml(doc) }) },
  { name: 'Word', write: (doc) => ({ output: parts(toDocx(doc).data) }) },
  { name: 'PowerPoint', write: (doc) => ({ output: parts(toPptx(doc).data) }) },
  { name: 'EPUB', write: (doc) => ({ output: book(doc) }) },
];

// Writers this test does not run, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with meta: Barkpark writes it",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with meta: Barkpark writes it",
  'Slack messages': "chat messages post a doc's blocks in a channel, which has no field for a doc's meta",
  'Discord messages': "chat messages post a doc's blocks in a channel, which has no field for a doc's meta",
  'search chunks': "an index's chunks are a doc's sections, each with its heading path; a chunk has no field for the doc's meta",
};
// Fields a format has no place for, each with why: a string for all three.
const BODY = 'a body to place in a page of your own, which holds the meta';
const NO_PLACE = {
  'readable Markdown': `${BODY}; --front-matter writes it`,
  'plain text': 'plain text has no header',
  LaTeX: `${BODY}; the article writes \\author and \\date`,
  Confluence: "the page's own fields hold it, outside the storage format",
  'man page': { author: '.TH holds a name, section, date and version; an AUTHORS section would add words to the body', description: "NAME's description is the doc's first paragraph" },
  wikitext: "a wiki page's history holds who wrote it and when; wikitext has no header",
  OPML: { description: "OPML 2.0's <head> has no field for a summary" },
  Jira: 'an issue or comment body; Jira holds who wrote it and when',
  Textile: 'Textile has no header',
  BBCode: 'a forum post; the forum holds who wrote it and when',
  SSML: 'speech has no header; a <meta> in SSML names a resource, not the text',
  MJML: { author: 'an email names its sender in the mail tool, not in MJML', date: 'an email is dated by the mail tool that sends it' },
  'reveal.js': "slides inside a page a team serves; that page's <head> holds the meta",
  HTML: `${BODY}; renderPage writes the <head>`,
  'HTML with field and embed blocks': `${BODY}; render --standalone writes the <head>`,
  'LaTeX article': { description: 'an article has no field for a summary; an abstract would add words to the body' },
  'email body': 'one column for an email body; the mail tool holds the sender and the date',
};
// Checks a writer fails today, each with why. This list only shrinks: an excuse whose check passes fails the test.
const NOT_YET = 'the writer writes none yet';
const EXCUSED = {
  'LaTeX article': { author: `\\author: ${NOT_YET}`, date: `\\date: ${NOT_YET}` },
  reStructuredText: { author: `:Authors: docinfo: ${NOT_YET}`, date: `:Date: docinfo: ${NOT_YET}`, description: `.. meta:: :description: ${NOT_YET}` },
  Org: { description: `#+DESCRIPTION: ${NOT_YET}` },
  AsciiDoc: { description: `:description: ${NOT_YET}` },
  OPML: { author: `<ownerName>: ${NOT_YET}` },
  Typst: { date: `#set document(date: datetime(...)): ${NOT_YET}`, description: `#set document(description:): ${NOT_YET}` },
  DITA: { author: `<prolog><author>: ${NOT_YET}`, date: `<prolog><critdates><created>: ${NOT_YET}`, description: "<shortdesc> holds the doc's first words, not meta.description" },
  RTF: { description: `{\\doccomm}: ${NOT_YET}` },
  MJML: { description: "<mj-preview> holds the doc's first words, not meta.description" },
  'HTML page': { author: `<meta name="author">: ${NOT_YET}`, date: `<meta name="date">: ${NOT_YET}`, description: `<meta name="description">: ${NOT_YET}` },
  Word: { author: `docProps/core.xml: ${NOT_YET}`, date: `docProps/core.xml: ${NOT_YET}`, description: `docProps/core.xml: ${NOT_YET}` },
  PowerPoint: { author: `dc:creator: ${NOT_YET}`, date: `dcterms:created: ${NOT_YET}`, description: `dc:description: ${NOT_YET}` },
  EPUB: { description: `dc:description: ${NOT_YET}` },
};
// Places a writer fills with the doc's first words when it has no meta.description: the doc's own words, not invented ones.
const FIRST_WORDS = { DITA: '<shortdesc>, the summary a DITA map shows under a link', MJML: "<mj-preview>, the line an inbox shows under an email's subject" };
// Formats whose date place holds a day, not a time: they keep meta.date's day.
const DAY_ONLY = { RTF: "{\\creatim} holds a year, month and day; the writer writes no hour", Typst: "Typst's datetime() for a document's date is a day" };

/* ── where each format holds them: { author: [names] | null, date: string | null, description: string | null } ── */

const got = (author, date, description) => ({ author: author?.length ? author : null, date: date || null, description: description || null });
const one = (re, s) => re.exec(s ?? '')?.[1] ?? null;
const all = (re, s) => [...(s ?? '').matchAll(re)].map((m) => m[1]);
const XML = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => s?.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+));/g, (_, e, n) => (e ? XML[e] : String.fromCodePoint(Number(n)))) ?? null;
const unquote = (s) => s?.replace(/\\(.)/g, '$1') ?? null;
const day = (m) => m && `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
const front = (out) => {
  const k = frontMatter(out).keys ?? {};
  return got(k.author === undefined ? null : [k.author].flat(), k.date, k.description);
};
const coreXml = (core) => got(unxml(one(/<dc:creator>([^<]*)</, core))?.split('; '), unxml(one(/<dcterms:created[^>]*>([^<]*)</, core)), unxml(one(/<dc:description>([^<]*)</, core)));
const typstSet = (out) => one(/^#set document\((.*)\)$/m, out) ?? '';
const rtfInfo = (out, word) => one(new RegExp(`\\{\\\\info(?:\\\\[\\s\\S]|[^{}\\\\]|\\{(?:\\\\[\\s\\S]|[^{}\\\\])*\\})*?\\{\\\\${word} ((?:\\\\[\\s\\S]|[^{}\\\\])*)\\}`), out);

const READ = {
  'round-trip Markdown': (out) => front(out),
  'Markdown with --front-matter': front,
  'LaTeX article': (out) => {
    const pre = out.slice(0, Math.max(0, out.indexOf('\\begin{document}')));
    return got(one(/^\\author\{(.*)\}$/m, pre)?.split(' \\and '), one(/^\\date\{(.*)\}$/m, pre), null);
  },
  // .TH's third argument is the date, its - escaped as \-.
  'man page': (out) => got(null, [...(one(/^\.TH (.*)$/m, out) ?? '').matchAll(/"((?:[^"]|"")*)"|(\S+)/g)].map((m) => m[1] ?? m[2])[2]?.replace(/\\-/g, '-'), null),
  reStructuredText: (out) => got(one(/^:Authors?: (.+)$/m, out)?.split(/; |, /), one(/^:Date: (.+)$/m, out), one(/^ {3}:description: (.+)$/m, out)),
  Org: (out) => got(one(/^#\+AUTHOR: (.+)$/m, out)?.split(', '), one(/^#\+DATE: (.+)$/m, out), one(/^#\+DESCRIPTION: (.+)$/m, out)),
  AsciiDoc: (out) => got(one(/^:author: (.+)$/m, out)?.split(', '), one(/^:revdate: (.+)$/m, out), one(/^:description: (.+)$/m, out)),
  DocBook: (out) => {
    const info = one(/<info>([\s\S]*?)<\/info>/, out);
    return got(all(/<author><personname>([^<]*)<\/personname><\/author>/g, info).map(unxml), unxml(one(/<date>([^<]*)<\/date>/, info)), unxml(one(/<abstract><para>([^<]*)<\/para><\/abstract>/, info)));
  },
  OPML: (out) => got(unxml(one(/<ownerName>([^<]*)</, out))?.split(', '), unxml(one(/<dateCreated>([^<]*)</, out)), null),
  Typst: (out) => {
    const set = typstSet(out);
    const a = /\bauthor: (?:"((?:\\.|[^"\\])*)"|\(([^)]*)\))/.exec(set);
    const authors = a && (a[1] !== undefined ? unquote(a[1]).split(', ') : all(/"((?:\\.|[^"\\])*)"/g, a[2]).map(unquote));
    return got(authors, day(/\bdate: datetime\(year: (\d+), month: (\d+), day: (\d+)\)/.exec(set)), unquote(one(/\bdescription: "((?:\\.|[^"\\])*)"/, set)));
  },
  DITA: (out) => {
    const prolog = one(/<prolog>([\s\S]*?)<\/prolog>/, out);
    return got(all(/<author>([^<]*)<\/author>/g, prolog).map(unxml), unxml(one(/<created date="([^"]*)"/, prolog)), unxml(one(/<shortdesc>([^<]*)<\/shortdesc>/, out)));
  },
  RTF: (out) => {
    const created = /\{\\info(?:\\[\s\S]|[^{}\\]|\{(?:\\[\s\S]|[^{}\\])*\})*?\{\\creatim\\yr(\d+)\\mo(\d+)\\dy(\d+)/.exec(out);
    const field = (word) => rtfInfo(out, word) && rtfText(rtfInfo(out, word));
    return got(field('author')?.split(', '), day(created), field('doccomm'));
  },
  MJML: (out) => got(null, null, unxml(one(/<mj-preview>([\s\S]*?)<\/mj-preview>/, out))),
  'HTML page': (out) => {
    const meta = (name) => unxml(one(new RegExp(`<meta name="${name}" content="([^"]*)"`), out));
    return got(meta('author')?.split(', '), meta('date') ?? unxml(one(/<time datetime="([^"]*)"/, out)), meta('description'));
  },
  Word: (out) => coreXml(out.get('docProps/core.xml')),
  PowerPoint: (out) => coreXml(out.get('docProps/core.xml')),
  EPUB: (out) => {
    const opf = out.get('EPUB/package.opf');
    return got(all(/<dc:creator[^>]*>([^<]*)</g, opf).map(unxml), unxml(one(/<dc:date>([^<]*)</, opf)), unxml(one(/<dc:description>([^<]*)</, opf)));
  },
};

const noPlace = (name, field) => (typeof NO_PLACE[name] === 'string' ? NO_PLACE[name] : NO_PLACE[name]?.[field]);
// The same date: as written, or the same instant written another way (a time in UTC for one with a zone).
const sameDate = (a, b) => a === b || (/T/.test(a) && Date.parse(a) === Date.parse(b) && !Number.isNaN(Date.parse(a)));

/** What `writer` gets wrong for each doc: { author: [why], date: [why], description: [why] }. */
function wrongs(writer) {
  const found = { author: [], date: [], description: [] };
  for (const [name, doc] of Object.entries(DOCS)) {
    const read = READ[writer.name](writer.write(doc).output);
    const want = got([doc.meta.author].flat(), Object.hasOwn(DAY_ONLY, writer.name) ? doc.meta.date.slice(0, 10) : doc.meta.date, doc.meta.description);
    for (const field of FIELDS) {
      if (noPlace(writer.name, field)) {
        if (read[field] !== null) found[field].push(`${name}: ${field} ${JSON.stringify(read[field])} is written; take its row out of NO_PLACE`);
        continue;
      }
      const same = field === 'date' ? read.date !== null && sameDate(want.date, read.date) : JSON.stringify(read[field]) === JSON.stringify(want[field]);
      if (!same) found[field].push(`${name}: ${field} ${JSON.stringify(read[field])}, not ${JSON.stringify(want[field])}`);
    }
  }
  return found;
}

const runs = () => [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];
const bytes = (out) => (out instanceof Map ? JSON.stringify([...out]) : out);

test("every writer keeps the doc's author, date and description where its format has a place, with only the listed excuses", () => {
  const names = new Set([...WRITERS, ...EXTRA].map((w) => w.name));
  for (const list of [UNREAD, NO_PLACE, EXCUSED, FIRST_WORDS, DAY_ONLY]) assert.deepEqual(Object.keys(list).filter((n) => !names.has(n)), [], 'names a writer there is none of');
  for (const [name, row] of [...Object.entries(NO_PLACE), ...Object.entries(EXCUSED), ...Object.entries(FIRST_WORDS), ...Object.entries(DAY_ONLY)]) {
    for (const why of typeof row === 'string' ? [row] : Object.values(row)) assert.ok(typeof why === 'string' && why.trim(), `${name}: a row with no reason`);
  }
  const bad = [];
  for (const writer of runs()) {
    const placed = FIELDS.filter((f) => !noPlace(writer.name, f));
    if (!placed.length) continue;
    assert.ok(READ[writer.name], `${writer.name}: no reader; add one to READ, or name its fields in NO_PLACE with why`);
    const found = wrongs(writer);
    for (const field of FIELDS) {
      const excuse = EXCUSED[writer.name]?.[field];
      if (excuse && noPlace(writer.name, field)) bad.push(`${writer.name}: ${field} is both in NO_PLACE and EXCUSED`);
      if (excuse && !found[field].length) bad.push(`${writer.name}: keeps the ${field} now; take its excuse out of EXCUSED`);
      if (!excuse) bad.push(...found[field].map((why) => `${writer.name}: ${why}`));
    }
  }
  assert.deepEqual(bad, []);
});

test('a doc with no meta gets no author, date or description from any writer, and two runs give the same bytes', () => {
  const bad = [];
  for (const writer of runs()) {
    for (const doc of [BARE, ...Object.values(DOCS)]) {
      const [a, b] = [writer.write(doc).output, writer.write(doc).output];
      if (bytes(a) !== bytes(b)) bad.push(`${writer.name}: two runs over ${doc.meta ? 'a doc with meta' : 'a doc with no meta'} differ`);
    }
    if (!READ[writer.name]) continue;
    const read = READ[writer.name](writer.write(BARE).output);
    for (const field of FIELDS) {
      const ownWords = field === 'description' && Object.hasOwn(FIRST_WORDS, writer.name) && TEXT.startsWith(read.description ?? '-');
      if (read[field] !== null && !ownWords) bad.push(`${writer.name}: writes ${field} ${JSON.stringify(read[field])} for a doc with no meta`);
    }
    if (Object.hasOwn(FIRST_WORDS, writer.name) && read.description === null) bad.push(`${writer.name}: writes no first words now; take it out of FIRST_WORDS`);
  }
  assert.deepEqual(bad, []);
});

test('DocBook writes each author, the date and the description in <info>, escaped', () => {
  const docbook = WRITERS.find((w) => w.name === 'DocBook');
  const out = docbook.write(Object.values(DOCS)[0]).output;
  assert.match(out, /<info><title>Veiledning<\/title><author><personname>Ada Lovelace<\/personname><\/author><author><personname>Kari Nordmann<\/personname><\/author><date>2026-03-01T09:30:00\+01:00<\/date><abstract><para>Tips &lt;for&gt; R&amp;D, &quot;fast&quot; &amp; 'safe'<\/para><\/abstract><\/info>/);
  assert.ok(docbook.write({ blocks, meta: { author: [' ', { name: 'Ada' }, 7] } }).output.includes('<info><author><personname>Ada</personname></author><author><personname>7</personname></author></info>'), 'a blank name is left out, an object gives its name');
  assert.ok(!docbook.write({ blocks }).output.includes('<info>'), 'no title and no meta: no <info>');
});
