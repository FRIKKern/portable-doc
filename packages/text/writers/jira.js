// SPDX-License-Identifier: Apache-2.0
// render --format jira: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toJira } from '../jira.js';

export const writer = {
  order: 140,
  format: {
    // Not a playground tab yet.
    name: 'jira', writer: '@portable-doc/text toJira', about: 'Jira wiki markup to paste into an issue or a comment', key: 'jira', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toJira(doc),
  },
  registry: [
    // Jira wiki markup: its backslash escapes and character references part words, never join them.
    { order: 120, name: 'Jira', package: '@portable-doc/text', export: 'toJira', writes: 'jira', write: (blocks) => ({ output: toJira(blocks) }) },
  ],
};
