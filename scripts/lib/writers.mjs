// SPDX-License-Identifier: Apache-2.0
// The writer registry. Every function a package exports that turns a document into Markdown, text,
// LaTeX, Confluence storage format, roff, wikitext, reStructuredText, Org, AsciiDoc, DocBook, OPML, Jira wiki markup, Typst, DITA, Textile, BBCode, RTF, SSML, MJML, reveal.js, chat messages, search chunks or HTML is a writer here, and the word test (packages/text/writers-keep-words.test.mjs) runs each
// one over every shared case in fixtures/, as the list test (packages/text/writers-keep-lists.test.mjs)
// does over every list in them, the code test (packages/text/writers-keep-code.test.mjs) over every code block,
// the equation test (packages/text/writers-keep-equations.test.mjs) over every equation, and the
// title test (packages/text/writers-keep-title.test.mjs) over a doc's title and language. scripts/writer-registry.test.mjs fails when a package
// exports a function that is neither a writer here nor named in NOT_A_WRITER, so a new writer
// cannot go unseen by the word test. So does a method returning a string on an element a package
// declares in its type declarations (`HTMLElementTagNameMap`), keyed `<package> <tag>.method`: a
// writer names the one it runs as `method`. A writer exported as a property of an exported object
// is not seen: fieldBlocks is the one known, and the field-and-embed HTML writer covers it.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WRITER_FILES } from '../../packages/cli/text-writer-files.js';
import { registryTable, writerFiles } from '../../packages/cli/writer-rows.js';

// The registry's writers built in other packages (React's HTML, the synced editor's Markdown), one file
// each in scripts/lib/writers/: test-side, as they import React's build and the editor's source.
const HERE = new URL('./writers/', import.meta.url);
const OTHER = await Promise.all(fs.readdirSync(HERE).filter((f) => f.endsWith('.mjs')).sort().map(async (f) => [fileURLToPath(new URL(f, HERE)), await import(new URL(f, HERE).href)]));

/**
 * Each writer: its name, the package and export it runs (and the element method that runs it, if
 * one does), and write(blocks), which gives
 * `{ output, lost?, readBack? }`. `output` is the string written, of the kind `writes` names.
 * `lost` lists the paths the writer says it did not write. `readBack` is the blocks the output
 * reads back as, where the writer carries blocks it cannot say as data inside its Markdown.
 * Each is a `registry` entry of a writer file (packages/text/writers/<name>.js, or scripts/lib/writers/
 * for one built in another package), in its `order`: a writer is added by its file, never here.
 */
export const WRITERS = registryTable([...WRITER_FILES, ...writerFiles(OTHER)]);

/**
 * What each writer declares for the writers-keep test `topic` in its file (the `keeps` its writer file
 * exports, for it: `keeps[topic]`): `{ [writer name]: that declaration }`, for the writers of `writers` that have one.
 * A writers-keep test reads its per-writer tables from here, so a writer added by its file brings them.
 */
export const keepsOf = (topic, writers = WRITERS) => Object.fromEntries(writers.filter((w) => w.keeps?.[topic] !== undefined).map((w) => [w.name, w.keeps[topic]]));

/** One field of each writer's `keeps[topic]`: `{ [writer name]: value }`, for the writers that give it. */
export const declared = (topic, field, writers = WRITERS) =>
  Object.fromEntries(Object.entries(keepsOf(topic, writers)).filter(([, k]) => k[field] !== undefined).map(([name, k]) => [name, k[field]]));

/**
 * `table` (writer name → declaration) with each declaration that is the name of one of `keys` taken as
 * that one: a writer file names a reader the test holds (`'html class'`), as the test's own code can't
 * live in a writer file.
 */
export const byKey = (table, keys) => Object.fromEntries(Object.entries(table).map(([name, v]) => [name, typeof v === 'string' && Object.hasOwn(keys, v) ? keys[v] : v]));

/**
 * `writers` less those whose file says the writers-keep test `topic` does not read them
 * (`keeps[topic].unread`, a reason of at least three words, which throws when it is blank).
 */
export function readOf(topic, writers = WRITERS) {
  const unread = declared(topic, 'unread', writers);
  for (const [name, why] of Object.entries(unread)) if (typeof why !== 'string' || why.trim().split(/\s+/).length < 3) throw new Error(`${name}: keeps['${topic}'].unread says why in at least three words`);
  return writers.filter((w) => !Object.hasOwn(unread, w.name));
}

/** `v` when it is a function, else the function `keys` names by it; a name `keys` does not have throws, saying where (`what`). */
export function byName(keys, v, what) {
  if (typeof v === 'function') return v;
  if (typeof v === 'string' && Object.hasOwn(keys, v)) return keys[v];
  throw new Error(`${what}: ${JSON.stringify(v)} names no reader the test holds (${Object.keys(keys).join(', ')})`);
}

/** Each writer's `keeps[topic].excused` rows (or another `field` of rows), each led by the writer's name: a writers-keep test's EXCUSED. */
export const excusedOf = (topic, writers = WRITERS, field = 'excused') => Object.entries(keepsOf(topic, writers)).flatMap(([name, k]) => (k[field] ?? []).map((row) => [name, ...row]));

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"' };
/** A DocBook article's text: each tag a space, each entity its character (a code block's &#13; a carriage return). */
export const docbookText = (xml) => xml.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#13);/g, (_, e) => ENTITIES[e] ?? '\r');

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xmlRefs = (s) => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+));/g, (_, e, n) => (e ? XML_ENTITIES[e] : String.fromCodePoint(Number(n))));
/** An OPML outline's words: the head's title, then each text and _note attribute, decoded, one a line; a text's inline HTML references read too. */
export const opmlText = (xml) =>
  [...xml.matchAll(/<title>([^<]*)<\/title>|\s(text|_note)="([^"]*)"/g)]
    .map((m) => (m[1] !== undefined ? xmlRefs(m[1]) : m[2] === 'text' ? xmlRefs(xmlRefs(m[3])) : xmlRefs(m[3])))
    .join('\n');

const SSML_REFS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** SSML as the text it says: each </p>, </s> and <break/> a line end, other tags left out, references read. */
export const ssmlText = (ssml) =>
  ssml
    .replace(/<\/(?:p|s)>|<break\b[^>]*>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => SSML_REFS[e])
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
// A group of the header: the font, colour and style tables and {\info}, a group inside each.
const RTF_HEAD = /\{\\(?:fonttbl|colortbl|stylesheet|info)(?:\\[\s\S]|[^{}\\]|\{(?:\\[\s\S]|[^{}\\])*\})*\}/g;
const RTF_ENDS = { par: '\n', line: '\n', row: '\n', cell: '\t', tab: '\t' };
/**
 * An RTF file's body as the text a word processor shows: the header's tables and {\info} left out,
 * each \uN? its UTF-16 unit, a \'hh byte its character (Latin-1), \{ \} \\ their character, \par \line \row a line end, \cell \tab a tab,
 * any other control word, a brace and a line end of the file nothing. A field's address stays.
 */
export const rtfText = (rtf) =>
  rtf
    .replace(RTF_HEAD, '')
    .replace(/\\u(-?\d+)\?|\\'([0-9a-f]{2})|\\([\\{}])|\\([a-z]+)(-?\d+)? ?|\\\*|[{}\r\n]/g, (_, u, byte, ch, word) =>
      u !== undefined ? String.fromCharCode(Number(u) < 0 ? Number(u) + 65536 : Number(u)) : byte !== undefined ? String.fromCharCode(parseInt(byte, 16)) : ch ?? RTF_ENDS[word] ?? '',
    );

/** Each line's text of toChunks's JSON lines, a blank line between them: plain text, section by section. */
export const chunkText = (jsonl) => jsonl.split('\n').filter(Boolean).map((line) => JSON.parse(line).text).join('\n\n');

// NOT_A_WRITER lives in its own module, which imports nothing, so `npm run fences` reads its pin
// with no React build.
export { NOT_A_WRITER } from './not-a-writer.mjs';

/**
 * Package entries this repository cannot import, each with why, and the source module the
 * registry test reads in its place (null: none holds a function). Keyed `<package> <entry>`.
 */
const EDITOR_BUNDLE = {
  source: 'packages/editor/src/markdown.js',
  why: "a script bundle, built in Barkpark, that registers the editor's elements. Their one document writer is the canvas's toMarkdown() method (the editor export writer's `method`), blocksToExportMarkdown in src/markdown.js. Their on-screen HTML is drawn in a browser, not by an exported function, so the word test cannot run it",
};
export const BUILT_ELSEWHERE = {
  '@portable-doc/code ./bp-paper-code.js': { source: null, why: 'a script bundle of the package entry (src/reader-code.js), with no module exports' },
  '@portable-doc/editor .': EDITOR_BUNDLE,
  '@portable-doc/editor ./bundle': EDITOR_BUNDLE,
  '@portable-doc/editor ./bp-paper-editor.bundle.js': EDITOR_BUNDLE,
  '@portable-doc/editor ./mermaid': { source: null, why: 'a script bundle that draws diagrams in a page' },
  '@portable-doc/editor ./bp-paper-mermaid.js': { source: null, why: 'a script bundle that draws diagrams in a page' },
  '@portable-doc/editor ./bp-paper-code.js': { source: null, why: 'a script bundle that paints code highlighting in a page' },
  '@portable-doc/editor ./contract': { source: 'packages/editor/src/contract.js', why: "the editor's contract constants, built in Barkpark" },
};
