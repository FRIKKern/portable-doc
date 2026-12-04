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
        'link-words': {
          excused: [
            ['marks', 'reStructuredText cannot nest inline markup in a hyperlink reference: its words are written plain'],
          ],
        },
        lists: {
          unread: 'no rst reader here yet: packages/text/rst.test.mjs pins its lists (* and #. items, each start kept, nested lists indented between blank lines)',
        },
        marks: {
          excused: [
            ['strike', 'reStructuredText has no strike'],
            ['strong', 'reStructuredText inline markup does not nest: a run under two marks, or a mark in or over a link, keeps one', (run) => run.marks.length > 1 || run.link],
            ['em', 'reStructuredText inline markup does not nest: a run under two marks, or a mark in or over a link, keeps one', (run) => run.marks.length > 1 || run.link],
          ],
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
