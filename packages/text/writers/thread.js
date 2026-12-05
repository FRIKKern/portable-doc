// SPDX-License-Identifier: Apache-2.0
// render --format thread: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toThread } from '../thread.js';

// Reached through this file, @portable-doc/text/writers/thread, not the package root.
export { toThread };

export const writer = {
  order: 285,
  format: {
    // Not a playground tab yet. Nothing is posted: the writer only writes the posts' text.
    name: 'thread', writer: '@portable-doc/text toThread', about: 'a numbered thread of plain-text posts for Mastodon or Bluesky, each under a character limit', key: 'thread', ending: 'txt', mcp: true, options: [], flags: ['--limit', '--numbering'],
    write: (doc, o = {}) => toThread(doc, { limit: o.limit, numbering: o.numbering }),
    readme: [
      '- `--format thread` writes the doc as a thread of plain-text posts for',
      '  Mastodon or Bluesky, a line holding only `---` between posts: the title',
      '  first, with `meta.description` when it fits, then each block in order. A',
      '  heading is a short line over its words, a list `•` lines, a quote `>`',
      '  lines, an image `[image: alt]`, a table one `label: value` line a row, and',
      '  code posts of its own, cut at line ends. A post is cut at its last sentence',
      '  end, else its last space, never inside a word, a link, an @handle or a',
      '  #tag. `--limit` is the most characters a post holds, 500 (Mastodon, where a',
      '  web address counts as 23) unless given, 300 for Bluesky, at least 100;',
      '  each post ends ` n/N` unless `--numbering none`.',
    ].join('\n'),
  },
  registry: [
    // Plain-text posts: a test reads them as plain text. Written as one long post with no numbers, as the keep tests
    // read what each block keeps; packages/text/thread-writer.test.mjs pins the cutting and the numbers.
    { order: 224, name: 'thread posts', package: '@portable-doc/text', export: 'toThread', writes: 'text', write: (blocks) => ({ output: toThread(blocks, { limit: 100000, numbering: 'none' }) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'thread posts': {
    anchors: {
      noAnchors: 'a post is plain text, with no place a link can land',
    },
    'block-ids': {
      noAnchors: 'a post is plain text, with no place a link can land',
    },
    callouts: {
      shows: 'label',
    },
    code: {
      unread: 'no thread reader here: packages/text/thread-writer.test.mjs pins its code (posts of its own, cut at line ends, a notice for a line longer than a post)',
    },
    expandables: {
      // No bold in the format: the summary is the first line, the body after it.
      marks: { mark: /^[ \t]*(\S.*)$/m },
    },
    'eyebrow-badge': {
      drops: [
        ['tone', "a badge's colour: its tone is written as a word in its brackets, so no meaning rides on colour alone"],
        ['anchor', "a badge's placement: under the byline or in the flow, a layout a post has no place for"],
      ],
    },
    headings: {
      excused: [
        ['level', 'a post writes a heading as a short line of its words, with no mark of its level'],
      ],
      read: true,
    },
    images: {
      unread: 'a post names an image by its alt text, [image: alt], as a thread attaches no files: packages/text/thread-writer.test.mjs pins it',
    },
    'item-blocks': {
      unread: "no thread reader here: its list items are plain text's, each marked • for - (packages/text/thread-writer.test.mjs)",
    },
    'link-words': {
      wordsThenAddress: ['a post has no link form: the words, then the address in parentheses, kept in one post', (o) => o],
    },
    lists: {
      unread: "no thread reader here: its lists are plain text's, each item marked • for - (packages/text/thread-writer.test.mjs)",
    },
    marks: {
      excused: [
        ['strong', 'a post is plain text, with no marks: a run is written as its words'],
        ['em', 'a post is plain text, with no marks: a run is written as its words'],
        ['code', 'a post is plain text, with no marks: a run is written as its words'],
        ['strike', 'a post is plain text, with no marks: a run is written as its words'],
      ],
    },
    meta: {
      unread: "a thread has no header: meta.description joins the title's post when it fits (packages/text/thread-writer.test.mjs), and no other meta is written",
    },
    parse: {
      parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
    },
    quotes: {
      unread: 'no thread reader here: a quote is its lines after "> ", its source on a line of its own (packages/text/thread-writer.test.mjs)',
    },
    steps: {
      form: null,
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
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
        ['src', "an address: a post names an image by its alt text, [image: alt], as a thread attaches no files"],
      ],
    },
  },
};
