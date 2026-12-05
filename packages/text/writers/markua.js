// SPDX-License-Identifier: Apache-2.0
// render --format markua: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMarkua } from '../markua.js';

// Reached through this file, @portable-doc/text/writers/markua, not the package root.
export { toMarkua };

export const writer = {
  order: 228,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'markua', writer: '@portable-doc/text toMarkua', about: 'Markua, the manuscript markup of a Leanpub book', key: 'markua', ending: 'md', mcp: true, options: [], flags: [],
    write: (doc) => toMarkua(doc),
    readme: [
      '- `--format markua -o chapter.md` writes the doc as Markua, the manuscript',
      '  markup Leanpub publishes books from: `#` headings (a level 1 heading is a',
      '  part, `{class: part}`, when `meta.kind` is `book`), `**` `*` `~~` marks and',
      '  links, an image or table with its figure\'s caption in a `{caption: …}` line,',
      '  code fences with its language and a `{title: …}` line for its file',
      '  name, callouts as `A>` asides for notes and `W>` `T>` `E>` `I>` blurbs for',
      '  warnings, tips, errors and info (`B>` for another tone), `>` quotes, lists',
      '  and `[^n]` footnotes. Doc text Markua would read as markup is escaped.',
    ].join('\n'),
  },
  registry: [
    // Markua: a backslash before each markup character of doc text parts no word.
    { order: 208, name: 'Markua', package: '@portable-doc/text', export: 'toMarkua', writes: 'markua', write: (blocks) => ({ output: toMarkua(blocks) }) },
  ],
};

// Where no writers-keep test has a Markua reader yet, it is unread and packages/text/markua-writer.test.mjs pins the form.
const PINNED = (what) => `no Markua reader here yet: packages/text/markua-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Markua: {
    anchors: { noAnchors: 'this writer writes no {#id} line yet: Leanpub names each heading itself, so a #link to a heading is its words' },
    'block-ids': { noAnchors: 'this writer writes no {#id} line yet: a block id is left out, so nothing can link to a block' },
    // A note an A> aside, a warning, tip, error or info its blurb (W> T> E> I>), another tone a plain B> blurb:
    // the tone's label in bold leads it, as Markua has no blurb class for neutral, loss or peace.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (``` fences with the language, a {title} line for a file name)') },
    'code-tabs': { unread: PINNED('code tabs (each a ``` fence under a {title} line of its label)') },
    diagrams: { unread: PINNED('code, where a diagram is written as its plain text') },
    embeds: { unread: PINNED('links ([words](address) for a safe address, the words only for another)') },
    equations: { unread: PINNED("math (a displayed equation's TeX in a ```$ fence, an inline one's as `TeX`$)") },
    escape: { unread: PINNED('escapes (a backslash before { } < > [ ] * _ ` # ~ ^ | and a line start that opens a block)') },
    // The summary a bold line, indented to its item's words in a list.
    expandables: { marks: { mark: /^[ \t]*\*\*(.+)\*\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as [^n], each note a [^n]: line, a note no marker names a numbered line)') },
    images: { unread: PINNED('images ({alt, caption} over ![alt](src))') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is indented to its words') },
    'link-words': { unread: PINNED("links: a link's words are shown as written inside [ ], with no title") },
    lists: { unread: PINNED('lists (- and 1. items, ☐ and ☒ boxes, nested items indented to their words)') },
    marks: { unread: PINNED('marks (** * ~~ ^ ~ and `code`; underline as its words)') },
    meta: { noPlace: "a Leanpub book's settings hold its author, date and summary; a manuscript has no header" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the book; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a — on the last)') },
    spans: { unread: 'a Markua table has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    // Steps are plain text's numbered lines, the dot escaped, so the numbers show as written.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block a ``` fence)') },
    title: { unread: PINNED("title (a # heading, unless the first heading says it or the doc is a book, whose title Leanpub's settings hold)") },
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
