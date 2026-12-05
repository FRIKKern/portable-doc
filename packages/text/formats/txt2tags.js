// SPDX-License-Identifier: Apache-2.0
// txt2tags source (a .t2t file), the plain-text markup of many manuals, man pages and sites. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 255,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `txt2tags source (.t2t; convert --from txt2tags) imports too: its three header lines as the doc's title,
meta.author and meta.date (none when the first line is empty), %!settings and % comments left out, = Title = to
===== headings and + numbered + ones with a [label] as their id, **bold**, //italic//, __underline__, --strike--
and \`\`mono\`\` marks, [label url] links and bare addresses, [image.png] images (never read), - + and : lists nested
by indent and closed by an empty item, | tables with a || head row, \`\`\` code areas and lines, """ raw areas kept as
plain text (a notice), tab-led quotes and lines of 20 or more - or = as dividers.`,
  sample: 'Packing List\nA. Hiker\n2026-05-01\n\n= Gear =\n\nPack **water** before //noon//.\n\n- tent\n  - pegs\n',
};
