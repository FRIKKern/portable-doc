// SPDX-License-Identifier: Apache-2.0
// render --format mjml: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMjml } from '../mjml.js';

export const writer = {
  order: 210,
  format: {
    // Not a playground tab yet. Nothing is fetched: an image keeps its address for the mail app to load.
    name: 'mjml', writer: '@portable-doc/text toMjml', about: 'MJML for newsletters, which mjml and email platforms compile to responsive email', key: 'mjml', ending: 'mjml', mcp: true, options: [], flags: [],
    write: (doc) => toMjml(doc),
  },
  registry: [
    // MJML for newsletters: HTML inside <mj-text>, its words read as an HTML writer's are, an address in an attribute.
    {
      order: 190, name: 'MJML', package: '@portable-doc/text', export: 'toMjml', writes: 'mjml', write: (blocks) => ({ output: toMjml(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'the email writes no id on a heading: mail clients drop in-page anchors'],
            ['id', 'the email writes no id on a heading: mail clients drop in-page anchors'],
            ['link', 'the email writes a #link as its words and address in text: mail clients do not follow in-page links'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'the email writes no id on a block: mail clients drop in-page anchors'],
            ['link', 'the email writes a #link as its words and address in text: mail clients do not follow in-page links'],
          ],
        },
        callouts: {
          // MJML: an <mj-text> with a left border in the tone's colour, led by its label in <strong>.
          shows: 'label',
        },
        code: {
          unread: 'no MJML reader here yet: packages/text/mjml.test.mjs pins its code (an <mj-text> in a monospace font round a <pre> of the source, escaped; no language)',
        },
        diagrams: {
          excused: [
            ['source', 'MJML writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words in a paragraph, with no <a href>; its link is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /<p\b[^>]*><strong>([\s\S]*?)<\/strong><\/p>/ },
        },
        lists: {
          unread: 'no MJML reader here yet: packages/text/mjml.test.mjs pins its lists (<ul> and <ol> of <li> in an <mj-text>, nested lists inside an item, ☐ and ☒ boxes; a start other than 1 is not kept)',
        },
        meta: {
          noPlace: { author: 'an email names its sender in the mail tool, not in MJML', date: 'an email is dated by the mail tool that sends it' },
          excused: { description: "<mj-preview> holds the doc's first words, not meta.description" },
          firstWords: "<mj-preview>, the line an inbox shows under an email's subject",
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
          excused: [
            ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
          ],
          form: /<ol\b/,
        },
        title: {
          lang: 'nb',
        },
      },
    },
  ],
};
