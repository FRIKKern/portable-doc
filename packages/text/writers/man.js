// SPDX-License-Identifier: Apache-2.0
// render --format man: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMan } from '../man.js';

export const writer = {
  order: 70,
  format: {
    name: 'man', writer: '@portable-doc/text toMan', about: 'a roff man page', key: 'man', mcp: true, options: [], flags: ['--man-section', '--name'], write: (doc, o = {}) => toMan(doc, { name: o.name, section: o.manSection }),
    label: 'Man page', file: ['1', 'text/troff;charset=utf-8'],
  },
  registry: [
    // A roff man page: its escapes (\f[B], \[rs], \-, \&) part words, never join them.
    {
      order: 50, name: 'man page', package: '@portable-doc/text', export: 'toMan', writes: 'roff', write: (blocks) => ({ output: toMan(blocks) }),
      keeps: {
        anchors: {
          noAnchors: 'a man(7) page has no anchors: a reader pages through it',
        },
        'block-ids': {
          noAnchors: 'a man(7) page has no anchors: a reader pages through it',
        },
        diagrams: {
          excused: [
            ['source', 'man page writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        headings: {
          excused: [
            ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
            ['parent', 'a man page has two heading levels, .SH and .SS, and its first h1 names the page: an h3 and the h4 under it are both .SS'],
          ],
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
        },
      },
    },
  ],
};
