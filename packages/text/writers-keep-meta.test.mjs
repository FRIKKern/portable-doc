// Every writer keeps a doc's meta.author, meta.date and meta.description where its format has a place
// for them, escaped for the format, and invents none: a doc with no meta gets no author, no date and
// no description, and the clock never shows (two runs at two clock times give the same bytes). Each
// writer in the registry (scripts/lib/writers.mjs) is read, with the CLI's LaTeX article, Markdown
// with --front-matter, Word, PowerPoint, OpenDocument, EPUB and email. A format's place for a field
// is read back through READ; a field it has no place for is in NO_PLACE with why.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { json } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toDocx } from '../cli/docx.js';
import { toOdt } from '../cli/odt.js';
import { toPptx } from '../cli/pptx.js';
import { unzip } from '../cli/zip.js';
import { readMarkdown, toEmailHtml, toLatex, toMarkdown } from './index.js';

const FIELDS = ['author', 'date', 'description'];
const body = [{ type: 'paragraph', content: [{ type: 'text', value: 'Les dette først.' }] }];
// Docs with meta, and what each field must read back as: the author a list of names.
const KEPT = {
  'one author and a date in UTC': { doc: { title: 'Notat', meta: { author: 'Ada Lovelace', date: '2026-12-02T09:30:00Z' }, blocks: body }, want: { author: ['Ada Lovelace'], date: '2026-12-02T09:30:00Z', description: null } },
  'two authors, a date with a time zone, a description with < & and quotes': {
    doc: { title: 'Notat', meta: { author: ['Ada <Lovelace>', 'Bo & "Co"'], date: '2026-12-02T09:30:00+01:00', description: `Say <b> & "q" it's` }, blocks: body },
    want: { author: ['Ada <Lovelace>', 'Bo & "Co"'], date: '2026-12-02T09:30:00+01:00', description: `Say <b> & "q" it's` },
  },
};
const LENT = KEPT['two authors, a date with a time zone, a description with < & and quotes'];
// The shared cases hold no meta: each is read as it is, and again with the two authors' meta lent to it.
const shared = json('valid').map(([name, doc]) => [name, Array.isArray(doc) ? doc : doc.blocks]);
for (const [name, blocks] of shared) KEPT[`${name} with meta`] = { doc: { ...LENT.doc, blocks }, want: LENT.want, shared: true };
const BARE = { 'no meta at all': { doc: { title: 'Notat', blocks: body } }, ...Object.fromEntries(shared.map(([name, blocks]) => [name, { doc: { blocks }, shared: true }])) };

const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-meta-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const parts = (data) => new Map(unzip(data).map((e) => [e.name, e.data.toString('utf8')]));
let books = 0;
/** The EPUB `portable-doc book` makes of `doc`, as its zip entries by name. */
function book(doc) {
  const file = path.join(tmp, `doc-${++books}.json`);
  const out = path.join(tmp, `book-${books}.epub`);
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = spawnSync(process.execPath, [bin, 'book', file, '-o', out], { cwd: path.dirname(path.dirname(bin)), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return parts(fs.readFileSync(out));
}

// The CLI's writers that are no registry writers. The EPUB is a CLI run each: the shared cases skip it.
const EXTRA = [
  { name: 'LaTeX article', write: (doc) => ({ output: toLatex(doc) }) },
  { name: 'Markdown with --front-matter', write: (doc) => ({ output: toMarkdown(doc, { frontMatter: true }) }) },
  { name: 'Word', write: (doc) => ({ output: parts(toDocx(doc).data) }) },
  { name: 'PowerPoint', write: (doc) => ({ output: parts(toPptx(doc).data) }) },
  { name: 'OpenDocument', write: (doc) => ({ output: parts(toOdt(doc).data) }) },
  { name: 'EPUB', write: (doc) => ({ output: book(doc) }), handMadeOnly: true },
  { name: 'email', write: (doc) => ({ output: toEmailHtml(doc) }) },
];

/* ── each format's places, read back and unescaped ── */
const REFS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([\da-fA-F]+));/g, (_, e, d, x) => (e ? REFS[e] : String.fromCodePoint(d ? Number(d) : Number.parseInt(x, 16))));
const one = (re, s, un = unxml) => {
  const m = re.exec(s ?? '');
  return m ? un(m[1]) : null;
};
const each = (re, s, un = unxml) => {
  const got = [...(s ?? '').matchAll(re)].flatMap((m) => un(m[1]).split(/, |; /));
  return got.length ? got : null;
};
const names = (s) => (s === null || s === '' ? null : s.split(/, |; /));
const TEX = { textbackslash: '\\', textasciitilde: '~', textasciicircum: '^' };
const untex = (s) => s.replace(/\\(textbackslash|textasciitilde|textasciicircum)\{\}|\\([#$%&_{}])/g, (_, w, c) => c ?? TEX[w]);
const plain = (s) => s.replace(/\u200b/g, '');
const head = (out, close) => (out.includes(close) ? out.slice(0, out.indexOf(close)) : '');
const front = (out) => {
  const keys = readMarkdown(out).front?.keys ?? {};
  return { author: keys.author === undefined ? null : [keys.author].flat(), date: keys.date ?? null, description: keys.description ?? null };
};
const page = (out) => ({ author: each(/<meta name="author" content="([^"]*)"/g, out), date: one(/<time datetime="([^"]*)"/, out), description: one(/<meta name="description" content="([^"]*)"/, out) });
const core = (xml) => ({ author: names(one(/<dc:creator>([^<]*)</, xml)), date: one(/<dcterms:created[^>]*>([^<]*)</, xml), description: one(/<dc:description>([^<]*)</, xml) });
const typst = (out, key) => {
  const set = /^#set document\((.*)\)$/m.exec(out)?.[1] ?? '';
  const m = new RegExp(`\\b${key}: (\\([^)]*\\)|"(?:[^"\\\\]|\\\\.)*")`).exec(set);
  return m ? [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((s) => s[1].replace(/\\(.)/g, '$1')) : null;
};
// A man page's .TH: title, section, date, version, each a quoted argument with \- for a hyphen.
const unroff = (s) => s.replace(/\\-/g, '-').replace(/\\\[rs\]/g, '\\').replace(/\\&/g, '');
const thDate = (out) => {
  const args = [.../^\.TH (.*)$/m.exec(out)?.[1].matchAll(/"((?:[^"]|"")*)"|(\S+)/g) ?? []].map((m) => unroff(m[1] ?? m[2]));
  return args[2] ? args[2] : null;
};
const latexArg = (out, cmd) => one(new RegExp(`^\\\\${cmd}\\{(.*)\\}$`, 'm'), head(out, '\\begin{document}'), (s) => s);

const READ = {
  'man page': (out) => ({ date: thDate(out) }),
  Org: (out) => ({ author: names(one(/^#\+AUTHOR: (.*)$/m, out, plain)), date: one(/^#\+DATE: (.*)$/m, out, plain), description: one(/^#\+DESCRIPTION: (.*)$/m, out, plain) }),
  AsciiDoc: (out) => ({ author: names(one(/^:author: (.*)$/m, out, (s) => s)), date: one(/^:revdate: (.*)$/m, out, (s) => s), description: one(/^:description: (.*)$/m, out, (s) => s) }),
  DocBook: (out) => {
    const info = /<info>([\s\S]*?)<\/info>/.exec(out)?.[1];
    return { author: each(/<personname>([^<]*)</g, info), date: one(/<(?:pub)?date>([^<]*)</, info), description: one(/<abstract>\s*<para>([^<]*)</, info) };
  },
  DITA: (out) => ({ author: each(/<author>([^<]*)</g, /<prolog>([\s\S]*?)<\/prolog>/.exec(out)?.[1]), date: one(/<created date="([^"]*)"/, out), description: one(/<shortdesc>([^<]*)</, out) }),
  OPML: (out) => ({ author: names(one(/<ownerName>([^<]*)</, out)), date: one(/<dateCreated>([^<]*)</, out) }),
  Typst: (out) => ({ author: typst(out, 'author')?.flatMap((a) => a.split(', ')) ?? null, date: typst(out, 'date')?.[0] ?? null, description: typst(out, 'description')?.[0] ?? null }),
  reStructuredText: (out) => ({ author: names(one(/^:Authors?: (.*)$/m, out, (s) => s.replace(/\\(.)/g, '$1'))), date: one(/^:Date: (.*)$/m, out, (s) => s), description: one(/^ {3}:description: (.*)$/m, out, (s) => s) }),
  MJML: (out) => ({ description: one(/<mj-preview>([^<]*)</, out) }),
  'round-trip Markdown': front,
  'Markdown with --front-matter': front,
  'HTML page': page,
  'LaTeX article': (out) => ({
    author: latexArg(out, 'author')?.split(' \\and ').map(untex) ?? null,
    date: latexArg(out, 'date') ? untex(latexArg(out, 'date')) : null,
    description: one(/\\begin\{abstract\}\n?([\s\S]*?)\n?\\end\{abstract\}/, out, untex),
  }),
  Word: (out) => core(out.get('docProps/core.xml')),
  PowerPoint: (out) => core(out.get('docProps/core.xml')),
  OpenDocument: (out) => ({ author: names(one(/<dc:creator>([^<]*)</, out.get('meta.xml'))), date: one(/<dc:date>([^<]*)</, out.get('meta.xml')), description: one(/<dc:description>([^<]*)</, out.get('meta.xml')) }),
  EPUB: (out) => {
    const opf = out.get('EPUB/package.opf');
    return { author: each(/<dc:creator[^>]*>([^<]*)</g, opf), date: one(/<dc:date>([^<]*)</, opf), description: one(/<dc:description>([^<]*)</, opf) };
  },
};

// Writers this test does not run, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with meta: Barkpark writes it",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with meta: Barkpark writes it",
};
// Fields a format has no place for, each with why.
const ALL = (why) => ({ author: why, date: why, description: why });
const FRAGMENT = 'a body to place in a page of your own, which holds them';
const NO_PLACE = {
  'readable Markdown': ALL(`${FRAGMENT}; --front-matter writes them`),
  'plain text': ALL('plain text has no fields, only the words'),
  LaTeX: ALL(`${FRAGMENT}; the LaTeX article writes \\author and \\date`),
  Confluence: ALL("the page's own fields hold them, outside the storage format"),
  'man page': { author: 'a man page names its authors in an AUTHORS section of its body, not a field', description: "NAME's one line is the first heading's, the page's own summary" },
  wikitext: ALL("a wiki page's history holds its authors and dates; wikitext has no field for them"),
  OPML: { description: "OPML's head has no field for a summary" },
  Jira: ALL("an issue's own fields hold them, outside the markup"),
  Textile: ALL('Textile has no document fields, only the words'),
  BBCode: ALL("a forum post's author and time are the poster's; BBCode has no document fields"),
  SSML: ALL('a voice says the doc; SSML has no field a speech engine reads as author, date or summary'),
  MJML: { author: "a newsletter's sender is the mail's From, outside MJML", date: "a mail's date is its Date header, outside MJML" },
  'reveal.js': ALL(`slides; ${FRAGMENT}`),
  'Slack messages': ALL("chat messages; a post's author and time are the poster's"),
  'Discord messages': ALL("chat messages; a post's author and time are the poster's"),
  'search chunks': ALL("an index's chunk holds a section's words and heading path, no field for the doc's"),
  HTML: ALL(`${FRAGMENT}; renderPage writes the head`),
  'HTML with field and embed blocks': ALL(`${FRAGMENT}; render --standalone writes the head`),
  email: ALL("an email's body; its From, Date and subject are the mail's headers"),
};
// Fields where a writer's own place is filled from the doc's first words when meta.description is not
// there: words the doc says, not invented ones.
const FROM_BODY = { DITA: '<shortdesc> repeats the first words', MJML: '<mj-preview> shows the first words in an inbox' };
// Checks a writer fails today, each with why. This list only shrinks: an excuse whose check passes fails the test.
const NOT_WRITTEN = 'the writer does not write it yet';
const EXCUSED = {
  reStructuredText: ALL(`${NOT_WRITTEN}: docinfo :Authors: and :Date:, and a meta directive's :description:`),
  Org: { description: `${NOT_WRITTEN}: #+DESCRIPTION` },
  AsciiDoc: { description: `${NOT_WRITTEN}: :description:` },
  DocBook: ALL(`${NOT_WRITTEN}: <info> holds only the title`),
  DITA: { author: `${NOT_WRITTEN}: a <prolog>`, date: `${NOT_WRITTEN}: <critdates><created>`, description: '<shortdesc> holds the first words, not meta.description' },
  OPML: { author: `${NOT_WRITTEN}: <ownerName>` },
  Typst: { date: "#set document's date is a datetime with no time zone; the writer writes none", description: `${NOT_WRITTEN}: #set document's description` },
  MJML: { description: '<mj-preview> holds the first words, not meta.description' },
  'HTML page': ALL(`${NOT_WRITTEN}: <meta name="author">, <meta name="description"> and a <time>`),
  'LaTeX article': { description: `${NOT_WRITTEN}: an abstract` },
  Word: ALL(`${NOT_WRITTEN}: the file has no docProps/core.xml`),
  PowerPoint: ALL(`${NOT_WRITTEN}: docProps/core.xml holds only the title`),
  OpenDocument: { description: `${NOT_WRITTEN}: meta.xml's dc:description` },
  EPUB: { description: `${NOT_WRITTEN}: the package's dc:description` },
};

/** The bytes of a write: a string, or each part of a zip by name. */
const bytes = (output) => (output instanceof Map ? JSON.stringify([...output]) : output);

/** What `writer` gets wrong: { author: [why], date: [why], description: [why] }. */
function wrongs(writer, t) {
  const found = { author: [], date: [], description: [] };
  const read = READ[writer.name] ?? (() => ({}));
  for (const [name, { doc, want, shared }] of Object.entries(KEPT)) {
    if (writer.handMadeOnly && shared) continue;
    const got = read(writer.write(doc).output);
    for (const f of FIELDS) if (Object.hasOwn(got, f) && JSON.stringify(got[f]) !== JSON.stringify(want[f])) found[f].push(`${name}: ${f} ${JSON.stringify(got[f])}, not ${JSON.stringify(want[f])}`);
  }
  for (const [name, { doc, shared }] of Object.entries(BARE)) {
    if (writer.handMadeOnly && shared) continue;
    t.mock.timers.enable({ apis: ['Date'], now: 0 });
    const first = writer.write(doc).output;
    t.mock.timers.reset();
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2031, 5, 15, 12) });
    const again = writer.write(doc).output;
    t.mock.timers.reset();
    if (bytes(first) !== bytes(again)) for (const f of FIELDS) found[f].push(`${name}: two runs at two clock times give other bytes`);
    const got = read(first);
    for (const f of FIELDS) if (Object.hasOwn(got, f) && got[f] !== null && !(f === 'description' && Object.hasOwn(FROM_BODY, writer.name))) found[f].push(`${name}: no meta, yet ${f} ${JSON.stringify(got[f])}`);
  }
  return found;
}
test('every writer keeps the author, date and description where its format has a place, escaped, and invents none, with only the listed excuses', (t) => {
  const all = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];
  const known = new Set([...WRITERS, ...EXTRA].map((w) => w.name));
  for (const list of [UNREAD, NO_PLACE, EXCUSED, READ, FROM_BODY]) assert.deepEqual(Object.keys(list).filter((n) => !known.has(n)), [], 'names a writer there is none of');
  for (const list of [UNREAD, FROM_BODY, ...Object.values(NO_PLACE), ...Object.values(EXCUSED)]) for (const [k, why] of Object.entries(list)) assert.ok(typeof why === 'string' && why.trim(), `${k}: say why`);
  const bad = [];
  for (const writer of all) {
    const places = READ[writer.name]?.(writer.write(BARE['no meta at all'].doc).output) ?? {};
    for (const f of FIELDS) {
      const none = Object.hasOwn(NO_PLACE[writer.name] ?? {}, f);
      if (none === Object.hasOwn(places, f)) bad.push(`${writer.name}: ${f} ${none ? 'is read in READ and named in NO_PLACE' : 'has no reader in READ and is not in NO_PLACE with why'}`);
      if (none && Object.hasOwn(EXCUSED[writer.name] ?? {}, f)) bad.push(`${writer.name}: ${f} has no place, so nothing to excuse`);
    }
    const found = wrongs(writer, t);
    for (const f of FIELDS) {
      const excuse = EXCUSED[writer.name]?.[f];
      if (excuse && !found[f].length) bad.push(`${writer.name}: keeps the ${f} now; take its excuse out of EXCUSED`);
      if (!excuse) for (const why of found[f]) bad.push(`${writer.name}: ${why}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("the LaTeX article's \\author and \\date are the doc's own, escaped; with neither, \\date{} and no \\author", () => {
  const article = toLatex({ title: 'Notat', meta: { author: ['A_1 & {B}', 'C'], date: '2026-12-02T09:30:00+01:00' }, blocks: body });
  assert.ok(article.includes('\\title{Notat}\n\\author{A\\_1 \\& \\{B\\} \\and C}\n\\date{2026-12-02T09:30:00+01:00}\n'), article);
  assert.ok(toLatex({ title: 'Notat', meta: { author: 'Ada' }, blocks: body }).includes('\\author{Ada}\n\\date{}\n'));
  const bare = toLatex({ title: 'Notat', blocks: body });
  assert.ok(bare.includes('\\title{Notat}\n\\date{}\n') && !bare.includes('\\author'), bare);
});
