// SPDX-License-Identifier: Apache-2.0
// render --format typst: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTypst } from '../typst.js';

export const writer = {
  order: 150,
  format: {
    // Not a playground tab yet. An image is a path Typst reads beside the .typ file; nothing is read here.
    name: 'typst', writer: '@portable-doc/text toTypst', about: 'Typst markup for papers and reports, to compile with typst compile', key: 'typst', ending: 'typ', mcp: true, options: [], flags: [],
    write: (doc) => toTypst(doc),
  },
  registry: [
    // Typst markup: its backslash escapes part words, never join them.
    { order: 130, name: 'Typst', package: '@portable-doc/text', export: 'toTypst', writes: 'typst', write: (blocks) => ({ output: toTypst(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Typst: {
    anchors: {
      excused: [
        ['heading', 'Typst writes a <label> only on a heading with its own id; a heading anchored at its words gets none'],
        ['link', 'Typst links a #link only to a heading with its own id, the one with a <label>; any other is its words alone'],
      ],
    },
    'block-ids': {
      excused: [
        ['block', 'Typst writes a <label> on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor'],
        ['link', 'Typst links a #link only to a heading with its own id, the one with a <label>; any other is its words alone'],
      ],
    },
    callouts: {
      // A stroked #block: the tone's label in bold, then the title.
      shows: 'label',
    },
    code: {
      unread: 'no Typst reader here yet: packages/text/typst.test.mjs pins its code (a ```lang raw block, its fence longer than any run of backticks in the code)',
    },
    diagrams: {
      excused: [
        ['source', 'Typst writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    expandables: {
      marks: { mark: /^\*(.+)\*$/m },
    },
    lists: {
      unread: "no Typst reader here yet: packages/text/typst.test.mjs pins its lists (- and + nested by indent, ☐ and ☒ boxes, a start as the first item's number)",
    },
    meta: {
      excused: { date: '#set document(date: datetime(...)): the writer writes none yet', description: '#set document(description:): the writer writes none yet' },
      dayOnly: "Typst's datetime() for a document's date is a day",
    },
    parse: {
      parse: { as: null, why: 'it parses only by running its own toolchain, which the test machines do not have; the keep tests read its words back' },
    },
    spans: {
      excused: [
        ['merged', 'writes a table with spans in the plain-text form (tableParts gives null), as a paragraph: no merged cells yet'],
      ],
    },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^ *\+ /m,
    },
    title: {
      lang: 'nb',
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
