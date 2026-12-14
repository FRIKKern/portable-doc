// SPDX-License-Identifier: Apache-2.0
// render --format man: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMan } from '../man.js';

export const writer = {
  order: 70,
  format: {
    name: 'man', writer: '@portable-doc/text toMan', about: 'a roff man page', key: 'man', mcp: true, options: [], flags: ['--man-section', '--name'], write: (doc, o = {}) => toMan(doc, { name: o.name, section: o.manSection }),
    label: 'Man page', file: ['1', 'text/troff;charset=utf-8'],
  },
  registry: [
    // A roff man page: its escapes (\f[B], \[rs], \-, \&) part words, never join them.
    { order: 50, name: 'man page', package: '@portable-doc/text', export: 'toMan', writes: 'roff', write: (blocks) => ({ output: toMan(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'man page': {
    anchors: {
      noAnchors: 'a man(7) page has no anchors: a reader pages through it',
    },
    'block-ids': {
      noAnchors: 'a man(7) page has no anchors: a reader pages through it',
    },
    callouts: {
      shows: 'label',
    },
    diagrams: {
      excused: [
        ['source', 'man page writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    expandables: {
      marks: { mark: /^\\f\[B\](.+)\\f\[R\]$/m },
    },
    headings: {
      excused: [
        ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
        ['parent', 'a man page has two heading levels, .SH and .SS, and its first h1 names the page: an h3 and the h4 under it are both .SS'],
      ],
      read: true,
    },
    'link-words': {
      wordsThenAddress: ['a man page reader shows no link: the words, then the address in angle brackets', (o) => o.replace(/\\f\[[A-Z]*\]|\\&/g, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'))],
    },
    marks: {
      excused: [
        ['strike', 'roff has no struck-through font'],
        ['code', 'a man page writes a literal in bold, as man pages do: roff has no fixed-width font a terminal shows'],
      ],
    },
    meta: {
      noPlace: { author: '.TH holds a name, section, date and version; an AUTHORS section would add words to the body', description: "NAME's description is the doc's first paragraph" },
    },
    parse: {
      parse: { as: null, why: 'it parses only by running its own toolchain, which the test machines do not have; the keep tests read its words back' },
    },
    spans: {
      excused: [
        ['spread', "writes a table with spans in the plain-text form (tableParts gives null), as a paragraph, not its table form; the spaces before a row's first cell can go"],
      ],
    },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\.IP "\d+\."/m,
    },
    title: {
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
