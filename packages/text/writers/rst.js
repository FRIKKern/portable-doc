// SPDX-License-Identifier: Apache-2.0
// render --format rst: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRst } from '../rst.js';

export const writer = {
  order: 90,
  format: {
    name: 'rst', writer: '@portable-doc/text toRst', about: 'reStructuredText for Sphinx', key: 'rst', mcp: true, options: [], flags: [], write: (doc) => toRst(doc),
    label: 'reStructuredText', file: ['rst', 'text/x-rst;charset=utf-8'],
  },
  registry: [
    // reStructuredText for Sphinx: its backslash escapes part words, never join them.
    {
      order: 70, name: 'reStructuredText', package: '@portable-doc/text', export: 'toRst', writes: 'rst', write: (blocks) => ({ output: toRst(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'rst writes a .. _id: target only on a heading with its own id; a heading anchored at its words gets none'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'rst writes a .. _id: target on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor'],
          ],
        },
        callouts: {
          shows: {
            read: (rst) => /^\.\. ([\w-]+)::/m.exec(rst)?.[1],
            kinds: { info: ['note', 'important', 'hint', 'attention'], neutral: ['note'], peace: ['note'], success: ['tip'], warning: ['warning'], danger: ['danger', 'caution', 'error'], loss: ['danger'] },
          },
        },
        code: {
          unread: 'no rst reader here yet: packages/text/rst.test.mjs pins its code (.. code-block:: with a lang Pygments knows, else text, the body indented)',
        },
        diagrams: {
          excused: [
            ['source', 'reStructuredText writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /^\*\*(.+)\*\*$/m },
        },
        headings: {
          excused: [
            ['level', 'rst has sections only at the top: a heading in a list or a callout is a rubric, which has no level'],
            ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
          ],
          read: true,
        },
        lists: {
          unread: 'no rst reader here yet: packages/text/rst.test.mjs pins its lists (* and #. items, each start kept, nested lists indented between blank lines)',
        },
        meta: {
          excused: { author: ':Authors: docinfo: the writer writes none yet', date: ':Date: docinfo: the writer writes none yet', description: '.. meta:: :description: the writer writes none yet' },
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
          form: /^ *(?:#|\d+)\. /m,
        },
        title: {
          lang: null,
        },
      },
    },
  ],
};
