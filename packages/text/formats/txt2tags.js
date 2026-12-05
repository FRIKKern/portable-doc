// SPDX-License-Identifier: Apache-2.0
// A txt2tags source, the plain-text markup many open-source manuals and man pages are kept in. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 256,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source (.t2t; convert --from txt2tags) imports too: its first three lines as title, author and date
(none when the first is empty), = to ===== and + numbered headings with [label] anchors, **bold**, //italic//,
__underline__, --strike-- and \`\`mono\`\` marks, [words url] and bare addresses as links, [image.png] as an image
(never read), - + and : lists nested by indent and closed by an empty item, | tables with a || head row, \`\`\` code
areas and lines, a tab-led quote and 20 or more - or = as a divider; %! settings and % comments are left out and
""" raw areas keep their words with a notice.`,
  sample: 'Packing\nA. Walker\n2026-12-05\n\n= Gear =[gear]\n\nPack **water** before //noon//; see [the map https://example.com/map].\n\n- tent\n  - pegs\n',
};
