// SPDX-License-Identifier: Apache-2.0
// A Markua manuscript, the markup Leanpub publishes books from. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarkua } from '../markua-import.js';

export const format = {
  order: 256,
  id: 'markua',
  name: 'Markua manuscript',
  // A Leanpub manuscript is a .md file, which is Markdown's: convert --from markua names it.
  ends: ['markua'],
  root: (text, end) => end === 'markua',
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMarkua(text, limits),
  help: `A Markua manuscript from Leanpub (convert --from markua) imports as Markdown plus its additions: A> aside,
B> blurb, W> warning, T> tip, E> error and I> information lines as callouts of the nearest tone (Q> D> X> as
neutral ones, one notice per kind), an attribute line before an image, table or code applied to it (caption as
a figure's, alt, title as the code's file name, format as its language, id as its anchor), {class: part} on a
level-one heading kept as a heading with one notice, {pagebreak} as a divider, [^n] footnotes, and {i: ...} index
entries and any other attribute key dropped with one notice each. Images must be relative paths; nothing is fetched.`,
  sample: '{class: part}\n# Getting started\n\n## Packing\n\nPack *water*.[^1]\n\nW> Check the weather first.\n\n{caption: "The map", alt: "Trail map"}\n![](resources/map.png)\n\n{title: "plan.rb", format: ruby}\n```\nputs "go"\n```\n\n[^1]: Two litres.\n',
};
