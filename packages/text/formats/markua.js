// SPDX-License-Identifier: Apache-2.0
// A Leanpub manuscript in Markua. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarkua } from '../markua-import.js';

export const format = {
  order: 257,
  id: 'markua',
  name: 'Markua manuscript',
  // A Leanpub manuscript is a .md file, which is Markdown's: it is read as Markua by --from markua, or as .markua.
  ends: ['markua'],
  root: (text, end) => end === 'markua',
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMarkua(text, limits),
  help: `A Markua manuscript, Leanpub's book Markdown (.markua, or a .md with convert --from markua),
imports as Markdown plus its additions: A> B> W> T> E> I> blurbs as callouts of the nearest tone (Q> D> X> as
info, one notice), an attribute line before a block applied to it ({caption: "x"} makes a figure of an image,
table or code; alt, a code block's title as its caption and format as its language, id as its anchor),
{class: part} headings kept with one notice, {pagebreak} as a divider, [^n] footnotes; ![](resources/x.png)
images only from the manuscript's folder, never read; index entries and other attribute keys are left out with
one notice each.`,
  sample: '# Packing\n\nPack *water* before noon.[^1]\n\nT> Check the stove.\n\n{caption: "The map"}\n![Camp map](resources/map.png)\n\n[^1]: Two litres.\n',
};
