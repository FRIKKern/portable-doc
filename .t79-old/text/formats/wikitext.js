// SPDX-License-Identifier: Apache-2.0
// A MediaWiki page. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromWikitext } from '../wikitext-import.js';

export const format = {
  order: 130,
  id: 'wikitext',
  name: 'MediaWiki page',
  ends: ['wiki', 'mediawiki'],
  text: true,
  browser: true,
  read: (text) => fromWikitext(text),
};
