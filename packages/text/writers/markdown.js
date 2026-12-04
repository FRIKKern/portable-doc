// SPDX-License-Identifier: Apache-2.0
// render --format markdown: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { fromMarkdown } from '../heading-attrs.js';
import { toMarkdown } from '../index.js';

export const writer = {
  order: 20,
  format: {
    name: 'markdown', writer: '@portable-doc/text toMarkdown', about: 'Markdown', key: 'markdown', mcp: true, options: ['mode', 'links', 'heading_offset', 'omit_types', 'callouts'],
    flags: ['--links', '--images', '--front-matter', '--callouts', '--flavor', '--round-trip', '--wikilinks'], write: (doc) => toMarkdown(doc),
    label: 'Markdown', file: ['md', 'text/markdown;charset=utf-8'],
  },
  registry: [
    {
      order: 10, name: 'readable Markdown', package: '@portable-doc/text', export: 'toMarkdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks) }),
      keeps: {
        anchors: {
          withAnchors: (blocks) => toMarkdown(blocks, { headingIds: true }),
        },
        'block-ids': {
          excused: [
            ['block', 'Markdown has no anchor of its own for a block; toMarkdown writes no <a id> before one, so a #link to it lands nowhere on a Markdown host'],
          ],
        },
        callouts: {
          shows: 'label',
        },
        expandables: {
          marks: { mark: /^\*\*(.+)\*\*$/m },
        },
        headings: {
          read: true,
        },
        'item-blocks': {
          excused: [
            ['stats', 'inside', 'the writer keeps it, a nested list in the item with the paragraph after it indented under the item; fromMarkdown reads a paragraph after a nested list in an item as the next item'],
            ['stats', 'numbering', 'the writer keeps it, a nested list in the item with the paragraph after it indented under the item; fromMarkdown reads a paragraph after a nested list in an item as the next item'],
          ],
        },
        meta: {
          noPlace: 'a body to place in a page of your own, which holds the meta; --front-matter writes it',
        },
        parse: {
          parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
        },
        steps: {
          form: /^ *\d+\. /m,
        },
        title: {
          excused: { title: 'a body to place in a page of your own, which holds the title; --front-matter writes it as the title key' },
          lang: null,
        },
      },
    },
    {
      order: 240,
      name: 'round-trip Markdown',
      package: '@portable-doc/text',
      export: 'toMarkdown',
      writes: 'markdown',
      // A portabledoc fence holds its blocks as JSON: what it writes is what reads back.
      write: (blocks) => {
        const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
        return { output: markdown, lost: lost.map((l) => l.path), readBack: fromMarkdown(markdown) };
      },
      keeps: {
        'block-ids': {
          excused: [
            ['block', "round-trip Markdown carries a block's id as data its own reader takes back (^id, a portabledoc fence), not as an anchor a Markdown host gives a link"],
          ],
        },
        callouts: {
          shows: 'read back',
        },
        expandables: {
          marks: { mark: /^\*\*(.+)\*\*$/m },
        },
        headings: {
          read: true,
        },
        parse: {
          parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
        },
        steps: {
          form: /^ *\d+\. /m,
        },
        title: {
          lang: 'nb',
        },
      },
    },
  ],
};
