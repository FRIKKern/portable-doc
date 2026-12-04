// SPDX-License-Identifier: Apache-2.0
// A WikiCreole 1.0 page (.creole). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCreole } from '../creole-import.js';

export const format = {
  order: 255,
  id: 'creole',
  name: 'WikiCreole page',
  ends: ['creole'],
  root: (text, end) => end === 'creole',
  browser: true,
  read: (text, { limits } = {}) => fromCreole(text, limits),
  help: `A WikiCreole 1.0 page (.creole; convert --from creole) imports too: = headings, **bold**, //italic//,
__underline__, ^^sup^^, ,,sub,, and ##monospace##; [[Page|words]] as a link to ./Page.json beside it, and
[[https://example.com]] or a bare address as a web link, never fetched; {{image.png|alt}} images; * and # lists
nested by repeating the marker; |= and | tables; {{{ }}} code inline and on lines of its own; \\\\ breaks, ----
dividers, ~ as the escape; a <<plugin>> keeps its words with a notice.`,
  sample: '= Trip =\nPack **water** and //maps// before [[Noon|noon]], see https://example.com.\n* boots\n** socks\n',
};
