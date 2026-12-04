// SPDX-License-Identifier: Apache-2.0
// render --format asciidoc: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toAsciiDoc } from '../asciidoc.js';

export const writer = {
  order: 110,
  format: {
    name: 'asciidoc', writer: '@portable-doc/text toAsciiDoc', about: 'AsciiDoc for Asciidoctor and Antora', key: 'asciidoc', mcp: true, options: [], flags: [], write: (doc) => toAsciiDoc(doc),
    label: 'AsciiDoc', file: ['adoc', 'text/asciidoc;charset=utf-8'],
  },
  registry: [
    // AsciiDoc for Asciidoctor: its backslashes and {empty} part markup from words, never a word.
    {
      order: 90, name: 'AsciiDoc', package: '@portable-doc/text', export: 'toAsciiDoc', writes: 'asciidoc', write: (blocks) => ({ output: toAsciiDoc(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'AsciiDoc writes [[id]] only on a heading with its own id; a heading anchored at its words gets none'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'AsciiDoc writes [[id]] on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor'],
          ],
        },
        callouts: {
          shows: {
            read: (adoc) => {
              const m = /^\[(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$|^(NOTE|TIP|IMPORTANT|WARNING|CAUTION): /m.exec(adoc);
              return m ? m[1] ?? m[2] : undefined;
            },
            kinds: { info: ['NOTE', 'IMPORTANT'], success: ['TIP'], warning: ['WARNING'], danger: ['CAUTION'], neutral: ['NOTE'], loss: ['CAUTION'], peace: ['NOTE'] },
          },
        },
        code: {
          unread: "fromAsciiDoc trims each line's trailing spaces, so it cannot read a source back byte for byte: packages/text/asciidoc.test.mjs pins its code ([source,lang] over ----, the delimiter longer when the source holds a line of dashes)",
        },
        'code-tabs': {
          excused: [
            ['tabs', "Asciidoctor's [tabs] comes from the asciidoctor-tabs extension, which a reader may not have: each tab is its label in bold over a [source] block"],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /^\.(\S.*)\n\[%collapsible(?:%open)?\]$/m, open: /^\[%collapsible(%open)?\]$/m },
        },
        headings: {
          excused: [
            ['order', 'inside a list or a delimited block AsciiDoc has no section: a heading there is its words in bold'],
            ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
          ],
          read: true,
        },
        lists: {
          unread: 'fromAsciiDoc reads no [x] boxes and nests by marker, five deep: packages/text/asciidoc.test.mjs pins its lists (* and . by level, [start=N] on the outer list, * [x] and * [ ] boxes)',
        },
        meta: {
          excused: { description: ':description: the writer writes none yet' },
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
          form: /^\.+ /m,
        },
        title: {
          lang: 'nb',
        },
      },
    },
  ],
};
