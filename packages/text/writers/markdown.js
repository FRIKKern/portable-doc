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
    { order: 10, name: 'readable Markdown', package: '@portable-doc/text', export: 'toMarkdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks) }) },
    {
      order: 240,
      name: 'round-trip Markdown',
      package: '@portable-doc/text',
      export: 'toMarkdown',
      writes: 'markdown',
      // A portabledoc fence holds its blocks as JSON: what it writes is what reads back. The read back
      // is the Markdown reader's work, done once a test asks for it, so writers-time.test.mjs times the write alone.
      write: (blocks) => {
        const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
        let back;
        return {
          output: markdown,
          lost: lost.map((l) => l.path),
          get readBack() {
            back ??= fromMarkdown(markdown);
            return back;
          },
        };
      },
    },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'readable Markdown': {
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
    'eyebrow-badge': {
      drops: [
        ['tone', "a badge's colour: its tone is written as a word in its brackets, so no meaning rides on colour alone"],
        ['anchor', "a badge's placement: under the byline or in the flow, a layout Markdown has no place for"],
      ],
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
    'link-words': {
      excused: [
        ['title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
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
  'round-trip Markdown': {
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
};
