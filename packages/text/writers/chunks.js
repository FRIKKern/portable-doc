// SPDX-License-Identifier: Apache-2.0
// render --format chunks: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toChunks } from '../chunks.js';

export const writer = {
  order: 290,
  format: {
    // One JSON line per section, each string JSON-escaped, so no word of the doc can end a line or a field.
    name: 'chunks', writer: '@portable-doc/text toChunks', about: 'JSON lines for a search or embedding index, one a section with its heading path, anchor, plain text, words and links', key: 'chunks', ending: 'jsonl', mcp: true, options: [], flags: ['--max-words'],
    write: (doc, o = {}) => toChunks(doc, { maxWords: o.maxWords }),
  },
  registry: [
    // JSON lines for a search index, one per section: a test reads them through chunkText (scripts/lib/writers.mjs), as an
    // index does, since a JSON escape (\n, \") would join a letter to a word.
    { order: 230, name: 'search chunks', package: '@portable-doc/text', export: 'toChunks', writes: 'jsonl', write: (blocks) => ({ output: toChunks(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'search chunks': {
    anchors: {
      excused: [
        ['heading', "a chunk starts at a heading at the top; one in a card, callout or list item is inside its section's chunk, with no anchor of its own"],
      ],
    },
    'block-ids': {
      noAnchors: "a chunk is one section, its anchor its heading's; a search hit opens the section, not a block inside it",
    },
    callouts: {
      unread: "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its callouts are read where plain text's are; scripts/callout-rule.test.mjs counts its words",
    },
    code: {
      unread: "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its code is read where plain text's is; packages/text/chunks.test.mjs pins code kept",
    },
    embeds: {
      unread: 'its JSON lines hold each section\'s plain text, written by toPlainText as the plain text row is, with each " escaped for JSON',
    },
    equations: {
      unread: "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its equations are read where plain text's are",
    },
    expandables: {
      unread: "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, so its expandables are read where plain text's are",
    },
    images: {
      unread: "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its images are read where plain text's are, and each address is in its line's links",
    },
    'link-words': {
      wordsThenAddress: ["a chunk's text is plain text: the words, the address after them and in its links list", (o) => o.split('\n').filter(Boolean).map((l) => JSON.parse(l).text).join('\n')],
    },
    lists: {
      unread: "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its lists are read where plain text's are",
    },
    marks: {
      excused: [
        ['strong', 'plain text has no marks: a run is written as its words, and search chunks hold plain text'],
        ['em', 'plain text has no marks: a run is written as its words, and search chunks hold plain text'],
        ['code', 'plain text has no marks: a run is written as its words, and search chunks hold plain text'],
        ['strike', 'plain text has no marks: a run is written as its words, and search chunks hold plain text'],
      ],
    },
    meta: {
      unread: "an index's chunks are a doc's sections, each with its heading path; a chunk has no field for the doc's meta",
    },
    parse: {
      parse: { as: 'jsonl' },
    },
    steps: {
      form: null,
    },
    title: {
      unread: "an index's chunks are a doc's sections, each with its heading path; a chunk has no field for the doc's title or language",
    },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
