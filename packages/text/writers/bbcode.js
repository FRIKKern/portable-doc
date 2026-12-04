// SPDX-License-Identifier: Apache-2.0
// render --format bbcode: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toBBCode } from '../bbcode.js';

export const writer = {
  order: 180,
  format: {
    // Not a playground tab yet. MCP writes the default flavour, phpBB's.
    name: 'bbcode', writer: '@portable-doc/text toBBCode', about: 'BBCode for phpBB, vBulletin, Steam and game forums', key: 'bbcode', ending: 'txt', mcp: true, options: [], flags: ['--bbcode-flavor'],
    write: (doc, o = {}) => toBBCode(doc, { flavor: o.bbcodeFlavor ?? 'phpbb' }),
  },
  registry: [
    // BBCode for forums, phpBB's flavour: a zero-width space after an escaped [ parts no word.
    {
      order: 160, name: 'BBCode', package: '@portable-doc/text', export: 'toBBCode', writes: 'bbcode', write: (blocks) => ({ output: toBBCode(blocks) }),
      keeps: {
        anchors: {
          noAnchors: 'forum BBCode has no anchors a post can link inside itself',
        },
        'block-ids': {
          noAnchors: 'forum BBCode has no anchors a post can link inside itself',
        },
        code: {
          unread: 'no BBCode reader here yet: packages/text/bbcode.test.mjs pins its code ([code] with the source as written, a zero-width space in each [/code; no language)',
        },
        diagrams: {
          excused: [
            ['source', 'BBCode writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        lists: {
          unread: 'no BBCode reader here yet: packages/text/bbcode.test.mjs pins its lists ([list] and [list=1] round [*] items, nested lists inside an item, ☐ and ☒ boxes; a start other than 1 is not kept)',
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
