// SPDX-License-Identifier: Apache-2.0
// render --format org: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toOrg } from '../org.js';

export const writer = {
  order: 100,
  format: {
    name: 'org', writer: '@portable-doc/text toOrg', about: 'an Emacs Org file', key: 'org', mcp: true, options: [], flags: [], write: (doc) => toOrg(doc),
    label: 'Org', file: ['org', 'text/org;charset=utf-8'],
  },
  registry: [
    // An Emacs Org file: its zero-width spaces part markup from words, never a word.
    {
      order: 80, name: 'Org', package: '@portable-doc/text', export: 'toOrg', writes: 'org', write: (blocks) => ({ output: toOrg(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'Org writes a CUSTOM_ID only on a heading with its own id; a heading anchored at its words gets none'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'Org writes a CUSTOM_ID on a heading only, and no <<id>> target before any other block'],
          ],
        },
        callouts: {
          shows: { read: (org) => /^#\+BEGIN_(\w+)/m.exec(org)?.[1], kinds: { info: ['NOTE', 'IMPORTANT'], success: ['TIP'], warning: ['WARNING'], danger: ['CAUTION'], neutral: ['NOTE'], loss: ['CAUTION'], peace: ['NOTE'] } },
        },
        code: {
          unread: "fromOrg takes a block's common indent off its code, so it cannot read a source back byte for byte: packages/text/org.test.mjs pins its code (#+BEGIN_SRC with its language, a , before a line opening with * or #+)",
        },
        diagrams: {
          excused: [
            ['source', 'Org writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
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
        headings: {
          excused: [
            ['order', 'inside a list or a block Org has no heading: a heading there is its words in bold'],
            ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
          ],
          read: true,
        },
        lists: {
          unread: 'fromOrg reads no [@n] start: packages/text/org.test.mjs pins its lists (- and 1. nested by indent, [ ] and [X] boxes, a start as [@n])',
        },
        meta: {
          excused: { description: '#+DESCRIPTION: the writer writes none yet' },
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
          form: /^ *\d+\. /m,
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
            ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
          ],
        },
      },
    },
  ],
};
