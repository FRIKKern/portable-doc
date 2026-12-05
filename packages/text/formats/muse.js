// SPDX-License-Identifier: Apache-2.0
// An Emacs Muse text, as Muse and Amusewiki keep them. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMuse } from '../muse-import.js';

export const format = {
  order: 253,
  id: 'muse',
  name: 'Emacs Muse text',
  ends: ['muse'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMuse(text, limits),
  help: `An Emacs Muse text (.muse; convert --from muse), as Muse and Amusewiki keep them, imports too: #title,
#author, #date and #lang directives, * headings, *em*, **strong**, _underline_ and =code= marks, [[url][words]]
links (a page name links to its slug.json beside the text), [[x.png][alt]] images (never read), - and 1. lists,
term :: definitions, || and | tables with a |+ caption +|, <example> and <src lang="x"> code, <quote> quotes,
[1] notes and ----; <literal> and <lisp> bodies are kept as plain text, never run.`,
  sample: '#title Packing\n\n* Before you go\n\nPack **water** before *noon*; see [[https://example.com/map][the map]].\n\n - tent\n   - pegs\n',
};
