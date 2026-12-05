// SPDX-License-Identifier: Apache-2.0
// render --format vimwiki: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toVimwiki } from '../vimwiki.js';

// Reached through this file, @portable-doc/text/writers/vimwiki, not the package root.
export { toVimwiki };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'vimwiki', writer: '@portable-doc/text toVimwiki', about: 'a VimWiki page, to browse and edit inside Vim', key: 'vimwiki', ending: 'vimwiki', mcp: true, options: [], flags: [],
    write: (doc) => toVimwiki(doc),
  },
  registry: [
    // VimWiki: code spans part markup, never words. The page without its %title, %date and tag
    // lines, as TiddlyWiki's row writes its body.
    { order: 209, name: 'VimWiki', package: '@portable-doc/text', export: 'toVimwiki', writes: 'vimwiki', write: (blocks) => ({ output: toVimwiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a VimWiki reader yet, it is unread and packages/text/vimwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no VimWiki reader here yet: packages/text/vimwiki-writer.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  VimWiki: {
    anchors: { noAnchors: 'VimWiki anchors a heading by its own words, not by the id anchors.js gives: a [[#heading]] link names the words' },
    'block-ids': { noAnchors: 'VimWiki has no anchor for a block that is not a heading: a link names a page or a heading' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{{lang fences; source holding a line of }}} as escaped words)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{{ fence') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in a {{{ fence or as its plain text') },
    embeds: { unread: PINNED('links ([[https://…|words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, written as TeX: a displayed equation's in a {{{ fence, an inline one's in ` `") },
    escape: { unread: PINNED('escapes (each run VimWiki would read as markup in `code`, a backtick in {{{ }}})') },
    expandables: { marks: { mark: /^\*(.+)\*$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ({{src|alt}}, the address with spaces, | and brackets encoded)') },
    'item-blocks': { unread: PINNED('lists, where an item is one line and a block under it follows the list') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[target|words]], with no title") },
    lists: { unread: PINNED('lists (- and 1. nested by four spaces, [ ] and [X] boxes, term:: definition for bold terms; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (* _ ~~ ^ ,, and `code`; VimWiki has no underline, so underlined words are plain)') },
    meta: { unread: PINNED('header (%title, %date from meta.date and a :tag: line from meta.tags); the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (each line four spaces in, the source on a last — line)') },
    spans: { unread: 'a VimWiki table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), each number in `code` so VimWiki reads no list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^\s*\d+\. /m,
    },
    terminal: { unread: PINNED('terminal blocks (the title in bold, each code block in a {{{ fence)') },
    title: { unread: PINNED('title (the %title line); the registry writes the body alone, and VimWiki has no place for a language') },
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
