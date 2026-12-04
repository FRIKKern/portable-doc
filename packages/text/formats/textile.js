// SPDX-License-Identifier: Apache-2.0
// A Textile page, as Redmine's issues and wikis keep them. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTextile } from '../textile-import.js';

export const format = {
  order: 249,
  id: 'textile',
  name: 'Textile page',
  ends: ['textile'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTextile(text, limits),
  help: `A Textile page (.textile; convert --from textile), as Redmine wikis keep them, imports too: h1. headings with
(#id) ids, *strong*, _em_, -strike-, +inserted+, @code@, ^sup^ and ~sub~ marks, "words":url links, !src(alt)!
images (never read), * and # lists, |_. head tables, bc., bc.. and <pre><code> code, bq. quotes and fnN. notes.`,
  sample: 'h1. Packing\n\nPack *water* before _noon_; see "the map":https://example.com/map.\n\n* tent\n** pegs\n',
};
