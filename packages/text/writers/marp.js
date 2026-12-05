// SPDX-License-Identifier: Apache-2.0
// render --format marp: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMarp } from '../marp.js';

// Reached through this file, @portable-doc/text/writers/marp, not the package root.
export { toMarp };

export const writer = {
  order: 227,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'marp', writer: '@portable-doc/text toMarp', about: 'a Marp slide deck in Markdown, a slide per section, with speaker notes', key: 'markdown', ending: 'md', mcp: true, options: [], flags: [],
    write: (doc) => toMarp(doc),
    readme: [
      '- `--format marp -o talk.md` writes the doc as a Marp slide deck in Markdown,',
      '  for Marp in VS Code or on the command line: front matter with `marp: true`,',
      "  the doc's title and `paginate: true`; a title slide of the title, author",
      '  and date; then a `---` break before each heading that starts a slide, as',
      '  for `--format slides`. Each slide is the Markdown writer\'s, so no text of',
      '  the doc becomes a directive. An expandable titled Notes is the speaker',
      '  notes, a slide past 12 list items or 120 words goes on under its heading',
      '  marked (continued), and an image with a width gets `w:N` in its alt text.',
    ].join('\n'),
  },
  registry: [
    // A Marp deck: the Markdown writer's blocks, cut into slides by --- breaks; Notes in an HTML comment.
    { order: 207, name: 'Marp', package: '@portable-doc/text', export: 'toMarp', writes: 'marp', write: (blocks) => ({ output: toMarp(blocks) }) },
  ],
};

// Where no writers-keep test has a Marp reader yet, it is unread and packages/text/marp.test.mjs pins the form.
const PINNED = (what) => `no Marp reader here yet: packages/text/marp.test.mjs pins its ${what}, the Markdown writer's on each slide`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Marp: {
    anchors: { noAnchors: 'a Marp deck writes no heading ids: Marp reaches a slide by its number, #2' },
    'block-ids': { noAnchors: 'a Marp deck writes no block ids: Marp reaches a slide by its number, #2' },
    // The Markdown writer's callout, led by its label.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a fence, as the Markdown writer writes it; an empty one is left off the slide)') },
    'code-tabs': { unread: PINNED('code tabs') },
    diagrams: { unread: PINNED('diagrams (their source in a mermaid fence)') },
    embeds: { unread: PINNED('embeds (a link to the address)') },
    equations: { unread: PINNED('math') },
    escape: { unread: PINNED('escapes (a <!-- or a _class: in the text written with a backslash)') },
    expandables: { marks: { mark: /^\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes') },
    images: { unread: PINNED('images (![alt](src), with w:N after the alt when the doc gives a width)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is indented under it') },
    'link-words': { unread: PINNED('links') },
    lists: { unread: PINNED('lists (a list past 12 items going on on a slide of its own)') },
    marks: { unread: PINNED('marks') },
    meta: { unread: PINNED('meta (the author and date under the title on the title slide)') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the deck; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes') },
    spans: { unread: 'a Marp table is a Markdown pipe table: a table with spans is written as the Markdown writer writes it, with no merged cells' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: { form: /^ *\d+\. /m },
    terminal: { unread: PINNED('terminal blocks') },
    title: { unread: PINNED("title (front matter's title and the title slide's # heading, unless the doc's first heading says it)") },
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
