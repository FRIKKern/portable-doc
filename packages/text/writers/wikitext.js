// SPDX-License-Identifier: Apache-2.0
// render --format wikitext: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toWikitext } from '../wikitext.js';

export const writer = {
  order: 80,
  format: {
    name: 'wikitext', writer: '@portable-doc/text toWikitext', about: 'MediaWiki markup', key: 'wikitext', mcp: true, options: [], flags: [], write: (doc) => toWikitext(doc),
    label: 'Wikitext', file: ['wiki', 'text/x-wiki;charset=utf-8'],
  },
  registry: [
    // MediaWiki wikitext: <nowiki> runs and entities part words, never join them.
    {
      order: 60, name: 'wikitext', package: '@portable-doc/text', export: 'toWikitext', writes: 'wikitext', write: (blocks) => ({ output: toWikitext(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'wikitext writes no id on a heading; MediaWiki anchors it at its words, spaces as underscores'],
            ['id', 'wikitext writes no id on a heading; MediaWiki anchors it at its words, spaces as underscores'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'wikitext writes no {{anchor}} or <span id> before a block'],
          ],
        },
        callouts: {
          shows: 'label',
        },
        code: {
          unread: 'no wikitext reader here yet: packages/text/wikitext.test.mjs pins its code (<syntaxhighlight> with a lang it knows)',
        },
        diagrams: {
          excused: [
            ['source', 'wikitext writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /^'''(.+)'''$/m },
        },
        headings: {
          excused: [
            ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
          ],
          read: true,
        },
        'item-blocks': {
          excused: [
            ['*', 'inside', 'a wikitext an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again'],
            ['*', 'numbering', 'a wikitext an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again'],
          ],
        },
        lists: {
          unread: 'no wikitext reader here yet: packages/text/wikitext.test.mjs pins its lists (* and # by level, ☐ and ☑ boxes; a start other than 1 is not kept)',
        },
        meta: {
          noPlace: "a wiki page's history holds who wrote it and when; wikitext has no header",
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
