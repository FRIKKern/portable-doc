// SPDX-License-Identifier: Apache-2.0
// A txt2tags source, the plain-text markup many manuals, man pages and sites are kept in. No other format ends in .t2t, so its root rule takes every .t2t text. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTxt2tags } from '../txt2tags-import.js';

export const format = {
  order: 266,
  id: 'txt2tags',
  name: 'txt2tags source',
  ends: ['t2t'],
  root: (text, end) => end === 't2t',
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTxt2tags(text, limits),
  help: `A txt2tags source (.t2t; convert --from txt2tags) imports too: the three header lines as title, author and
date, = and + headings with a [label] id, **bold**, //italic//, __underline__, --strike-- and \`\`mono\`\` marks,
[label url] and bare links, [image.png] images (never read), - + and : lists nested by indent, | and || tables,
\`\`\` code, TAB-indented quotes and 20 - or = as a divider; %!settings and % comments are dropped, """ raw
areas are kept as plain text with a notice.`,
  sample: 'Packing\nAda Example\n2026-12-06\n\n= Before you go =\n\nPack **water** before //noon//; see [the map https://example.com/map].\n\n- tent\n  - pegs\n',
};
