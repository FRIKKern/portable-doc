// SPDX-License-Identifier: Apache-2.0
// render --format rtf: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRtf } from '../rtf.js';

export const writer = {
  order: 190,
  format: {
    // Not a playground tab yet. Text, not a zip: no picture is embedded, so it reads no file.
    name: 'rtf', writer: '@portable-doc/text toRtf', about: 'Rich Text Format for WordPad, TextEdit and any word processor', key: 'rtf', ending: 'rtf', mcp: true, options: [], flags: [],
    write: (doc) => toRtf(doc),
  },
  registry: [
    // Rich Text Format for word processors: its \uN? escapes hold every letter past ASCII, so the tests read
    // its text through rtfText (scripts/lib/writers.mjs).
    { order: 170, name: 'RTF', package: '@portable-doc/text', export: 'toRtf', writes: 'rtf', write: (blocks) => ({ output: toRtf(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  RTF: {
    anchors: {
      noAnchors: 'the RTF writer writes no bookmarks: a #link is its words alone',
    },
    'block-ids': {
      noAnchors: 'the RTF writer writes no bookmarks: a #link is its words alone',
    },
    callouts: {
      // RTF: a bordered paragraph led by its label in bold.
      shows: 'label',
    },
    diagrams: {
      excused: [
        ['source', 'RTF writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    expandables: {
      // RTF: a paragraph of the summary in a {\b } group.
      marks: { mark: /^\\pard\\plain\\s0[^ ]* \{\\b (.*)\}\\par$/m },
    },
    'item-blocks': {
      excused: [
        ['table', 'inside', 'an RTF table is \\trowd rows at the margin, outside any paragraph: a table under an item is written after it, not indented under its words'],
        ['table', 'numbering', 'an RTF table is \\trowd rows at the margin, outside any paragraph: a table under an item is written after it, not indented under its words'],
      ],
    },
    lists: {
      unread: 'fromRtf reads every list flat, its items at one level: packages/text/rtf.test.mjs pins its lists (\\pntext bullets, numbers from the start and ☐ ☒ boxes, \\li a quarter inch deeper for each list an item is in)',
    },
    meta: {
      excused: { description: '{\\doccomm}: the writer writes none yet' },
      dayOnly: '{\\creatim} holds a year, month and day; the writer writes no hour',
    },
    parse: {
      parse: { as: 'rtf' },
    },
    spans: {
      excused: [
        ['merged', 'writes a table with spans in the plain-text form (tableParts gives null), as a paragraph: no merged cells yet'],
      ],
    },
    steps: {
      // RTF: paragraphs led by a \pntext number.
      form: /\{\\pntext 1\.\\tab\}/,
    },
    title: {
      // RTF names a language by a Windows number (\langN), not a BCP 47 tag: the writer writes none.
      lang: null,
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
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
