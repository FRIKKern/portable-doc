// SPDX-License-Identifier: Apache-2.0
// A txt2tags source (.t2t). No other format ends in .t2t, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 266,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source (.t2t; convert --from txt2tags) imports too: its three header lines as the title, author
and date (none when the first line is empty), = title = and + numbered + headings with a [label] anchor,
**bold**, //italic//, __underline__, --strike-- and \`\`mono\`\` marks, [words url] links and bare addresses,
[image.png] images (never read), - + and : lists nested by indent and closed by an empty item, | tables with
|| head rows, \`\`\` code areas and lines, tab-indented quotes and 20 dashes as a divider. %!settings and %
comments are dropped; """ raw and ''' tagged areas keep their text with a notice.`,
  sample: 'Packing List\nAda\n2026-05-01\n\n= Before you go =[before]\n\nPack **water** before //noon//; see [the map https://example.com/map].\n\n- tent\n  - pegs\n',
};
