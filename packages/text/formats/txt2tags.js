// SPDX-License-Identifier: Apache-2.0
// A txt2tags source, the plain-text markup many manuals and man pages are written in. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 480,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source (.t2t; convert --from txt2tags) imports too: its three header lines as the title, author and
date (none when the first line is empty), = and + headings with [label] ids, **bold**, //italic//, __underline__,
--strike-- and \`\`mono\`\` marks, [label url] links and bare addresses (a file beside it as ./file), [image.png]
images (never read), - + and : lists nested by indent, | tables with a || head row, \`\`\` code areas and lines,
tab-led quotes and 20 or more - or = as a divider; %!settings and % comments are left out, """ raw and ''' tagged
areas kept as words with a notice.`,
  sample: 'Packing\nA. Writer\n2026-12-02\n\n= Gear =\n\nPack **water** before //noon//; see [the map https://example.com/map].\n\n- tent\n  - pegs\n',
};
