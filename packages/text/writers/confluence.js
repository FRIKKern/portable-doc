// SPDX-License-Identifier: Apache-2.0
// render --format confluence: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toConfluence } from '../confluence.js';

export const writer = {
  order: 60,
  format: {
    name: 'confluence', writer: '@portable-doc/text toConfluence', about: 'Confluence storage format', key: 'confluence', mcp: true, options: ['omit_types'], flags: [], write: (doc) => toConfluence(doc),
    label: 'Confluence', file: ['xml', 'application/xml;charset=utf-8'],
  },
  registry: [
    // Confluence storage format is XML: its words are read from the whole output, a code macro's CDATA too.
    {
      order: 40, name: 'Confluence', package: '@portable-doc/text', export: 'toConfluence', writes: 'xml', write: (blocks) => ({ output: toConfluence(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'Confluence storage format writes no anchor macro in a heading; Confluence anchors a heading at the page title and its words'],
            ['id', 'Confluence storage format writes no anchor macro in a heading; Confluence anchors a heading at the page title and its words'],
            ['link', 'Confluence storage format writes a #link as its words alone, with no link to the heading'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'Confluence storage format writes no anchor macro before a block'],
            ['link', 'Confluence storage format writes a #link to a block as its words alone, with no link to the id'],
          ],
        },
        callouts: {
          shows: {
            read: (xml) => /<ac:structured-macro ac:name="([\w-]+)"/.exec(xml)?.[1],
            kinds: { info: ['info'], neutral: ['info'], peace: ['info'], success: ['tip'], warning: ['note'], danger: ['warning'], loss: ['warning'] },
          },
        },
        'code-tabs': {
          excused: [
            ['tabs', 'Confluence has no tabs macro of its own (tabs come from marketplace apps): each tab is its label in bold over a code macro'],
          ],
        },
        diagrams: {
          excused: [
            ['source', 'Confluence writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">([^<]*)<\/ac:parameter>/ },
        },
        headings: {
          excused: [
            ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
          ],
          read: true,
        },
        'link-words': {
          excused: [
            ['title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
          ],
        },
        meta: {
          noPlace: "the page's own fields hold it, outside the storage format",
        },
        parse: {
          // Confluence storage format is XML with no root element: a page body is a run of elements.
          parse: { as: 'xml fragment' },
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
          form: /<ol>/,
        },
        title: {
          excused: { title: "the page's own title field holds it, outside the storage format" },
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
