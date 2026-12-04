// SPDX-License-Identifier: Apache-2.0
// render --format org: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toOrg } from '../org.js';

export const writer = {
  order: 100,
  format: {
    name: 'org', writer: '@portable-doc/text toOrg', about: 'an Emacs Org file', key: 'org', mcp: true, options: [], flags: [], write: (doc) => toOrg(doc),
    label: 'Org', file: ['org', 'text/org;charset=utf-8'],
  },
  registry: [
    // An Emacs Org file: its zero-width spaces part markup from words, never a word.
    { order: 80, name: 'Org', package: '@portable-doc/text', export: 'toOrg', writes: 'org', write: (blocks) => ({ output: toOrg(blocks) }) },
  ],
};
