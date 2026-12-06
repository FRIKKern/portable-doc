// SPDX-License-Identifier: Apache-2.0
// txt2tags source (a .t2t file), the plain-text markup of many manuals and man pages. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 254,
  id: 'txt2tags',
  name: 'txt2tags',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `txt2tags source (.t2t; convert --from txt2tags) imports too: its three-line header as the title, author and
date (none when the first line is empty), %!settings and % comments left out, = to ===== and + numbered headings
with [anchor] ids, **bold**, //italic//, __underline__, --strike-- and \`\`mono\`\` marks, [label url] links and bare
addresses, [image.png] images (never read), - + and : lists nested by indent and closed by an empty item, | tables
with a || head row, \`\`\` code areas and one-line code, """ raw and ''' tagged areas kept as text (a notice per
kind), tab-indented quotes and lines of 20 or more - = or _ as dividers.`,
  sample: 'Packing list\nA. Walker\n2026-12-01\n\n%!target: html\n\n== Gear ==[gear]\n\nPack **water** and //maps//.\n\n- tent\n- stove\n',
};
