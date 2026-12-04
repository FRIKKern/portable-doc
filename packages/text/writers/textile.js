// SPDX-License-Identifier: Apache-2.0
// render --format textile: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTextile } from '../textile.js';

export const writer = {
  order: 170,
  format: {
    // Not a playground tab yet.
    name: 'textile', writer: '@portable-doc/text toTextile', about: 'Textile for Redmine issues and wikis and other Textile wikis', key: 'textile', ending: 'textile', mcp: true, options: [], flags: [],
    write: (doc) => toTextile(doc),
  },
  registry: [
    // Textile for Redmine: its character references part words, never join them.
    { order: 150, name: 'Textile', package: '@portable-doc/text', export: 'toTextile', writes: 'textile', write: (blocks) => ({ output: toTextile(blocks) }) },
  ],
};
