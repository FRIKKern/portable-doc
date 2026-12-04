// SPDX-License-Identifier: Apache-2.0
// render --format gemtext: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toGemtext } from '../gemtext.js';

// Reached through this file, @portable-doc/text/writers/gemtext, not the package root.
export { toGemtext };

export const writer = {
  order: 225,
  format: {
    // Not a playground tab yet.
    name: 'gemtext', writer: '@portable-doc/text toGemtext', about: 'Gemini gemtext for Gemini capsules', key: 'gemtext', ending: 'gmi', mcp: true, options: [], flags: [],
    write: (doc) => toGemtext(doc),
    readme: [
      '- `--format gemtext` prints the doc as Gemini gemtext (`.gmi`) for Gemini',
      '  capsules: `#`, `##` and `###` headings (deeper levels as `###`), a paragraph',
      '  one line, each link a `=> address words` line after its paragraph, an image',
      '  `=> src alt`, list items as `*` lines (nested ones flattened, numbered ones',
      '  keeping their number), `>` quotes, code, diagrams and tables in',
      '  preformatted blocks, a callout a `>` line of its label then its body, and',
      '  the footnotes as a list at the end. A line of text that would read as',
      '  gemtext line syntax gets a zero-width space first; only safe addresses are',
      '  written. `-o` and `--section` work as for html.',
    ].join('\n'),
  },
  registry: [
    // Gemini gemtext: line based, no inline markup; a link is a => line after its block, and a zero-width
    // space before a line of text that would read as line syntax parts no word.
    { order: 205, name: 'gemtext', package: '@portable-doc/text', export: 'toGemtext', writes: 'gemtext', write: (blocks) => ({ output: toGemtext(blocks) }) },
  ],
};

// Where no writers-keep test has a gemtext reader yet, it is unread and packages/text/gemtext.test.mjs pins the form.
const PINNED = (what) => `no gemtext reader here yet: packages/text/gemtext.test.mjs pins its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  gemtext: {
    anchors: { noAnchors: 'gemtext has no anchors: a Gemini client shows a page as lines, with no fragment to scroll to' },
    'block-ids': { noAnchors: 'gemtext has no anchors: no block can carry an id' },
    // Gemtext has no callout: a > line of its label, then its words and body.
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (a ``` preformatted block, the language as alt text, each line led by a space when it holds ```)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label over its ``` preformatted block') },
    diagrams: { unread: PINNED('code, where a diagram is its source in a ``` mermaid preformatted block') },
    embeds: { unread: PINNED('links (a => address words line after the block for a safe address, the words only for another)') },
    equations: { unread: PINNED("math, which gemtext has none of: a displayed equation's TeX in a ``` tex block, an inline one's as text") },
    escape: { unread: PINNED('escapes (a zero-width space before a line of text that would read as =>, #, *, > or ```)') },
    // No bold in the format: the summary is a line of its own, the body after it, as plain text's.
    expandables: { marks: { mark: /^[ \t]*(\S.*)$/m } },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as * [n] lines at the end)') },
    images: { unread: PINNED('images (a => src alt line for a safe address, the alt alone for another)') },
    'item-blocks': { unread: PINNED('lists, where an item is one * line and a block under it is lines of its own after it') },
    'link-words': { unread: PINNED("links: a link's words stay in its line and again after its address on the => line, with no title") },
    lists: { unread: PINNED('lists (one level of * lines, nested items flattened, a number and a ☐ or ☒ box kept in the words)') },
    marks: { unread: PINNED('marks: gemtext has no inline markup, so a run is written as its words') },
    meta: { noPlace: "a Gemini page has no header: a capsule's server names its type and language, nothing more" },
    parse: { parse: { as: null, why: 'its grammar takes any text: every line is a heading, link, item, quote, toggle or text; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source on the last one after a dash)') },
    spans: { unread: 'a gemtext table is aligned text in a preformatted block: a table with spans is written in the plain-text form, as lines' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    // Gemtext has no numbered list: steps are plain text's numbered lines.
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks (the title a line, each code block a ``` preformatted block)') },
    title: { unread: PINNED("title (a # line, unless the first heading says it); a Gemini server names a page's language in its response header") },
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
