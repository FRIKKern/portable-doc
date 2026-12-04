// SPDX-License-Identifier: Apache-2.0
// render --format latex: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toLatex } from '../latex.js';

export const writer = {
  order: 50,
  format: {
    name: 'latex', writer: '@portable-doc/text toLatex', about: 'a LaTeX article; build one you did not write with pdflatex -no-shell-escape, openin_any=p and openout_any=p, in an empty folder, never lualatex',
    key: 'latex', mcp: true, options: ['omit_types', 'body'], flags: [], write: (doc, o) => toLatex(doc, o?.bibliography ? { bibliography: o.bibliography } : undefined),
    label: 'LaTeX', file: ['tex', 'application/x-tex;charset=utf-8'],
  },
  registry: [
    // The body of the article render --format latex prints; the preamble around it holds no words of the doc.
    { order: 30, name: 'LaTeX', package: '@portable-doc/text', export: 'toLatex', writes: 'latex', write: (blocks) => ({ output: toLatex(blocks, { body: true }) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  LaTeX: {
    anchors: {
      excused: [
        ['heading', 'the LaTeX body writes no \\label on a section, so no \\ref can reach it'],
        ['id', 'the LaTeX body writes no \\label on a section, so no \\ref can reach it'],
        ['link', 'LaTeX writes a #link as its words alone, with no link to the heading'],
      ],
    },
    'block-ids': {
      excused: [
        ['block', 'the LaTeX body writes no \\label after a block, so no \\ref can reach it'],
        ['link', 'LaTeX writes a #link to a block as its words alone, with no link to the id'],
      ],
    },
    callouts: {
      shows: 'label',
    },
    diagrams: {
      excused: [
        ['source', 'LaTeX writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    expandables: {
      marks: { mark: /^\\textbf\{(.+)\}$/m },
    },
    headings: {
      excused: [
        ['card title', "a card's title is a bold line over its body, not a heading of the doc"],
      ],
      read: true,
    },
    meta: {
      noPlace: 'a body to place in a page of your own, which holds the meta; the article writes \\author and \\date',
    },
    parse: {
      parse: { as: null, why: 'it parses only by running its own toolchain, which the test machines do not have; the keep tests read its words back' },
    },
    spans: {
      excused: [
        ['merged', 'writes a table with spans in the plain-text form (tableParts gives null), as a paragraph: no merged cells yet'],
      ],
    },
    steps: {
      form: /\\begin\{enumerate\}/,
    },
    title: {
      excused: { title: 'a body to place in a page of your own, which holds the title; the article writes \\title' },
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
};
