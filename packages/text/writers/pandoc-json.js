// SPDX-License-Identifier: Apache-2.0
// render --format pandoc-json: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toPandocJson } from '../pandoc-json.js';

// Reached through this file, @portable-doc/text/writers/pandoc-json, not the package root.
export { toPandocJson };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is run: the user pipes it to pandoc -f json.
    name: 'pandoc-json', writer: '@portable-doc/text toPandocJson', about: "Pandoc's JSON document tree, for pandoc -f json to turn into Word, LaTeX, EPUB or any Pandoc output", key: 'pandoc_json', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toPandocJson(doc),
  },
  registry: [
    // Pandoc's JSON tree: a block list holds no meta, so its meta is empty. Each run of words is one Str
    // (runs), so a test finds a doc's words side by side in the output as written.
    { order: 209, name: 'Pandoc JSON', package: '@portable-doc/text', export: 'toPandocJson', writes: 'pandoc-json', write: (blocks) => ({ output: toPandocJson(blocks, { runs: true }) }) },
  ],
};

// No writers-keep test reads Pandoc's JSON tree yet: a JSON string writes a line end as \n, which joins its
// n to the next word, so the output is no text to read words from. packages/text/pandoc-json-writer.test.mjs
// reads the tree and pins the form.
const PINNED = (what) => `no Pandoc JSON reader here yet: packages/text/pandoc-json-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
// Blocks with no form in Pandoc's tree (cards, columns, tabs, terminal, steps, charts and the rest) are
// written as their plain text in Para, so their words stay but their shape is dropped.
export const keeps = {
  'Pandoc JSON': {
    anchors: { noAnchors: PINNED("anchors: each Header's id is the heading's anchor, by the renderer's rule") },
    'block-ids': { noAnchors: "Pandoc JSON keeps no block's id: only a Header carries one, the heading's anchor" },
    callouts: { unread: PINNED("callouts (a Div with the tone as its class and the title, or the tone's label, as its title attribute)") },
    code: { unread: PINNED('code (a CodeBlock with the language as its class)') },
    'code-tabs': { unread: PINNED('blocks with no Pandoc form, code tabs among them, written as their plain text in Para') },
    diagrams: { unread: PINNED('code, where a diagram is its plain text in Para') },
    embeds: { unread: PINNED('blocks with no Pandoc form, embeds among them, written as their plain text in Para') },
    equations: { unread: PINNED('math (an equation a Para of Math, DisplayMath when displayed, else InlineMath)') },
    escape: { unread: PINNED('escape: the tree is serialised once by JSON.stringify, so { } < > " and \\ in doc text stay text') },
    expandables: { unread: PINNED('blocks with no Pandoc form, expandables among them, written as their plain text in Para') },
    footnotes: { unread: PINNED('footnotes (each [n] after a word that names a note is a Note in its place)') },
    images: { unread: PINNED('images (an Image in Para, or in a Figure with its caption)') },
    'item-blocks': { unread: PINNED("lists, where an item's blocks follow its Plain line in the item") },
    'link-words': { unread: PINNED("links: a link's words are the Link's inlines, its address the Link's target") },
    lists: { unread: PINNED('lists (BulletList, OrderedList with its start, DefinitionList, ☐ and ☒ for a checklist)') },
    marks: { unread: PINNED('marks (Strong, Emph, Underline, Strikeout, Superscript, Subscript and Code)') },
    meta: { unread: PINNED('meta (title, author, date, lang, description and keywords); the registry writes a block list, which has none') },
    parse: { parse: { as: 'json' } },
    quotes: { unread: PINNED('quotes (a BlockQuote, the source a — line in it)') },
    spans: { unread: 'a Pandoc table written here has no merged cells: a table with spans is written in the plain-text form, as Para' },
    stats: { unread: PINNED('blocks with no Pandoc form, written as their plain text in Para') },
    steps: { unread: PINNED('blocks with no Pandoc form, steps among them, written as their plain text in Para') },
    terminal: { unread: PINNED('blocks with no Pandoc form, terminal blocks among them, written as their plain text in Para') },
    title: { unread: PINNED("title (meta's title and lang); the registry writes a block list, which has none") },
    words: { unread: PINNED('words: each word of the plain text is in a string of the tree') },
  },
};
