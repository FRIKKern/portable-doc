// SPDX-License-Identifier: Apache-2.0
// render --format norg: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toNorg } from '../norg.js';

// Reached through this file, @portable-doc/text/writers/norg, not the package root.
export { toNorg };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'norg', writer: '@portable-doc/text toNorg', about: 'a Neorg .norg note for Neovim, its meta block and all', key: 'norg', ending: 'norg', mcp: true, options: [], flags: [],
    write: (doc) => toNorg(doc),
    readme: [
      '- `--format norg -o notes.norg` writes the doc as a Neorg note for Neovim: an',
      '  `@document.meta` block of its title, description, authors, tags and date, `*`',
      '  headings, `*` `/` `_` `-` `^` `,` marks and `` `code` ``, `{https://…}[words]`,',
      '  `{:other:}[words]` and `{# heading}[words]` links, `.image` lines, `-` and `~`',
      '  lists nested by repeat with `( )` and `(x)` tasks, `>` quotes and callouts,',
      '  `$` terms, `@code` `@math` and `@table` blocks, `^` footnotes and `___` rules.',
      '  Doc text Norg would read as markup is escaped.',
    ].join('\n'),
  },
  registry: [
    // Norg: a backslash before each markup character of doc text parts no word. The note without its
    // meta block, as the registry hands a writer blocks alone.
    { order: 209, name: 'Norg', package: '@portable-doc/text', export: 'toNorg', writes: 'norg', write: (blocks) => ({ output: toNorg(blocks) }) },
  ],
};

// Where no writers-keep test has a Norg reader yet, it is unread and packages/text/norg-writer.test.mjs pins the form.
const PINNED = (what) => `no Norg reader here yet: packages/text/norg-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Norg: {
    anchors: { noAnchors: 'this writer writes no anchor for a heading yet: a {# words} link names a heading by its words, not its id' },
    'block-ids': { noAnchors: 'this writer writes no anchor for a block yet: a block id is left out, so nothing can link to a block' },
    // A > quote whose first line is the tone's label in bold.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (@code blocks with the language, a bold line over them for a file name)') },
    'code-tabs': { unread: PINNED('code tabs (each an @code block under its label in bold)') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text') },
    embeds: { unread: PINNED('links ({address}[words] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math (an equation's TeX in an @math block, one in other text in $| |$)") },
    escape: { unread: PINNED('escapes (a backslash before { } [ ] < > | \\, a mark character that could open a mark and a line start that opens a block)') },
    // The summary a bold line.
    expandables: { marks: { mark: /^[ \t]*\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as {^ n}, each note a ^ n footnote)') },
    images: { unread: PINNED('images (an .image line, its alt and caption as paragraphs under it)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows it on its own') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [ ], with no title") },
    lists: { unread: PINNED('lists (- and ~ items nested by repeat, ( ) and (x) boxes, $ terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (* / _ - ^ , and `code`)') },
    meta: { unread: PINNED('meta block (title, description, authors, categories, created and version); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the note; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a — on the last)') },
    spans: { unread: 'a Norg @table has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    // Steps are plain text's numbered lines, so the numbers show as written.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block an @code block)') },
    title: { unread: PINNED("title (the meta block's title:); the registry writes the body alone") },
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
