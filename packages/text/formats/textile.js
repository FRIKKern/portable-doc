// SPDX-License-Identifier: Apache-2.0
// Textile, as Redmine's issues and wikis take it. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTextile } from '../textile-import.js';

export const format = {
  order: 225,
  id: 'textile',
  name: 'Textile (Redmine)',
  ends: ['textile'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTextile(text, limits),
  help: `Textile (.textile; convert --from textile), as Redmine's issues and wikis and older wikis write it, imports as
render --format textile writes it: h1. to h6. headings with their (#id), marks, "words":url links, * and # lists
nested by repeat, |_. head| tables, bc., bc.. and <pre><code> code, bq. quotes, !src(alt)! images kept as their
address and never fetched, and fnN. notes as the doc's footnotes.`,
  sample: 'h1(#notes). Notes\n\nPack *water* before _noon_, see "the map":https://example.com/map.[1]\n\nfn1. Or sooner.\n',
};
