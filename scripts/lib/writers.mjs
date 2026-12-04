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
// is not seen: fieldBlocks is the one known, and the field-and-embed HTML writer below covers it.
import { renderPage, renderPortableDocument } from '@portable-doc/react';
import { embedBlocks } from '@portable-doc/react/embed';
import { fieldBlocks } from '@portable-doc/react/field-blocks';
import { blocksToExportMarkdown, blocksToMarkdown, markdownToBlocks } from '../../packages/editor/src/markdown.js';
import { fromMarkdown, toAsciiDoc, toBBCode, toChatMessages, toChunks, toConfluence, toDita, toDocBook, toJira, toLatex, toMan, toMarkdown, toMjml, toOpml, toOrg, toPlainText, toRevealJs, toRst, toRtf, toSsml, toTextile, toTypst, toWikitext } from '../../packages/text/index.js';

/**
 * Each writer: its name, the package and export it runs (and the element method that runs it, if
 * one does), and write(blocks), which gives
 * `{ output, lost?, readBack? }`. `output` is the string written, of the kind `writes` names.
 * `lost` lists the paths the writer says it did not write. `readBack` is the blocks the output
 * reads back as, where the writer carries blocks it cannot say as data inside its Markdown.
 */
export const WRITERS = [
  { name: 'readable Markdown', package: '@portable-doc/text', export: 'toMarkdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks) }) },
  { name: 'plain text', package: '@portable-doc/text', export: 'toPlainText', writes: 'text', write: (blocks) => ({ output: toPlainText(blocks) }) },
  // The body of the article render --format latex prints; the preamble around it holds no words of the doc.
  { name: 'LaTeX', package: '@portable-doc/text', export: 'toLatex', writes: 'latex', write: (blocks) => ({ output: toLatex(blocks, { body: true }) }) },
  // Confluence storage format is XML: its words are read from the whole output, a code macro's CDATA too.
  { name: 'Confluence', package: '@portable-doc/text', export: 'toConfluence', writes: 'xml', write: (blocks) => ({ output: toConfluence(blocks) }) },
  // A roff man page: its escapes (\f[B], \[rs], \-, \&) part words, never join them.
  { name: 'man page', package: '@portable-doc/text', export: 'toMan', writes: 'roff', write: (blocks) => ({ output: toMan(blocks) }) },
  // MediaWiki wikitext: <nowiki> runs and entities part words, never join them.
  { name: 'wikitext', package: '@portable-doc/text', export: 'toWikitext', writes: 'wikitext', write: (blocks) => ({ output: toWikitext(blocks) }) },
  // reStructuredText for Sphinx: its backslash escapes part words, never join them.
  { name: 'reStructuredText', package: '@portable-doc/text', export: 'toRst', writes: 'rst', write: (blocks) => ({ output: toRst(blocks) }) },
  // An Emacs Org file: its zero-width spaces part markup from words, never a word.
  { name: 'Org', package: '@portable-doc/text', export: 'toOrg', writes: 'org', write: (blocks) => ({ output: toOrg(blocks) }) },
  // AsciiDoc for Asciidoctor: its backslashes and {empty} part markup from words, never a word.
  { name: 'AsciiDoc', package: '@portable-doc/text', export: 'toAsciiDoc', writes: 'asciidoc', write: (blocks) => ({ output: toAsciiDoc(blocks) }) },
  // A DocBook 5 article: XML, its words read from the whole output as Confluence's are; the escape and
  // callout tests read its text through docbookText below.
  { name: 'DocBook', package: '@portable-doc/text', export: 'toDocBook', writes: 'docbook', write: (blocks) => ({ output: toDocBook(blocks) }) },
  // An OPML outline: XML whose words are its outlines' text and _note attributes; the escape, footnote,
  // title and callout tests read them through opmlText below.
  { name: 'OPML', package: '@portable-doc/text', export: 'toOpml', writes: 'opml', write: (blocks) => ({ output: toOpml(blocks) }) },
  // Jira wiki markup: its backslash escapes and character references part words, never join them.
  { name: 'Jira', package: '@portable-doc/text', export: 'toJira', writes: 'jira', write: (blocks) => ({ output: toJira(blocks) }) },
  // Typst markup: its backslash escapes part words, never join them.
  { name: 'Typst', package: '@portable-doc/text', export: 'toTypst', writes: 'typst', write: (blocks) => ({ output: toTypst(blocks) }) },
  // A DITA topic: XML whose text the tests read through docbookText, as DocBook's. Given blocks, not a
  // doc, it writes no <shortdesc>, the summary that repeats a doc's first words.
  { name: 'DITA', package: '@portable-doc/text', export: 'toDita', writes: 'dita', write: (blocks) => ({ output: toDita(blocks) }) },
  // Textile for Redmine: its character references part words, never join them.
  { name: 'Textile', package: '@portable-doc/text', export: 'toTextile', writes: 'textile', write: (blocks) => ({ output: toTextile(blocks) }) },
  // BBCode for forums, phpBB's flavour: a zero-width space after an escaped [ parts no word.
  { name: 'BBCode', package: '@portable-doc/text', export: 'toBBCode', writes: 'bbcode', write: (blocks) => ({ output: toBBCode(blocks) }) },
  // Rich Text Format for word processors: its \uN? escapes hold every letter past ASCII, so the tests read
  // its text through rtfText below.
  { name: 'RTF', package: '@portable-doc/text', export: 'toRtf', writes: 'rtf', write: (blocks) => ({ output: toRtf(blocks) }) },
  // SSML for text-to-speech, read through ssmlText below. It says a table's size and head row, not its
  // body cells, and a code block's size, not its source: those paths are listed as lost.
  { name: 'SSML', package: '@portable-doc/text', export: 'toSsml', writes: 'ssml', write: (blocks) => ({ output: toSsml(blocks), lost: ssmlSummarised(blocks) }) },
  // MJML for newsletters: HTML inside <mj-text>, its words read as an HTML writer's are, an address in an attribute.
  { name: 'MJML', package: '@portable-doc/text', export: 'toMjml', writes: 'mjml', write: (blocks) => ({ output: toMjml(blocks) }) },
  // reveal.js slides: the MJML writer's HTML in <section>s, its words read as an HTML writer's are.
  { name: 'reveal.js', package: '@portable-doc/text', export: 'toRevealJs', writes: 'revealjs', write: (blocks) => ({ output: toRevealJs(blocks) }) },
  // The messages a doc posts as, in Slack's mrkdwn and Discord's Markdown, read as one text with a
  // blank line between messages: a message's cut falls between words, never inside one.
  { name: 'Slack messages', package: '@portable-doc/text', export: 'toChatMessages', writes: 'slack', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n\n') }) },
  { name: 'Discord messages', package: '@portable-doc/text', export: 'toChatMessages', writes: 'discord', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }) },
  // JSON lines for a search index, one per section: a test reads them through chunkText below, as an
  // index does, since a JSON escape (\n, \") would join a letter to a word.
  { name: 'search chunks', package: '@portable-doc/text', export: 'toChunks', writes: 'jsonl', write: (blocks) => ({ output: toChunks(blocks) }) },
  {
    name: 'round-trip Markdown',
    package: '@portable-doc/text',
    export: 'toMarkdown',
    writes: 'markdown',
    // A portabledoc fence holds its blocks as JSON: what it writes is what reads back.
    write: (blocks) => {
      const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
      return { output: markdown, lost: lost.map((l) => l.path), readBack: fromMarkdown(markdown) };
    },
  },
  { name: 'HTML', package: '@portable-doc/react', export: 'renderPortableDocument', writes: 'html', write: (blocks) => ({ output: renderPortableDocument(blocks) }) },
  // One whole page around the HTML, as a server with no React of its own serves a doc.
  { name: 'HTML page', package: '@portable-doc/react', export: 'renderPage', writes: 'html', write: (blocks) => ({ output: renderPage(blocks) }) },
  {
    // What the CLI's render and preview write: the HTML with the field and embed block writers.
    name: 'HTML with field and embed blocks',
    package: '@portable-doc/react',
    export: 'renderPortableDocument',
    writes: 'html',
    write: (blocks) => ({ output: renderPortableDocument(blocks, { blocks: { ...fieldBlocks, ...embedBlocks() } }) }),
  },
  // The editor's Markdown for a file a person takes away: the canvas element's toMarkdown(),
  // which runs blocksToExportMarkdown.
  {
    name: 'editor export',
    package: '@portable-doc/editor',
    export: 'blocksToExportMarkdown',
    method: '<bp-paper-canvas>.toMarkdown',
    writes: 'markdown',
    write: (blocks) => ({ output: blocksToExportMarkdown(blocks) }),
  },
  {
    // The editor's source mode: Markdown that reads back as the same blocks, with what Markdown
    // cannot say carried as a block's JSON in an HTML comment.
    name: 'editor source',
    package: '@portable-doc/editor',
    export: 'blocksToMarkdown',
    writes: 'markdown',
    write: (blocks) => {
      const markdown = blocksToMarkdown(blocks);
      return { output: markdown, readBack: markdownToBlocks(markdown) };
    },
  },
];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"' };
/** A DocBook article's text: each tag a space, each entity its character (a code block's &#13; a carriage return). */
export const docbookText = (xml) => xml.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#13);/g, (_, e) => ENTITIES[e] ?? '\r');

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** An OPML outline's words: the head's title, then each text and _note attribute, decoded, one a line. */
export const opmlText = (xml) =>
  [...xml.matchAll(/<title>([^<]*)<\/title>|\s(?:text|_note)="([^"]*)"/g)]
    .map((m) => (m[1] ?? m[2]).replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+));/g, (_, e, n) => (e ? XML_ENTITIES[e] : String.fromCodePoint(Number(n)))))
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
// The fields toSsml summarises in words, under any name a code block's source has.
const CODE_FIELDS = ['value', 'code', 'text', 'content'];
/** The paths of the parts toSsml says only the size of: each table's rows, each code block's, code tab's and diff's source. */
function ssmlSummarised(blocks) {
  const out = [];
  const walk = (x, path) => {
    if (Array.isArray(x)) return x.forEach((y, i) => walk(y, `${path}/${i}`));
    if (!x || typeof x !== 'object') return;
    if (x.type === 'table') out.push(`${path}/rows`);
    if (x.type === 'diff') out.push(`${path}/diff`);
    // Every name, there or not: an alias case names the field it reads (a tab's as tabs[0].value).
    const sources = x.type === 'code' ? [`${path}/`] : x.type === 'code-tabs' && Array.isArray(x.tabs) ? x.tabs.flatMap((_, i) => [`${path}/tabs/${i}/`, `${path}/tabs[${i}].`]) : [];
    for (const at of sources) for (const k of CODE_FIELDS) out.push(`${at}${k}`);
    for (const [k, v] of Object.entries(x)) walk(v, `${path}/${k}`);
  };
  walk(blocks, '/blocks');
  return out;
}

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
