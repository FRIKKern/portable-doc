// SPDX-License-Identifier: Apache-2.0
// A txt2tags source, as manuals, man pages and sites keep them. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 264,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source (.t2t; convert --from txt2tags) imports too: its first three lines as title, author and
date (none when the first line is empty), = to ===== and + numbered headings with a [label] as their id,
**bold**, //italic//, __underline__, --strike-- and \`\`mono\`\`, [label url] links and bare addresses,
[image.png] images (never read), - + and : lists nested by indent, | and || tables, \`\`\` verbatim areas as
code, tab-indented quotes and 20 or more - = or _ as a divider. %! settings and % comments are dropped;
""" raw and ''' tagged areas keep their words as plain text with a notice.`,
  sample: 'Packing\nAda Example\n2026-12-06\n\n= Before you go =[go]\n\nPack **water** before //noon//; see [the map https://example.com/map].\n\n- tent\n  - pegs\n',
};
