// SPDX-License-Identifier: Apache-2.0
// The registry's HTML writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { renderPortableDocument } from '@portable-doc/react';

export const writer = {
  registry: [
    { order: 250, name: 'HTML', package: '@portable-doc/react', export: 'renderPortableDocument', writes: 'html', write: (blocks) => ({ output: renderPortableDocument(blocks) }) },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  HTML: {
    anchors: {
      withAnchors: (blocks) => renderPortableDocument(blocks, { headingIds: true }),
    },
    'block-coverage': {
      excused: [
        ...['arrayOf', 'codelist', 'composite', 'embed', 'field-boolean', 'field-color', 'field-datetime', 'field-image', 'field-reference', 'field-select', 'field-slug', 'field-string', 'field-text', 'localizedText'].map((type) => [
          type,
          'the core renderer has no field or embed emitter (@portable-doc/react/field-blocks and /embed are opt-in): the block is its Unsupported block placeholder; the HTML with field and embed blocks writer writes it',
        ]),
        ['master-ref', "React has no master-ref emitter, so the block is its Unsupported block placeholder; Barkpark's renderer is its source (Z9), so it comes there first"],
      ],
    },
    'block-ids': {
      excused: [
        ['block', 'the renderer writes an id on a heading only, with headingIds; no other block carries its id'],
      ],
    },
    callouts: {
      excused: [
        ['alias', "React's callout knows only the seven tones and writes an alias (warn, tip, caution, error) as info; Barkpark's walk.ex is its source (Z9), so the alias is read there first"],
        ['role', "React's callout root has no role (note or alert), so a screen reader is not told it is a callout; Barkpark's walk.ex is its source (Z9), so the role comes there first"],
      ],
      shows: 'html class',
    },
    code: {
      excused: [
        ['code', 'language', "the React code block writes its <pre> with no language; Barkpark's figures.ex is its source (Z9), so the language comes there first"],
        ['diff', 'source', "the React diff writes styled rows: a line's +, - or space becomes its colour and git's ---, index and diff --git lines are left out; Barkpark's components.ex is its source (Z9)"],
      ],
    },
    embeds: {
      excused: [
        ['link', 'the core renderer has no embed emitter (@portable-doc/react/embed is opt-in): an embed is its Unsupported block placeholder; the HTML with field and embed blocks writer writes it'],
        ['marker', 'the core renderer has no embed emitter (@portable-doc/react/embed is opt-in): an embed is its Unsupported block placeholder; the HTML with field and embed blocks writer writes it'],
      ],
    },
    expandables: {
      marks: { mark: /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>/, open: /<details( open)?[\s>]/ },
    },
    images: {
      excused: [
        ['field-image', 'alt', 'field blocks are opt-in in the React renderer (@portable-doc/react/field-blocks): without them a field-image is an unsupported block; the HTML with field and embed blocks writer writes it'],
        ['field-image', 'address', 'field blocks are opt-in in the React renderer (@portable-doc/react/field-blocks): without them a field-image is an unsupported block; the HTML with field and embed blocks writer writes it'],
      ],
    },
    'link-words': {
      excused: [
        ['title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
        ['marks', 'React writes a text leaf with a link mark and a code mark as the anchor alone, <a>code()</a>, the code lost; a link node keeps <code> inside'],
      ],
    },
    lists: {
      excused: [
        ['checked', "the React list writes a task list's items as bare <li>, with no box; Barkpark's walk.ex is its source (Z9), so the box comes there first"],
      ],
    },
    meta: {
      noPlace: 'a body to place in a page of your own, which holds the meta; renderPage writes the <head>',
    },
    parse: {
      parse: { as: 'html' },
    },
    steps: {
      form: /<ol class="bp-steps">/,
    },
    title: {
      excused: { title: 'a body to place in a page of your own, which holds the title; renderPage writes <title>', lang: '<PortableDoc> and renderPage write lang on their root; the fragment has none' },
      lang: 'nb',
    },
    words: {
      // A diff's git header lines first held words in a case when diffs came to round-trip through Markdown.
      listed: [
        ['xLabels', "the chart's HTML draws only the first and last label; a later change gives the chart a text alternative carrying every label"],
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
        ['href', 'an address, written in an attribute; the schema does not specify inline fields'],
        ['src', 'an address, written in an attribute; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
        ['diff', "a git header line (diff --git, index, ---): the renderer draws a diff as its golden does, without them; +++ shows as the file's name", 'git header words'],
      ],
    },
  },
};
