// SPDX-License-Identifier: Apache-2.0
// render --format text: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toPlainText } from '../index.js';

export const writer = {
  order: 30,
  format: {
    name: 'text', writer: '@portable-doc/text toPlainText', about: 'plain text', key: 'text', mcp: true, options: ['width', 'links', 'omit_types'], flags: ['--width', '--links', '--images'], write: (doc) => toPlainText(doc),
    label: 'Text', file: ['txt', 'text/plain;charset=utf-8'],
  },
  registry: [
    { order: 20, name: 'plain text', package: '@portable-doc/text', export: 'toPlainText', writes: 'text', write: (blocks) => ({ output: toPlainText(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'plain text': {
    anchors: {
      noAnchors: 'plain text has no links, so no place a link can land',
    },
    'block-ids': {
      noAnchors: 'plain text has no links, so no place a link can land',
    },
    callouts: {
      shows: 'label',
    },
    expandables: {
      // No bold in the format: the summary is the first line, the body after it.
      marks: { mark: /^[ \t]*(\S.*)$/m },
    },
    'eyebrow-badge': {
      drops: [
        ['tone', "a badge's colour: its tone is written as a word in its brackets, so no meaning rides on colour alone"],
        ['anchor', "a badge's placement: under the byline or in the flow, a layout plain text has no place for"],
      ],
    },
    headings: {
      excused: [
        ['level', 'plain text writes a heading as a line of its words, with no mark of its level'],
      ],
      read: true,
    },
    'link-words': {
      wordsThenAddress: ['plain text has no link form: the words, then the address in parentheses', (o) => o],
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
      noPlace: 'plain text has no header',
    },
    parse: {
      parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
    },
    steps: {
      form: null,
    },
    tables: {
      excused: [
        ['rows', "a row whose cells hold only spaces is a blank line, and plain text drops blank lines at a block's ends"],
      ],
    },
    title: {
      excused: { title: 'a body to place in a page of your own, which holds the title' },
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
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
