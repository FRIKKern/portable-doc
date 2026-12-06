// SPDX-License-Identifier: Apache-2.0
// A Markua manuscript, the markup Leanpub books are written in: a .markua file, or a Leanpub .md with convert --from markua (a .md alone is Markdown's). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarkua } from '../markua-import.js';

export const format = {
  order: 157,
  id: 'markua',
  name: 'Markua manuscript (Leanpub)',
  ends: ['markua'],
  root: (text, end) => end === 'markua',
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMarkua(text, limits),
  help: `A Markua manuscript (a Leanpub book's .markua, or its .md with convert --from markua) imports as Markdown plus
Markua's own lines: A> I> W> T> E> B> blurbs as callouts of the nearest tone (Q> D> X> neutral and titled, with a
notice), an attribute line such as {caption: "x", alt: "y"} put on the next image, table or code (caption as a
figure, title as the code's file name, format as its language, id as the block's id), {class: part} kept as a
level 1 heading with a notice, {pagebreak} as a divider, [^n] footnotes; index entries {i: "x"} and other
attributes are dropped with a notice. Images are kept by a relative path only; nothing is fetched or read.`,
  sample: '{class: part}\n# Getting started\n\nPack *water* first.[^1]\n\nT> Leave before noon.\n\n{caption: "The route", alt: "A map"}\n![](resources/route.png)\n\n{title: "pack.rb", format: ruby}\n```\nputs "ready"\n```\n\n[^1]: A litre each.\n',
};
