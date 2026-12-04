// SPDX-License-Identifier: Apache-2.0
// render --format wikitext: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toWikitext } from '../wikitext.js';

export const writer = {
  order: 80,
  format: {
    name: 'wikitext', writer: '@portable-doc/text toWikitext', about: 'MediaWiki markup', key: 'wikitext', mcp: true, options: [], flags: [], write: (doc) => toWikitext(doc),
    label: 'Wikitext', file: ['wiki', 'text/x-wiki;charset=utf-8'],
  },
  registry: [
    // MediaWiki wikitext: <nowiki> runs and entities part words, never join them.
    { order: 60, name: 'wikitext', package: '@portable-doc/text', export: 'toWikitext', writes: 'wikitext', write: (blocks) => ({ output: toWikitext(blocks) }) },
  ],
};
