// SPDX-License-Identifier: Apache-2.0
// A Leanpub Markua manuscript. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMarkua } from '../markua-import.js';

export const format = {
  order: 257,
  id: 'markua',
  name: 'Markua manuscript',
  // Its own ending only: a Leanpub .md is Markdown's, so convert --from markua names it.
  ends: ['markua'],
  root: (text, end) => end === 'markua',
  browser: true,
  read: (text, { limits } = {}) => fromMarkua(text, limits),
  help: `A Leanpub Markua manuscript (.markua; a .md with convert --from markua) imports as Markdown with Markua's
additions: A> B> W> T> E> I> blurbs as callouts of the nearest tone, Q> D> X> as titled info callouts with a
notice; a {caption: …} line makes the image, table or code after it a figure, {title: …} is a code's file name,
{format: …} its language, {alt: …} an image's text, {id: …} the block's id; {pagebreak} is a divider; a
{class: part} heading stays a heading with a notice; index entries and other attributes are dropped with a
notice. < is text. Images keep a relative path only; nothing is fetched.`,
  sample: '{class: part}\n# Garden\n\n## Beds\n\nRaised beds{i: "beds"} drain well.[^1]\n\nT> Water in the morning.\n\n{caption: "Bed sizes"}\n| Bed | Rows |\n|-----|------|\n| North | 4 |\n\n{title: "beds.rb", format: ruby}\n```\nbeds = 4\n```\n\n[^1]: Most of them.\n',
};
