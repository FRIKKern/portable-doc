// SPDX-License-Identifier: Apache-2.0
// render --format textile: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTextile } from '../textile.js';

export const writer = {
  order: 170,
  format: {
    // Not a playground tab yet.
    name: 'textile', writer: '@portable-doc/text toTextile', about: 'Textile for Redmine issues and wikis and other Textile wikis', key: 'textile', ending: 'textile', mcp: true, options: [], flags: [],
    write: (doc) => toTextile(doc),
  },
  registry: [
    // Textile for Redmine: its character references part words, never join them.
    {
      order: 150, name: 'Textile', package: '@portable-doc/text', export: 'toTextile', writes: 'textile', write: (blocks) => ({ output: toTextile(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'Textile writes h2(#id). only on a heading with its own id; a heading anchored at its words gets none'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'Textile writes (#id) on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor'],
          ],
        },
        callouts: {
          // Textile has no callout: its label in bold, as plain text's.
          shows: 'label',
        },
        code: {
          unread: 'no Textile reader here yet: packages/text/textile.test.mjs pins its code (<pre><code class="lang"> with a language, else bc. or <pre>, the source as written)',
        },
        diagrams: {
          excused: [
            ['source', 'Textile writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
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
        'item-blocks': {
          excused: [
            ['*', 'inside', 'a Textile an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again'],
            ['*', 'numbering', 'a Textile an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again'],
          ],
        },
        'link-words': {
          excused: [
            ['title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
          ],
        },
        lists: {
          unread: 'no Textile reader here yet: packages/text/textile.test.mjs pins its lists (* and # by level, ☐ and ☒ boxes; a start other than 1 is not kept)',
        },
        meta: {
          noPlace: 'Textile has no header',
        },
        parse: {
          parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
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
          form: /^#+ /m,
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
    },
  ],
};
