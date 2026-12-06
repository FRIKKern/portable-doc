// SPDX-License-Identifier: Apache-2.0
// A Leanpub Markua manuscript. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarkua } from '../markua-import.js';

export const format = {
  order: 157,
  id: 'markua',
  name: 'Markua manuscript',
  // Leanpub writes manuscripts as .md, which is Markdown's: convert --from markua reads one as Markua.
  ends: ['markua'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMarkua(text, limits),
  help: `A Leanpub Markua manuscript (.markua; convert --from markua for a .md one) imports as Markdown with its
additions: A>, B>, W>, T>, E> and I> blurbs as callouts of the nearest tone (Q>, D> and X> as info, with a notice),
a {caption: "x", alt: "y"} line over an image, table or code as its figure's caption, {title} as a code's file
name and {format} its language, {id: x} as the next block's id, {pagebreak} as a divider and {class: part} headings
as headings with a notice; index entries and other attributes are dropped with a notice, and an image is kept only
from a relative path. Nothing is fetched.`,
  sample: '{class: part}\n# Part One\n\n## Packing\n\nPack *water*.{i: "water"}\n\nT> Leave at noon.\n\n{caption: "The trail", alt: "Map"}\n![](resources/map.png)\n\n{title: "list.txt"}\n```\ntent\n```\n',
};
