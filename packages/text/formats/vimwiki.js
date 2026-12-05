// SPDX-License-Identifier: Apache-2.0
// A VimWiki page, a personal wiki kept inside Vim (default syntax). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromVimwiki } from '../vimwiki-import.js';

export const format = {
  order: 253,
  id: 'vimwiki',
  name: 'VimWiki page',
  ends: ['vimwiki'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromVimwiki(text, limits),
  help: `A VimWiki page (.vimwiki; a .wiki page with convert --from vimwiki) imports too: = headings =, *bold*,
_italic_, ~~strike~~, \`code\`, ^sup^ and ,,sub,, marks, [[page|words]], [[dir/page]] and [[#anchor]] links (a
page links to its slug.json beside the page), bare addresses, {{src|alt}} images (never read), - * # and 1. lists
nested by indent with [ ] [.] [o] [O] [X] boxes (only [X] done), term:: definitions, | tables with a |---| head
line, {{{lang }}} code, > quotes and ----; %title and %date go to the doc, :tag: lines to its tags.`,
  sample: '%title Packing\n:trip:gear:\n\n= Gear =\n\nPack *water* before _noon_; see [[Camp Map|the map]].\n\n- [X] tent\n  - [ ] pegs\n',
};
