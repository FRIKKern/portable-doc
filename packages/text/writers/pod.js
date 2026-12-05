// SPDX-License-Identifier: Apache-2.0
// render --format pod: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toPod } from '../pod.js';

// Reached through this file, @portable-doc/text/writers/pod, not the package root.
export { toPod };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'pod', writer: '@portable-doc/text toPod', about: "Perl's POD, =pod to =cut, for a module's documentation on CPAN", key: 'pod', ending: 'pod', mcp: true, options: [], flags: [],
    write: (doc) => toPod(doc),
  },
  registry: [
    // POD: its codes (B<> E<lt> L<>) part markup from words. The blocks without =pod, =cut and the
    // NAME heading, which are no words of the doc's, as Zim's row writes its body.
    { order: 209, name: 'POD', package: '@portable-doc/text', export: 'toPod', writes: 'pod', write: (blocks) => ({ output: toPod(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a POD reader yet, it is unread and packages/text/pod-writer.test.mjs pins the form.
const PINNED = (what) => `no POD reader in the writers-keep tests yet: packages/text/pod-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  POD: {
    anchors: { noAnchors: 'POD has no anchor for a heading: an L<> names a section by its words' },
    'block-ids': { noAnchors: 'POD has no anchor for a block: an L<> names a section by its words' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (verbatim paragraphs four spaces in, the language over them as =for highlighter language=…)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in B<> over its verbatim paragraph') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a verbatim paragraph or as its plain text') },
    embeds: { unread: PINNED('links (L<words|https://…> for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which POD has none of: a displayed equation's TeX as verbatim code, an inline one's in C<>") },
    escape: { unread: PINNED('escapes (E<lt> and E<gt> for < and >, Z<> before a line opening with =)') },
    expandables: { unread: PINNED('expandables (the summary in B<> over its blocks, its < and > as E<lt> and E<gt>)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as an =item 1. list at the end)') },
    images: { unread: PINNED('images (the alt, then an L<> to the address)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item follows its words before the next =item') },
    'link-words': { unread: PINNED("links: a link's words are shown inside L<words|address>, with no title") },
    lists: { unread: PINNED('lists (=over 4 to =back, =item * and =item 1., =item term for bold terms, ☐ and ☒ boxes)') },
    marks: { unread: PINNED('marks (B<> I<> C<> and F<>; underline, strike, superscript and subscript are their words)') },
    meta: { unread: PINNED('header (=pod, =encoding UTF-8 and =head1 NAME with the title); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray code letter shows as written, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (=over 4 to =back, the source after a dash)') },
    spans: { unread: 'a POD table is verbatim aligned text with no merged cells: a table with spans is written in the plain-text form, as paragraphs' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own =item list: the numbers show, but a POD formatter gets no list"],
      ],
      form: /^=item \d+\.$/m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in B<>, each code block as verbatim text)') },
    title: { unread: PINNED('title (=head1 NAME and the title under it); the registry writes the blocks alone, and POD has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as =for highlighter's language; the schema types it as a plain string, so the test cannot tell its kind"],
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
