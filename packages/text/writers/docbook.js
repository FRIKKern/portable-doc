// SPDX-License-Identifier: Apache-2.0
// render --format docbook: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDocBook } from '../docbook.js';

export const writer = {
  order: 120,
  format: {
    // Not a playground tab yet, so its row is here rather than in text-formats.js.
    name: 'docbook', writer: '@portable-doc/text toDocBook', about: 'a DocBook 5 article for DocBook XSL, Oxygen and publishing pipelines', key: 'docbook', ending: 'xml', mcp: true, options: [], flags: [],
    write: (doc) => toDocBook(doc),
  },
  registry: [
    // A DocBook 5 article: XML, its words read from the whole output as Confluence's are; the escape and
    // callout tests read its text through docbookText (scripts/lib/writers.mjs).
    { order: 100, name: 'DocBook', package: '@portable-doc/text', export: 'toDocBook', writes: 'docbook', write: (blocks) => ({ output: toDocBook(blocks) }) },
  ],
};
