// SPDX-License-Identifier: Apache-2.0
// render --format jira: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toJira } from '../jira.js';

export const writer = {
  order: 140,
  format: {
    // Not a playground tab yet.
    name: 'jira', writer: '@portable-doc/text toJira', about: 'Jira wiki markup to paste into an issue or a comment', key: 'jira', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toJira(doc),
  },
  registry: [
    // Jira wiki markup: its backslash escapes and character references part words, never join them.
    {
      order: 120, name: 'Jira', package: '@portable-doc/text', export: 'toJira', writes: 'jira', write: (blocks) => ({ output: toJira(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'Jira wiki markup writes no {anchor} macro on a heading'],
            ['id', 'Jira wiki markup writes no {anchor} macro on a heading'],
            ['link', 'Jira wiki markup writes a #link as its words alone, with no link to the heading'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'Jira wiki markup writes no {anchor} macro before a block'],
            ['link', 'Jira wiki markup writes a #link to a block as its words alone, with no link to the id'],
          ],
        },
        callouts: {
          // Jira's panels, as Confluence's macros: {note} is its yellow caution, {warning} the red one.
          shows: {
            read: (jira) => /^\{(info|tip|note|warning)[:}]/m.exec(jira)?.[1],
            kinds: { info: ['info'], neutral: ['info'], peace: ['info'], success: ['tip'], warning: ['note'], danger: ['warning'], loss: ['warning'] },
          },
        },
        code: {
          unread: 'no Jira reader here yet: packages/text/jira.test.mjs pins its code ({code:lang} with a language Jira names, else {noformat})',
        },
        diagrams: {
          excused: [
            ['source', 'Jira writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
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
            ['*', 'inside', 'a Jira an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again'],
            ['*', 'numbering', 'a Jira an item is one line: a block under it is written after that line, which ends the list, and the # items after it are numbered from 1 again'],
          ],
        },
        lists: {
          unread: 'no Jira reader here yet: packages/text/jira.test.mjs pins its lists (* and # by level, (/) and (x) boxes; a start other than 1 is not kept)',
        },
        meta: {
          noPlace: 'an issue or comment body; Jira holds who wrote it and when',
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
