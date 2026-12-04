// SPDX-License-Identifier: Apache-2.0
// Textile, as Redmine's issues and wikis and older wikis keep it. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTextile } from '../textile-import.js';

export const format = {
  order: 225,
  id: 'textile',
  name: 'Textile (Redmine)',
  ends: ['textile'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTextile(text, limits),
  help: `Textile (.textile, a Redmine wiki page or issue; convert --from textile) imports as a doc: h1. to h6. headings with
their (#id), marks, "words":url links, * and # lists, |_. head| tables, bc., bc.. and <pre><code class="lang"> code,
bq. quotes, !src(alt)! images kept as their address and never fetched, and fnN. notes as the doc's footnotes.`,
  sample: 'h2(#setup). Set up\n\nPack *water* before noon, see "the list":https://example.com/list.\n\n* Water\n* Map\n',
};
