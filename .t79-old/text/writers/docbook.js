// SPDX-License-Identifier: Apache-2.0
// render --format docbook: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDocBook } from '../docbook.js';

export const writer = {
  order: 120,
  format: {
    // Not a playground tab yet, so its row is here rather than in text-formats.js.
    name: 'docbook', writer: '@portable-doc/text toDocBook', about: 'a DocBook 5 article for DocBook XSL, Oxygen and publishing pipelines', key: 'docbook', ending: 'xml', mcp: true, options: [], flags: [],
    write: (doc) => toDocBook(doc),
  },
  registry: [
    // A DocBook 5 article: XML, its words read from the whole output as Confluence's are; the escape and
    // callout tests read its text through docbookText (scripts/lib/writers.mjs).
    { order: 100, name: 'DocBook', package: '@portable-doc/text', export: 'toDocBook', writes: 'docbook', write: (blocks) => ({ output: toDocBook(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  DocBook: {
    anchors: {
      excused: [
        ['heading', 'DocBook writes an xml:id only on a heading with its own id; a heading anchored at its words gets none'],
      ],
    },
    'block-ids': {
      excused: [
        ['block', 'DocBook writes an xml:id, on its section on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor'],
      ],
    },
    callouts: {
      shows: {
        read: (xml) => /<(note|tip|important|warning|caution)>/.exec(xml)?.[1].toUpperCase(),
        kinds: { info: ['NOTE', 'IMPORTANT'], success: ['TIP'], warning: ['WARNING'], danger: ['CAUTION'], neutral: ['NOTE'], loss: ['CAUTION'], peace: ['NOTE'] },
      },
    },
    diagrams: {
      excused: [
        ['source', 'DocBook writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    expandables: {
      marks: { mark: /<sidebar><title>([^<]*)<\/title>/ },
    },
    'link-words': {
      excused: [
        ['title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
      ],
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
      form: /<procedure>/,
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
};
