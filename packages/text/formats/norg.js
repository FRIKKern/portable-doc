// SPDX-License-Identifier: Apache-2.0
// A Neorg note from Neovim. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromNorg } from '../norg-import.js';

export const format = {
  order: 254,
  id: 'norg',
  name: 'Neorg note',
  ends: ['norg'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromNorg(text, limits),
  help: `A Neorg note from Neovim (.norg; convert --from norg) imports too: the @document.meta block's title as the
doc's title and its description, authors, categories and created as meta, * to ****** headings, *bold*, /italic/,
_underline_, -strike-, \`code\` and ^sup^ marks, {https://...}[words] links, {:file:} links to its slug.json beside
the note and {* heading} anchor links, .image lines as images (never read), - and ~ lists nested by repeat with
( ) (x) task states (only (x) is done), > quotes, $ term definitions, @code lang and @math blocks and ___ dividers;
any other ranged tag keeps its words with a notice.`,
  sample: '@document.meta\ntitle: Packing\n@end\n\n* Gear\nPack *water* before /noon/; see {:camp-map:}[the map].\n\n- ( ) tent\n-- (x) pegs\n',
};
