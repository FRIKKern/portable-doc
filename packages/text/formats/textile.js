// SPDX-License-Identifier: Apache-2.0
// A Textile page, as Redmine and older wikis keep it. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTextile } from '../textile-import.js';

export const format = {
  order: 247,
  id: 'textile',
  name: 'Textile page',
  ends: ['textile'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTextile(text, limits),
  help: `A Textile page (.textile, from Redmine or an older wiki; convert --from textile) imports too: h1. headings with
(#id), marks, "words":url links, !src(alt)! images (never read), * and # lists, |_. head| tables, bc. and <pre> code,
bq. quotes, fnN. notes.`,
  sample: 'h2(#start). Start\n\nPack *water* before noon.[1]\n\nfn1. Fill it.\n',
};
