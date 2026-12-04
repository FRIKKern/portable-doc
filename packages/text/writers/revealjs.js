// SPDX-License-Identifier: Apache-2.0
// render --format revealjs: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRevealJs } from '../revealjs.js';

export const writer = {
  order: 220,
  format: {
    // Not a playground tab yet. MCP writes the <div class="slides"> fragment; nothing is fetched.
    name: 'revealjs', writer: '@portable-doc/text toRevealJs', about: 'reveal.js slides, a section per top-level section and vertical slides for subsections, with speaker notes', key: 'html', ending: 'html', mcp: true, options: [], flags: ['--standalone', '--fragments'],
    write: (doc, o = {}) => toRevealJs(doc, { standalone: o.standalone === true, fragments: o.fragments === true }),
  },
  registry: [
    // reveal.js slides: the MJML writer's HTML in <section>s, its words read as an HTML writer's are.
    {
      order: 200, name: 'reveal.js', package: '@portable-doc/text', export: 'toRevealJs', writes: 'revealjs', write: (blocks) => ({ output: toRevealJs(blocks) }),
      keeps: {
        anchors: {
          excused: [
            ['heading', 'the slides write no id on a heading: reveal.js reaches a slide by its number, #/2'],
            ['id', 'the slides write no id on a heading: reveal.js reaches a slide by its number, #/2'],
            ['link', 'the slides write a #link as its words and address in text, as the email does'],
          ],
        },
        'block-ids': {
          excused: [
            ['block', 'the slides write no id on a block: reveal.js reaches a slide by its number, #/2'],
            ['link', 'the slides write a #link as its words and address in text, as the email does'],
          ],
        },
        callouts: {
          // reveal.js: the MJML writer's box, led by its label in <strong>; one titled Notes is the speaker notes.
          shows: 'label',
        },
        code: {
          unread: 'no reveal.js reader here yet: packages/text/revealjs.test.mjs pins its code (<pre><code class="language-x" data-trim> of the source, escaped)',
        },
        diagrams: {
          excused: [
            ['source', 'reveal.js writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words in a paragraph, with no <a href>; its link is the next change'],
          ],
        },
        expandables: {
          marks: { mark: /<p\b[^>]*><strong>([\s\S]*?)<\/strong><\/p>/ },
        },
        'link-words': {
          excused: [
            ['title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
            ['tel', 'the email and chat writers link only http, https and mailto (emailHref in email-html.js), as a mail or chat app may not dial: a tel: link is its words, and in MJML and reveal.js the address after them'],
          ],
        },
        lists: {
          unread: "no reveal.js reader here yet: its lists are the MJML writer's (<ul> and <ol> of <li>, nested lists inside an item, ☐ and ☒ boxes), packages/text/revealjs.test.mjs pins their fragments",
        },
        meta: {
          noPlace: "slides inside a page a team serves; that page's <head> holds the meta",
        },
        parse: {
          // reveal.js slides are HTML inside a reveal.js page: <code data-trim> is an HTML attribute with no value.
          parse: { as: 'html' },
        },
        spans: {
          excused: [
            ['merged', 'writes a table with spans in the plain-text form (tableParts gives null), as a paragraph: no merged cells yet'],
          ],
        },
        steps: {
          excused: [
            ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list"],
          ],
          form: /<ol\b/,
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
            ['href', 'an address, written in an attribute; the schema does not specify inline fields'],
            ['src', 'an address, written in an attribute; the schema types it as a plain string, so the test cannot tell its kind'],
            ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
            ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
          ],
        },
      },
    },
  ],
};
