// SPDX-License-Identifier: Apache-2.0
// render --format bbcode: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toBBCode } from '../bbcode.js';

export const writer = {
  order: 180,
  format: {
    // Not a playground tab yet. MCP writes the default flavour, phpBB's.
    name: 'bbcode', writer: '@portable-doc/text toBBCode', about: 'BBCode for phpBB, vBulletin, Steam and game forums', key: 'bbcode', ending: 'txt', mcp: true, options: [], flags: ['--bbcode-flavor'],
    write: (doc, o = {}) => toBBCode(doc, { flavor: o.bbcodeFlavor ?? 'phpbb' }),
  },
  registry: [
    // BBCode for forums, phpBB's flavour: a zero-width space after an escaped [ parts no word.
    { order: 160, name: 'BBCode', package: '@portable-doc/text', export: 'toBBCode', writes: 'bbcode', write: (blocks) => ({ output: toBBCode(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  BBCode: {
    anchors: {
      noAnchors: 'forum BBCode has no anchors a post can link inside itself',
    },
    'block-ids': {
      noAnchors: 'forum BBCode has no anchors a post can link inside itself',
    },
    callouts: {
      // BBCode has no callout: a [quote] led by its label in [b].
      shows: 'label',
    },
    code: {
      unread: 'no BBCode reader here yet: packages/text/bbcode.test.mjs pins its code ([code] with the source as written, a zero-width space in each [/code; no language)',
    },
    diagrams: {
      excused: [
        ['source', 'BBCode writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    expandables: {
      marks: { mark: /^\[b\](.+)\[\/b\]$/m },
    },
    'link-words': {
      excused: [
        ['mailto', "the BBCode writer links only http and https, which every forum's [url] takes: a mailto: link is its words, then the address as text"],
        ['tel', "the BBCode writer links only http and https, which every forum's [url] takes: a tel: link is its words, then the address as text"],
        ['words in table', 'BBCode has no table every forum knows: a table is a [code] block of aligned columns, where a link is its words, then the address'],
      ],
    },
    lists: {
      unread: 'no BBCode reader here yet: packages/text/bbcode.test.mjs pins its lists ([list] and [list=1] round [*] items, nested lists inside an item, ☐ and ☒ boxes; a start other than 1 is not kept)',
    },
    meta: {
      noPlace: 'a forum post; the forum holds who wrote it and when',
    },
    parse: {
      parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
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
      form: /\[list=1\]/,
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
