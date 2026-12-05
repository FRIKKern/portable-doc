// SPDX-License-Identifier: Apache-2.0
// A Djot page, the light markup after CommonMark. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromDjot } from '../djot-import.js';

export const format = {
  order: 253,
  id: 'djot',
  name: 'Djot page',
  ends: ['dj', 'djot'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromDjot(text, limits),
  help: `A Djot page (.dj or .djot; convert --from djot) imports too: # headings, _em_, *strong*, \`code\`, {+ +}, {- -},
^sup^ and ~sub~ marks, [words](url) and reference links, ![alt](src) images (never read), - * + and 1. lists with
[ ] [x] tasks, | tables with a ^ caption, \`\`\` code, > quotes, ::: note, warning and tip divs as callouts, [^1]
notes, *** dividers and $\`tex\` maths; a {#id} names the next block, other attributes are dropped.`,
  sample: '# Packing\n\nPack _water_ before *noon*; see [the map](https://example.com/map).\n\n- tent\n- [x] pegs\n',
};
