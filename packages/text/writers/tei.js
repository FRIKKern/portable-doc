// SPDX-License-Identifier: Apache-2.0
// render --format tei: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTei } from '../tei.js';

// Reached through this file, @portable-doc/text/writers/tei, not the package root.
export { toTei };

export const writer = {
  order: 232,
  format: {
    // Not a playground tab yet.
    name: 'tei', writer: '@portable-doc/text toTei', about: 'a TEI P5 XML document for digital humanities editions, archives and corpora', key: 'tei', ending: 'xml', mcp: true, options: [], flags: [],
    write: (doc) => toTei(doc),
  },
  registry: [
    // TEI P5: XML, its words read from the whole output. What the <body> holds, without the teiHeader,
    // whose Born digital and empty title are no words of the doc's, as TiddlyWiki's row writes its body.
    { order: 212, name: 'TEI', package: '@portable-doc/text', export: 'toTei', writes: 'tei', write: (blocks) => ({ output: toTei(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a TEI reader yet, it is unread and packages/text/tei-writer.test.mjs pins the form.
const PINNED = (what) => `no TEI reader here yet: packages/text/tei-writer.test.mjs pins its ${what}`;
// Blocks with no TEI form of their own keep their words as <p> paragraphs of their plain text.
const AS_TEXT = (what) => `no TEI reader here yet, and TEI has no form for ${what} here: each is written as <p> paragraphs of its plain text`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  TEI: {
    anchors: { noAnchors: "no TEI anchor reader here yet: tei-writer.test.mjs pins a heading's own id as its <div xml:id> and a #link as <ref target>" },
    'block-ids': { noAnchors: 'TEI writes an xml:id only on a heading with its own id and on a ref- reference; another block with an id gets no anchor' },
    callouts: {
      shows: {
        read: (xml) => /<note type="([a-z]+)">/.exec(xml)?.[1],
        kinds: { info: ['info'], success: ['success'], warning: ['warning'], danger: ['danger'], neutral: ['neutral'], loss: ['loss'], peace: ['peace'] },
      },
    },
    code: { unread: PINNED('code (<ab type="code" subtype="lang"> with the source escaped)') },
    'code-tabs': { unread: AS_TEXT('code tabs') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in <ab type="code"> or as its plain text') },
    embeds: { unread: AS_TEXT('an embed') },
    equations: { unread: PINNED('math (<formula notation="TeX"> of the TeX as written, rend="display" for a displayed one)') },
    escape: { unread: PINNED('escapes (& < > and " as entities, a character XML cannot hold as U+FFFD)') },
    expandables: { unread: AS_TEXT('an expandable') },
    footnotes: { unread: PINNED('footnotes (<note place="foot"> at the first marker, a <ref> to it at the next)') },
    images: { unread: PINNED('images (<figure> of <head> caption, <graphic url> and <figDesc> alt)') },
    'item-blocks': { unread: PINNED('lists, where an item holds its words, then its blocks') },
    'link-words': { unread: PINNED("links: a link's words are <ref target> content, with no title") },
    lists: { unread: PINNED('lists (<list rend="bulleted|numbered">, checklist items rend="checked|unchecked", <list type="gloss"> for bold terms)') },
    marks: { unread: PINNED('marks (<hi rend="bold|italic|underline|strikethrough|sup|sub"> and <code>)') },
    meta: { unread: PINNED('teiHeader (title, author, date, langUsage and keywords); the registry writes the body alone') },
    parse: { parse: { as: 'xml fragment' } },
    quotes: { unread: PINNED('quotes (<quote>, in a <cit> with a <bibl> when it has a source)') },
    spans: { unread: 'a TEI table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: AS_TEXT('stats') },
    steps: { unread: AS_TEXT('steps, so the numbers show but no list') },
    terminal: { unread: AS_TEXT('a terminal block') },
    title: { unread: PINNED('title (<title> in the titleStmt, xml:lang from meta.lang); the registry writes blocks alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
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
