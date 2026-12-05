// SPDX-License-Identifier: Apache-2.0
// render --format djot: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDjot } from '../djot.js';

// Reached through this file, @portable-doc/text/writers/djot, not the package root.
export { toDjot };

export const writer = {
  order: 228,
  format: {
    // Not a playground tab yet.
    name: 'djot', writer: '@portable-doc/text toDjot', about: 'Djot, the light markup Pandoc and djot.js read, captions and callout tones kept', key: 'djot', ending: 'dj', mcp: true, options: [], flags: [],
    write: (doc) => toDjot(doc),
  },
  registry: [
    // Djot: its backslash escapes part markup, never words.
    { order: 265, name: 'Djot', package: '@portable-doc/text', export: 'toDjot', writes: 'djot', write: (blocks) => ({ output: toDjot(blocks) }) },
  ],
};

// Where no writers-keep test has a Djot reader yet, it is unread and packages/text/djot-writer.test.mjs pins the form.
const PINNED = (what) => `no Djot reader here yet: packages/text/djot-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  Djot: {
    anchors: { noAnchors: 'no Djot anchor reader here yet: packages/text/djot-writer.test.mjs pins a heading\'s own id as {#id} on the line before it; a #link is written as written' },
    'block-ids': { noAnchors: 'no Djot anchor reader here yet: a paragraph, callout, table, code block, list item or image with an id gets no {#id}' },
    callouts: {
      // A ::: div whose class is the tone, as calloutTone names it.
      shows: {
        read: (dj) => /^:{3,} ([\w-]+)/m.exec(dj)?.[1],
        kinds: { info: ['info'], neutral: ['neutral'], peace: ['peace'], success: ['success'], warning: ['warning'], danger: ['danger'], loss: ['loss'] },
      },
    },
    code: { unread: PINNED('code (``` fences longer than any run inside, the language after them)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its ``` block') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a ``` block or as its plain text') },
    embeds: { unread: PINNED('links ([words](url) for a safe address, the words only for another)') },
    equations: { unread: PINNED("math ($`tex` inline, $$`tex` for a displayed equation)") },
    escape: { unread: PINNED('escapes (a backslash before each character Djot reads as markup, and before a line-start list or heading mark)') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] that names a note as [^n], the notes as [^n]: definitions at the end)') },
    images: { unread: PINNED('images (![alt](src), the address with spaces and parentheses encoded)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is indented under its marker') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [words](url), with no title") },
    lists: { unread: PINNED('lists (- and n. markers, nested by indent, [ ] and [x] boxes)') },
    marks: { unread: PINNED('marks (_em_ *strong* `code` {=mark=} ^sup^ ~sub~ {-strike-})') },
    meta: { noPlace: 'Djot has no header: Pandoc reads its metadata from another file' },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a dash on the last)') },
    spans: { unread: 'a Djot pipe table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^#+ /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in a ``` fence)') },
    title: { unread: PINNED('title (a bold lead line, unless the first heading says it); Djot has no place for a language') },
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
