// SPDX-License-Identifier: Apache-2.0
// render --format dita: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDita } from '../dita.js';

export const writer = {
  order: 160,
  format: {
    // A topic for DITA-OT; not a playground tab yet.
    name: 'dita', writer: '@portable-doc/text toDita', about: 'a DITA topic for DITA-OT and other DITA publishing tools', key: 'dita', ending: 'dita', mcp: true, options: [], flags: [],
    write: (doc) => toDita(doc),
  },
  registry: [
    // A DITA topic: XML whose text the tests read through docbookText, as DocBook's. Given blocks, not a
    // doc, it writes no <shortdesc>, the summary that repeats a doc's first words.
    {
      order: 140, name: 'DITA', package: '@portable-doc/text', export: 'toDita', writes: 'dita', write: (blocks) => ({ output: toDita(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'DITA writes an id only on a heading with its own id; a heading anchored at its words gets none'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'DITA writes an id, on its section on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor'],
          ],
        },
        callouts: {
          // DITA's <note type>: caution, an alias of danger, keeps its own type.
          shows: {
            read: (xml) => /<note type="(\w+)"/.exec(xml)?.[1],
            kinds: { info: ['note', 'important'], neutral: ['note'], peace: ['note'], success: ['tip'], warning: ['warning'], danger: ['danger', 'caution'], loss: ['danger'] },
          },
        },
        diagrams: {
          excused: [
            ['source', 'DITA writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /<div outputclass="expandable"><p><b>([\s\S]*?)<\/b><\/p>/ },
        },
        lists: {
          excused: [
            ['start', "DITA's <ol> has no start attribute: a list numbered from 4 is numbered from 1"],
          ],
        },
        meta: {
          excused: { author: '<prolog><author>: the writer writes none yet', date: '<prolog><critdates><created>: the writer writes none yet', description: "<shortdesc> holds the doc's first words, not meta.description" },
          firstWords: '<shortdesc>, the summary a DITA map shows under a link',
        },
        parse: {
          parse: { as: 'xml' },
        },
        spans: {
          excused: [
            ['merged', 'writes a table with spans in the plain-text form (tableParts gives null), as a paragraph: no merged cells yet'],
          ],
        },
        steps: {
          // A generic DITA topic has no <steps> (a task topic's): its steps are an <ol outputclass="steps">.
          form: /<ol outputclass="steps">/,
        },
        title: {
          lang: 'nb',
        },
      },
    },
  ],
};
