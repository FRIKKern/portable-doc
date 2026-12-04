// SPDX-License-Identifier: Apache-2.0
// The registry's HTML writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { renderPortableDocument } from '@portable-doc/react';

export const writer = {
  registry: [
    {
      order: 250, name: 'HTML', package: '@portable-doc/react', export: 'renderPortableDocument', writes: 'html', write: (blocks) => ({ output: renderPortableDocument(blocks) }),
      keeps: {
        anchors: {
          withAnchors: (blocks) => renderPortableDocument(blocks, { headingIds: true }),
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
      },
    },
  ],
};
