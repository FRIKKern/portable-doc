// SPDX-License-Identifier: Apache-2.0
// render --format tei: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTei } from '../tei.js';

// Reached through this file, @portable-doc/text/writers/tei, not the package root.
export { toTei };

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read: an image keeps its address as the doc gives it.
    name: 'tei', writer: '@portable-doc/text toTei', about: 'a TEI P5 document for digital editions, archives and text corpora', key: 'tei', ending: 'xml', mcp: true, options: [], flags: [],
    write: (doc) => toTei(doc),
  },
  registry: [
    // TEI P5: XML, its words read from the whole output as DocBook's are. The <body> alone, as Zim's row
    // writes its body: the <teiHeader>'s fixed words (Born digital, Unpublished) are no words of the doc.
    { order: 209, name: 'TEI', package: '@portable-doc/text', export: 'toTei', writes: 'tei', write: (blocks) => ({ output: toTei(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a TEI reader yet, it is unread and packages/text/tei-writer.test.mjs pins the form.
const PINNED = (what) => `no TEI reader here yet: packages/text/tei-writer.test.mjs pins its ${what}`;
const UNPINNED = (what) => `no TEI reader here yet for its ${what}`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  TEI: {
    anchors: { noAnchors: "no TEI reader here yet for a <div>'s xml:id; packages/text/tei-writer.test.mjs pins a heading's id and a #link to it" },
    'block-ids': { noAnchors: 'TEI writes an xml:id on a top-level heading and a references entry only; any other block with an id gets no anchor' },
    // A callout is a <note type> of its tone, an alias written as the tone it stands for.
    callouts: {
      shows: {
        read: (xml) => /<note type="([a-z]+)">/.exec(xml)?.[1],
        kinds: { info: ['info'], success: ['success'], warning: ['warning'], danger: ['danger'], neutral: ['neutral'], loss: ['loss'], peace: ['peace'] },
      },
    },
    code: { unread: PINNED('code (<ab type="code" subtype> with the language)') },
    'code-tabs': { unread: UNPINNED('code tabs (each its label in bold over an <ab type="code">)') },
    diagrams: { unread: UNPINNED('diagrams, written as their plain text in paragraphs') },
    embeds: { unread: UNPINNED('embeds, written as their plain text in paragraphs') },
    equations: { unread: PINNED('math (<formula notation="TeX">, rend="display" for a displayed one)') },
    escape: { unread: PINNED('escapes (& < > and " as entities, so { } < > in doc text stay text)') },
    expandables: { unread: UNPINNED('expandables: TEI has no folded block, so the summary is a bold paragraph over its blocks') },
    footnotes: { unread: PINNED('footnotes (a <note place="foot"> at its marker)') },
    images: { unread: PINNED('images (<figure> with <head>, <graphic url> and <figDesc>)') },
    'item-blocks': { unread: UNPINNED('lists, where a block under an item is inside its <item>') },
    'link-words': { unread: PINNED("links: a link's words inside <ref target>, with no title") },
    lists: { unread: PINNED('lists (<list rend="bulleted|numbered">, and type="gloss" with a <label> for each term)') },
    marks: { unread: PINNED('marks (<hi rend> and <code>)') },
    meta: { unread: PINNED('header (title, author, date, language and keywords in the <teiHeader>); the registry writes the <body> alone') },
    parse: { parse: { as: 'xml' } },
    quotes: { unread: PINNED('quotes (<quote>, in a <cit> with a <bibl> for its source)') },
    spans: { unread: 'a TEI table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: UNPINNED('blocks it has no form for, written as their plain text in paragraphs') },
    steps: { unread: UNPINNED('steps, written as a numbered <list>, each title in bold') },
    terminal: { unread: UNPINNED('terminal blocks (the title in bold, each code block an <ab type="code">)') },
    title: { unread: PINNED("title (the <titleStmt>'s <title>) and its language (xml:lang and <langUsage>); the registry writes the <body> alone") },
    words: {
      listed: [
        ['tone', "a setting, written as its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a code block's subtype; the schema types it as a plain string, so the test cannot tell its kind"],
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
