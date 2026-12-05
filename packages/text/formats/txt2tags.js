// SPDX-License-Identifier: Apache-2.0
// A txt2tags source file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 257,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source file (.t2t; convert --from txt2tags) imports too: the three header lines as the title,
author and date, = and + titles with [label] ids, **bold**, //italic//, __underline__, --strike-- and \`\`mono\`\`,
[label url] links and bare addresses, [image.png] images (never read), - + and : lists nested by indent, | and ||
head tables, \`\`\` code areas, tab-indented quotes and dividers; %! settings and % comments are dropped, and """
raw and ''' tagged areas keep their text with a notice.`,
  sample: 'Packing\nA. Walker\n2026-05-01\n\n= Before you go =\n\nPack **water** before //noon//; see [the map map.html].\n\n- tent\n  - pegs\n',
};
