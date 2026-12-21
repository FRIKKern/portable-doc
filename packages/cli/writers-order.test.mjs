// SPDX-License-Identifier: Apache-2.0
// The output formats and the writer registry, pinned as they were when each was a hand-kept table
// (packages/cli/formats.js and text-formats.js, scripts/lib/writers.mjs): their order, each row but its
// functions, and what every row and writer writes for each golden. Each writer is now one file
// (packages/text/writers/, packages/cli/render-formats/, scripts/lib/writers/); these pins hold the
// writers that were in those tables, so a writer added since may sit anywhere among them and needs no
// edit here.
// What they write is pinned per golden and format, not as one total: writers-order/<golden>.txt holds a
// line for each format row and writer, its digests of what that row or writer writes for that golden. So
// two changes to what different goldens write edit different files, and neither turns the other red. A
// changed line, a golden with no file and a file with no golden each fail, naming the file and the lines.
// After a change you meant, write the files anew and review their diff:
//   WRITERS_ORDER_PINS=write node --test packages/cli/writers-order.test.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { movedOut } from '../../scripts/lib/app-pack-types.mjs';
import { readBlockSchema } from '../validate/spec-schema.js';
import { FORMATS, formatNames, pieceNames } from './formats.js';
import { TEXT_FORMATS } from './text-formats.js';

// render --format's order, which its help, completion, MCP render's enum and `portable-doc formats` list.
const FORMAT_ORDER = ['html', 'markdown', 'text', 'email', 'latex', 'confluence', 'man', 'wikitext', 'rst', 'org', 'asciidoc', 'docbook', 'opml', 'jira', 'typst', 'dita', 'textile', 'bbcode', 'rtf', 'ssml', 'mjml', 'revealjs', 'docx', 'odt', 'ipynb', 'slack-blocks', 'slack', 'discord', 'chunks', 'slides', 'pptx'];
// The playground's text tabs.
const TAB_ORDER = ['markdown', 'text', 'email', 'latex', 'confluence', 'man', 'wikitext', 'rst', 'org', 'asciidoc'];
// The registry's order, which every writers-keep test walks.
const WRITER_ORDER = ['readable Markdown', 'plain text', 'LaTeX', 'Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc', 'DocBook', 'OPML', 'Jira', 'Typst', 'DITA', 'Textile', 'BBCode', 'RTF', 'SSML', 'MJML', 'reveal.js', 'Slack messages', 'Discord messages', 'search chunks', 'round-trip Markdown', 'HTML', 'HTML page', 'HTML with field and embed blocks', 'editor export', 'editor source'];

// Each format row but its functions (`write` and `print` say only whether the row has one), as JSON. A
// registry writer's `keeps` (what each writers-keep test reads of it) came after the move, so it is left out.
const ROWS = {
  html: '{"name":"html","writer":"@portable-doc/react renderPortableDocument","about":"the reader\'s HTML","key":"html","ending":"html","mcp":true,"options":["standalone"],"flags":["--standalone","--template","--social","--base-url","--heading-ids","--wikilinks"],"write":false,"print":true}',
  markdown: '{"name":"markdown","writer":"@portable-doc/text toMarkdown","about":"Markdown","key":"markdown","mcp":true,"options":["mode","links","heading_offset","omit_types","callouts"],"flags":["--links","--images","--front-matter","--callouts","--flavor","--round-trip","--wikilinks"],"write":true,"label":"Markdown","file":["md","text/markdown;charset=utf-8"]}',
};

const plain = (row) => JSON.stringify(Object.fromEntries(Object.entries(row).filter(([k]) => !['order', 'id', 'tab', 'readme', 'sample', 'keeps'].includes(k)).map(([k, v]) => [k, k === 'write' || k === 'print' ? typeof v === 'function' : v])));
const legacy = (names, order) => names.filter((n) => order.includes(n));

test('the formats, the text tabs and the writers are in the order they were, a writer added since anywhere among them', () => {
  assert.deepEqual(legacy(formatNames(), FORMAT_ORDER), FORMAT_ORDER);
  assert.deepEqual(legacy(FORMATS.map((row) => row.name), FORMAT_ORDER), FORMAT_ORDER);
  assert.deepEqual(legacy(formatNames({ mcp: true }), FORMAT_ORDER), FORMAT_ORDER.filter((n) => !['slides', 'pptx'].includes(n)));
  assert.deepEqual(legacy(pieceNames(), FORMAT_ORDER), FORMAT_ORDER.filter((n) => !['docx', 'odt', 'slides', 'pptx'].includes(n)));
  assert.deepEqual(legacy(TEXT_FORMATS.map((row) => row.name), TAB_ORDER), TAB_ORDER);
  assert.deepEqual(legacy(WRITERS.map((w) => w.name), WRITER_ORDER), WRITER_ORDER);
});

test('each format row and each writer is as it was, but its functions', () => {
  const digest = (lines) => crypto.createHash('sha256').update(lines.join('\n')).digest('hex');
  const rows = FORMAT_ORDER.map((name) => plain(FORMATS.find((row) => row.name === name)));
  for (const [name, want] of Object.entries(ROWS)) assert.equal(rows[FORMAT_ORDER.indexOf(name)], want, name);
  assert.equal(digest(rows), ROWS_DIGEST, `a format row changed:\n${rows.join('\n')}`);
  const writers = WRITER_ORDER.map((name) => plain(WRITERS.find((w) => w.name === name)));
  assert.equal(digest(writers), WRITERS_DIGEST, `a writer changed:\n${writers.join('\n')}`);
});

// Every golden's input as a doc of its own, named by its file less .golden.json, and a doc of sections,
// code and a title, _guide (a leading _ keeps the docs that are not goldens apart from them).
const GOLDENS = new URL('../../goldens/blocks/', import.meta.url);
const DOCS = [
  ...fs.readdirSync(GOLDENS).filter((f) => f.endsWith('.golden.json')).sort().map((f) => [f.slice(0, -'.golden.json'.length), { blocks: [JSON.parse(fs.readFileSync(new URL(f, GOLDENS), 'utf8')).input] }]),
  ['_guide', { title: 'Harbour guide', meta: { lang: 'en' }, blocks: [{ id: 'intro', type: 'heading', level: 2, text: 'Intro' }, { id: 'p1', type: 'paragraph', text: 'Tides turn twice a day.' }, { id: 'run', type: 'code', value: 'make tide' }] }],
];
const hash = (value) => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex').slice(0, 12);

// The pins: one file per doc, one sorted line per format row or writer, `<kind> <name>=<digests>`.
const PINS = new URL('./writers-order/', import.meta.url);
const PINS_SHOWN = 'packages/cli/writers-order/';
const WRITE_PINS = process.env.WRITERS_ORDER_PINS === 'write';
const pinFile = (doc) => new URL(`${doc}.txt`, PINS);
const readPins = (doc) => (fs.existsSync(pinFile(doc)) ? fs.readFileSync(pinFile(doc), 'utf8').split('\n').filter(Boolean) : null);

/**
 * Each doc's lines (`byDoc`, doc name to lines) against its pins file, as far as the file holds lines of
 * `kinds` (each test owns its kinds; the files hold them all). With WRITERS_ORDER_PINS=write it writes a
 * file that differs instead, keeping the other kinds' lines.
 */
function matchPins(kinds, byDoc, what) {
  const own = (line) => kinds.includes(line.slice(0, line.indexOf(' ')));
  const bad = [];
  for (const [doc, lines] of byDoc) {
    const got = [...lines].sort();
    const have = readPins(doc);
    const want = (have ?? []).filter(own).sort();
    if (got.join('\n') === want.join('\n')) continue;
    if (WRITE_PINS) {
      fs.mkdirSync(PINS, { recursive: true });
      fs.writeFileSync(pinFile(doc), `${[...(have ?? []).filter((line) => !own(line)), ...got].sort().join('\n')}\n`);
      continue;
    }
    const gone = want.filter((line) => !got.includes(line));
    const now = got.filter((line) => !want.includes(line));
    bad.push(`${PINS_SHOWN}${doc}.txt${have ? '' : ' is missing'}:\n${gone.map((line) => `  - ${line}`).join('\n')}${gone.length && now.length ? '\n' : ''}${now.map((line) => `  + ${line}`).join('\n')}`);
  }
  assert.equal(bad.length, 0, `${what} (- pinned, + written now; if you meant it, WRITERS_ORDER_PINS=write node --test packages/cli/writers-order.test.mjs):\n${bad.join('\n')}`);
}

test('every format row and every writer writes each golden as it did: one pinned line per golden and format', () => {
  const byDoc = new Map();
  for (const [name, doc] of DOCS) {
    const lines = [];
    for (const row of FORMATS.filter((r) => FORMAT_ORDER.includes(r.name) && typeof r.write === 'function')) {
      let out;
      try {
        out = hash(row.write(structuredClone(doc), {}));
      } catch (error) {
        out = `threw ${JSON.stringify(error.message)}`; // one line, so the pins stay a line each
      }
      lines.push(`format ${row.name}=${out}`);
    }
    for (const w of WRITERS.filter((x) => WRITER_ORDER.includes(x.name))) {
      let out;
      try {
        const { output, lost, readBack } = w.write(structuredClone(doc.blocks));
        // The editor's source mode reads back with ids it mints anew each time: those are left out.
        out = `${hash(output)} ${hash(lost ?? null)} ${hash(JSON.stringify(readBack ?? null, (k, v) => (k === 'id' ? undefined : v)))}`;
      } catch (error) {
        out = `threw ${JSON.stringify(error.message)}`; // one line, so the pins stay a line each
      }
      lines.push(`writer ${w.name}=${out}`);
    }
    byDoc.set(name, lines);
  }
  matchPins(['format', 'writer'], byDoc, 'a writer writes something else');
});

// Every option render hands a row's write (commands/render.js; each row reads those it takes), each set off
// its default so it changes what a row writes: a base folder of the goldens (docx, odt and pptx read local
// images from it), a bibliography LaTeX cites from, and a page of HTML for html's print.
const OPTIONS = {
  name: 'tide', manSection: '3p', language: 'r', maxWords: 4, bbcodeFlavor: 'steam', standalone: true, fragments: true,
  bibliography: { name: 'refs', keys: ['knuth1984', 'lamport1986'] }, base: fileURLToPath(new URL('../../docs/images/journeys/', import.meta.url)),
};
// A doc with a local image beside it in `base`, which docx, odt and pptx read and embed; the goldens' images are web addresses.
const LOCAL_IMAGE = ['_local-image', { title: 'Journey', blocks: [{ type: 'paragraph', text: 'Before:' }, { type: 'image', src: './barkdown--E03--before.png', alt: 'the page before' }] }];

test("every format row writes each golden with render's options as it did, and prints it as render prints it: one pinned line per golden and format", () => {
  const byDoc = new Map([...DOCS, LOCAL_IMAGE].map(([name]) => [name, []]));
  for (const row of FORMATS.filter((r) => FORMAT_ORDER.includes(r.name))) {
    // What a row prints, of _guide (or of a bit of HTML for a row that writes nothing), sits in _guide's file.
    if (row.print) byDoc.get('_guide').push(`print ${row.name}=${hash(row.print(row.write ? row.write(structuredClone(DOCS.at(-1)[1]), {}) : '<p>Tides</p>'))}`);
    if (typeof row.write !== 'function') continue;
    for (const [name, doc] of [...DOCS, LOCAL_IMAGE]) {
      let out;
      try {
        const value = row.write(structuredClone(doc), { ...OPTIONS });
        out = `${hash(value)} ${row.print ? hash(row.print(value)) : '-'}`;
      } catch (error) {
        out = `threw ${JSON.stringify(error.message)}`; // one line, so the pins stay a line each
      }
      byDoc.get(name).push(`options ${row.name}=${out}`);
    }
  }
  matchPins(['options', 'print'], byDoc, 'a writer writes something else with options, or prints it otherwise');
});

test('each pins file is a golden\'s or one of the docs above, so a golden taken out takes its file with it', () => {
  const docs = new Set([...DOCS, LOCAL_IMAGE].map(([name]) => `${name}.txt`));
  // A golden of a type Barkpark moved to an app pack (scripts/lib/app-pack-types.mjs) keeps its file while the
  // writers still know the type; WRITERS_ORDER_PINS=write takes it out with the rest.
  const spec = readBlockSchema();
  const stale = fs.readdirSync(PINS).filter((f) => !docs.has(f) && (WRITE_PINS || !movedOut(f.replace(/\.txt$/, ''), spec)));
  if (WRITE_PINS) for (const f of stale) fs.rmSync(new URL(f, PINS));
  else assert.deepEqual(stale, [], `pins with no golden in ${PINS_SHOWN}; a golden was taken out or renamed`);
  // No skip-pass: every doc has its file, and every line in it is one a test above checks.
  for (const doc of docs) assert.ok(fs.existsSync(new URL(doc, PINS)), `${PINS_SHOWN}${doc} is missing`);
  for (const f of fs.readdirSync(PINS).filter((name) => docs.has(name))) {
    const strange = fs.readFileSync(new URL(f, PINS), 'utf8').split('\n').filter(Boolean).filter((line) => !/^(format|writer|options|print) [^=]+=/.test(line));
    assert.deepEqual(strange, [], `${PINS_SHOWN}${f} holds lines no test checks`);
  }
});

const ROWS_DIGEST = '6cebac8aee343c0cf6e9c703d4218a547fb1a6f52146b1c59357ba73972f5f0d';
const WRITERS_DIGEST = 'c5e39559c91dd400fbb7ec5b56f9eda7e45f54ac3266c9d455c3616013a701e6';
