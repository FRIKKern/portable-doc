// SPDX-License-Identifier: Apache-2.0
// The registry's HTML with field and embed blocks writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { renderPortableDocument } from '@portable-doc/react';
import { embedBlocks } from '@portable-doc/react/embed';
import { fieldBlocks } from '@portable-doc/react/field-blocks';

export const writer = {
  registry: [
    {
      order: 270,
      // What the CLI's render and preview write: the HTML with the field and embed block writers.
      name: 'HTML with field and embed blocks',
      package: '@portable-doc/react',
      export: 'renderPortableDocument',
      writes: 'html',
      write: (blocks) => ({ output: renderPortableDocument(blocks, { blocks: { ...fieldBlocks, ...embedBlocks() } }) }),
      keeps: {
        anchors: {
          withAnchors: (blocks) => renderPortableDocument(blocks, { headingIds: true, blocks: { ...fieldBlocks, ...embedBlocks() } }),
        },
        'block-ids': {
          excused: [
            ['block', "the renderer writes an id on a heading only; the field and embed blocks do not add a block's id either"],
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
            ['link', "the embed emitter draws a target with no pre-rendered HTML as the inert ↪ target placeholder, the Elixir reader's twin (goldens/blocks/embed.golden.json); a web target's link or frame lands in Barkpark first (Z9)"],
          ],
        },
        expandables: {
          marks: { mark: /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>/, open: /<details( open)?[\s>]/ },
        },
        lists: {
          excused: [
            ['checked', "the React list writes a task list's items as bare <li>, with no box; Barkpark's walk.ex is its source (Z9), so the box comes there first"],
          ],
        },
        meta: {
          noPlace: 'a body to place in a page of your own, which holds the meta; render --standalone writes the <head>',
        },
        parse: {
          parse: { as: 'html' },
        },
        steps: {
          form: /<ol class="bp-steps">/,
        },
        title: {
          excused: { title: 'a body to place in a page of your own, which holds the title; render --standalone writes <title>', lang: 'render --standalone writes lang on <html>; the fragment has none' },
          lang: 'nb',
        },
      },
    },
  ],
};
