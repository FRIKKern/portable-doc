// SPDX-License-Identifier: Apache-2.0
// A txt2tags source, the plain-text markup many manuals, man pages and sites are written in. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 254,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source (.t2t; convert --from txt2tags) imports too: its three header lines as the title, author
and date (none when the first line is empty), = to ===== headings and + numbered ones with a [label] id, **bold**,
//italic//, __underline__, --strike-- and \`\`mono\`\` marks, [words address] and bare links, [x.png] images (never
read), - + and : lists nested by indent, | tables with a || head row, \`\`\` verbatim areas and lines as code, tab
quotes and 20 - or = as a divider; %! settings and % comments are left out, """ and ''' areas kept as plain text.`,
  sample: 'Packing\nAda Lovelace\n2026-12-05\n\n= Gear =[gear]\n\nPack **water** before //noon//; see [the map https://example.com/map].\n\n- tent\n  - pegs\n',
};
