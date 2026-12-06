// SPDX-License-Identifier: Apache-2.0
// render --format djot: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDjot } from '../djot.js';

// Reached through this file, @portable-doc/text/writers/djot, not the package root.
export { toDjot };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'djot', writer: '@portable-doc/text toDjot', about: 'Djot, the light markup Pandoc and djot.js read', key: 'djot', ending: 'dj', mcp: true, options: [], flags: [],
    write: (doc) => toDjot(doc),
    readme: [
      '- `--format djot -o page.dj` writes the doc as Djot, the light markup Pandoc',
      '  and djot.js read: `#` headings (an `{#id}` line over one whose id is not',
      '  the one Djot gives its words), `_` `*` `{=` `^` `~` `{-` marks, links and',
      '  images, nested lists and task items, pipe tables with a `^` caption line,',
      '  code fences with the language, `>` quotes, callouts as `:::` divs of their',
      '  tone, `[^n]` footnotes with the notes at the end, `***` dividers and',
      '  `` $`…` `` math. Doc text Djot would read as markup is escaped.',
    ].join('\n'),
  },
  registry: [
    // Djot: a backslash before each markup character of doc text parts no word.
    { order: 209, name: 'Djot', package: '@portable-doc/text', export: 'toDjot', writes: 'djot', write: (blocks) => ({ output: toDjot(blocks) }) },
  ],
};

// Where no writers-keep test has a Djot reader yet, it is unread and packages/text/djot-writer.test.mjs pins the form.
const PINNED = (what) => `no Djot reader here yet: packages/text/djot-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Djot: {
    anchors: { noAnchors: 'no Djot anchor reader here yet: a heading with its own id gets an {#id} line, which djot-writer.test.mjs pins, and others take the id Djot gives their words' },
    'block-ids': { noAnchors: 'this writer writes an {#id} line over a heading only: a block id is left out, so nothing can link to another block' },
    // A div of the callout's tone (::: warning), the tone's label in *strong* first, then its title after a dash.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` fences with the language, a {title="…"} line for a file name)') },
    'code-tabs': { unread: PINNED('code tabs (each a ``` fence under a {title="…"} line of its label)') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text') },
    embeds: { unread: PINNED('links ([words](address) for a safe address, the words only for another)') },
    equations: { unread: PINNED("math (a displayed equation's TeX as $$`TeX`, an inline one's as $`TeX`)") },
    escape: { unread: PINNED('escapes (a backslash before _ * ` [ ] { } ^ ~ < > | and a line start that opens a block)') },
    // The summary a strong line, indented to its item's words in a list.
    expandables: { marks: { mark: /^[ \t]*\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as [^n], each note a [^n]: line at the end, a note no marker names a numbered line)') },
    images: { unread: PINNED('images (![alt](src), a caption an _emphasised_ line under it)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows a blank line, indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [ ], with no title") },
    lists: { unread: PINNED('lists (- and 1. items, - [ ] and - [x] tasks, nested items after a blank line, indented to their words)') },
    marks: { unread: PINNED('marks (* _ {- -} {+ +} {= =} ^ ~ and `code`)') },
    meta: { noPlace: 'a Djot page has no header for an author, date or summary: Pandoc takes those from its own settings' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a — on its own last line)') },
    spans: { unread: 'a Djot pipe table has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    // Steps are plain text's numbered lines, the dot escaped, so the numbers show as written.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in *strong*, each code block a ``` fence)') },
    title: { unread: PINNED('title (a # heading, unless the first heading says it)') },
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
