// SPDX-License-Identifier: Apache-2.0
// A Markua manuscript, the markup Leanpub publishes books from. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarkua } from '../markua-import.js';

export const format = {
  order: 256,
  id: 'markua',
  name: 'Markua manuscript',
  ends: ['markua'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMarkua(text, limits),
  help: `A Markua manuscript (.markua; a Leanpub .md chapter with convert --from markua) imports as Markdown plus
Markua's own lines: A> B> W> T> E> I> blurbs as callouts of the nearest tone (Q> D> X> neutral, one notice), an
attribute line over an image, table or code ({caption: "x"} a figure, alt, title the code's file name, format its
language, id or {#x} the block's id), {class: part} headings as level-one headings (one notice), {pagebreak} as a
divider, images by a path in the manuscript's folder (never read) and footnotes; index entries {i: "x"} and other
attribute keys are left out with a notice. Nothing is fetched.`,
  sample: '{class: part}\n# Part One\n\n## Packing\n\nPack *water* first.\n\nW> Check the weather.\n\n{caption: "The route", alt: "A map"}\n![](resources/map.png)\n',
};
