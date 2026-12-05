// SPDX-License-Identifier: Apache-2.0
// render --format pod: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toPod } from '../pod.js';

// Reached through this file, @portable-doc/text/writers/pod, not the package root.
export { toPod };

export const writer = {
  order: 237,
  format: {
    // Not a playground tab yet.
    name: 'pod', writer: '@portable-doc/text toPod', about: "Perl POD, a module's documentation as CPAN shows it", key: 'pod', ending: 'pod', mcp: true, options: [], flags: [],
    write: (doc) => toPod(doc),
  },
  registry: [
    // POD: its E<lt> and E<gt> escapes and Z<> part markup, never words.
    { order: 217, name: 'POD', package: '@portable-doc/text', export: 'toPod', writes: 'pod', write: (blocks) => ({ output: toPod(blocks) }) },
  ],
};

// Where no writers-keep test has a POD reader yet, it is unread and packages/text/pod-writer.test.mjs pins the form.
const PINNED = (what) => `no POD reader here yet: packages/text/pod-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  POD: {
    anchors: { noAnchors: 'POD has no anchor but a heading\'s own words: a heading gets no id, and a #link names the section by its words' },
    'block-ids': { noAnchors: 'POD has no anchor for a block: only a heading can be linked to, by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a verbatim paragraph, each line four spaces in; POD has no place for the language)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in B<> over its verbatim paragraph') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a verbatim paragraph, its caption in I<> under it') },
    embeds: { unread: PINNED('links (L<words|https://…> for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which POD has none of: a displayed equation's TeX in a verbatim paragraph, an inline one's in C<>") },
    escape: { unread: PINNED('escapes (E<lt> and E<gt> for each < and >, Z<> before a = that opens a line)') },
    expandables: { unread: PINNED('expandables (the summary in B<> over its body): a < or > in a summary is E<lt> or E<gt>, whose E joins the word before it') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as an =item 1. list at the end)') },
    images: { unread: PINNED('images (the alt, then L<> to the source, the address with spaces, | and brackets encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item\'s other blocks follow its words under its =item') },
    'link-words': { unread: PINNED("links: a link's words are shown inside L<words|address>, with no title") },
    lists: { unread: PINNED('lists (=over 4, =item * or =item 1., nested inside an item, ☐ and ☒ boxes, =item term for bold terms)') },
    marks: { unread: PINNED('marks (B<> I<> C<> F<>; underline as I<>, strike, sup and sub as plain text)') },
    meta: { noPlace: 'a POD page has no header for who wrote it or when; a module keeps those in its own AUTHOR section' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (the words in an =over 4 block, the source after a dash)') },
    spans: { unread: 'a POD table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^=item \d+\.$/m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in B<>, each code block a verbatim paragraph)') },
    title: { unread: "a POD page has no title of its own: a module's opens with its NAME section, which the doc's headings write, and it has no place for a language" },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, which a verbatim paragraph has no place for; the schema types it as a plain string, so the test cannot tell its kind"],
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
