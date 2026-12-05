// SPDX-License-Identifier: Apache-2.0
// render --format texinfo: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTexinfo } from '../texinfo.js';

// Reached through this file, @portable-doc/text/writers/texinfo, not the package root.
export { toTexinfo };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'texinfo', writer: '@portable-doc/text toTexinfo', about: 'a Texinfo manual, the source GNU manuals build to Info, HTML and PDF from', key: 'texinfo', ending: 'texi', mcp: true, options: [], flags: [],
    write: (doc) => toTexinfo(doc),
  },
  registry: [
    // Texinfo: the manual without its header, Top node and @bye, which hold no words of the blocks, as Zim's row writes its body.
    { order: 209, name: 'Texinfo', package: '@portable-doc/text', export: 'toTexinfo', writes: 'texinfo', write: (blocks) => ({ output: toTexinfo(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a Texinfo reader yet, it is unread and packages/text/texinfo-writer.test.mjs pins the form.
const PINNED = (what) => `no Texinfo reader here yet: packages/text/texinfo-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Texinfo: {
    anchors: { noAnchors: 'this writer writes no @anchor yet: a heading is a @node by its words, and a #link is its words alone' },
    'block-ids': { noAnchors: 'this writer writes no @anchor yet: a block id is left out, so nothing can link to a block' },
    // @quotation Warning — the title: the tone's label is the quotation's type.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (@example, the language as a @c comment line first)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in @strong over its @example') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in @example or as its plain text') },
    embeds: { unread: PINNED('links (@uref{address, words} for a safe address, the words only for another)') },
    equations: { unread: PINNED("math: Texinfo's @math takes no @ { } as TeX writes them, so a displayed equation's TeX is in @example, an inline one's in @code") },
    escape: { unread: PINNED('escapes (@@ @{ @} for @ { }, @comma{} in a command of several arguments)') },
    expandables: { unread: PINNED('expandables (the summary in @strong on its own line, the blocks after it)') },
    footnotes: { unread: PINNED('footnotes (a @footnote at the first marker of each note, a note no marker places as [n] and its words)') },
    images: { unread: PINNED('images (@image{name,,,alt,.ext}, in a @float with its @caption)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows its @item line') },
    'link-words': { unread: PINNED("links: a link's words are the second argument of @uref, with no title") },
    lists: { unread: PINNED('lists (@itemize @bullet and @enumerate nested, ☐ and ☒ boxes, @table @asis for bold terms)') },
    marks: { unread: PINNED('marks (@strong @emph @code @sup @sub @var; underline and strike as their words)') },
    meta: { unread: PINNED('header (@settitle and @title from the title, @author from meta.author); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text once @ { } are escaped: a stray character shows as itself, it never breaks the manual; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (@quotation, the source as its @author)') },
    spans: { unread: 'a Texinfo @multitable has no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text in paragraphs') },
    // Steps are plain text's numbered lines, so the numbers show as written.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title in @strong, each code block an @example)') },
    title: { unread: PINNED('title (@settitle, @title and the Top node); the registry writes the body alone') },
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
