// SPDX-License-Identifier: Apache-2.0
// render --format confluence: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toConfluence } from '../confluence.js';

export const writer = {
  order: 60,
  format: {
    name: 'confluence', writer: '@portable-doc/text toConfluence', about: 'Confluence storage format', key: 'confluence', mcp: true, options: ['omit_types'], flags: [], write: (doc) => toConfluence(doc),
    label: 'Confluence', file: ['xml', 'application/xml;charset=utf-8'],
  },
  registry: [
    // Confluence storage format is XML: its words are read from the whole output, a code macro's CDATA too.
    { order: 40, name: 'Confluence', package: '@portable-doc/text', export: 'toConfluence', writes: 'xml', write: (blocks) => ({ output: toConfluence(blocks) }) },
  ],
};
