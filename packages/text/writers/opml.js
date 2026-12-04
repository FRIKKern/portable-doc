// SPDX-License-Identifier: Apache-2.0
// render --format opml: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toOpml } from '../opml.js';

export const writer = {
  order: 130,
  format: {
    // For outliners: headings, lists, notes, links and checked items as nested outlines.
    name: 'opml', writer: '@portable-doc/text toOpml', about: 'an OPML outline for Workflowy, Dynalist, OmniOutliner and other outliners', key: 'opml', ending: 'opml', mcp: true, options: [], flags: [],
    write: (doc) => toOpml(doc),
  },
  registry: [
    // An OPML outline: XML whose words are its outlines' text and _note attributes; the escape, footnote,
    // title and callout tests read them through opmlText (scripts/lib/writers.mjs).
    {
      order: 110, name: 'OPML', package: '@portable-doc/text', export: 'toOpml', writes: 'opml', write: (blocks) => ({ output: toOpml(blocks) }),
      keeps: {
        anchors: {
          noAnchors: 'an outline holds text and notes; it has no anchors or in-page links',
        },
        'block-ids': {
          noAnchors: 'an outline holds text and notes; it has no anchors or in-page links',
        },
        callouts: {
          unread: "an outline has no callout form: a callout is an outline of its plain text, written by toPlainText as the plain text row is, so its tone is read where plain text's is; scripts/callout-rule.test.mjs counts its words",
        },
        code: {
          unread: 'an outline is one line of words: a code block is an outline of its plain text, its lines joined; the word test holds its words',
        },
        'code-tabs': {
          unread: "an outline is one line of words: a code-tabs block is an outline of its labels' and code's plain text, joined; the word test holds its words",
        },
        diagrams: {
          unread: "an outline is one line of words: a diagram is an outline of its source's and caption's plain text, joined",
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        equations: {
          unread: 'an outline is one line of words: an equation is an outline of its TeX, with no mark of display or inline; the word test holds its words',
        },
        expandables: {
          unread: 'an outline has no fold: an expandable is one outline of its plain text, written by toPlainText as the plain text row is',
        },
        'link-words': {
          wordsThenAddress: ["an outline's text has no link form: its words, and the address in its url attribute or after the words", 'opml text'],
        },
        lists: {
          unread: 'an outline has no list marks: an item is an outline like a heading, so no reader here tells them apart; packages/text/opml.test.mjs pins its lists (each item an outline, a nested list inside its item, _status on a checklist item)',
        },
        marks: {
          excused: [
            ['strong', "an outline's text is an attribute, plain text: OPML has no inline markup"],
            ['em', "an outline's text is an attribute, plain text: OPML has no inline markup"],
            ['code', "an outline's text is an attribute, plain text: OPML has no inline markup"],
            ['strike', "an outline's text is an attribute, plain text: OPML has no inline markup"],
          ],
        },
        meta: {
          noPlace: { description: "OPML 2.0's <head> has no field for a summary" },
          excused: { author: '<ownerName>: the writer writes none yet' },
        },
        parse: {
          parse: { as: 'xml' },
        },
        steps: {
          excused: [
            ['apart', "an outline's text is one line: steps are an outline of plain text's words, joined, so a title runs into its body"],
          ],
          form: null,
        },
        terminal: {
          unread: 'an outline is one line of words: a terminal is an outline of its plain text, its lines joined; the word test holds its words',
        },
        title: {
          lang: null,
        },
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
    },
  ],
};
