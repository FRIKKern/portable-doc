// SPDX-License-Identifier: Apache-2.0
// render --format bbcode: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toBBCode } from '../bbcode.js';

export const writer = {
  order: 180,
  format: {
    // Not a playground tab yet. MCP writes the default flavour, phpBB's.
    name: 'bbcode', writer: '@portable-doc/text toBBCode', about: 'BBCode for phpBB, vBulletin, Steam and game forums', key: 'bbcode', ending: 'txt', mcp: true, options: [], flags: ['--bbcode-flavor'],
    write: (doc, o = {}) => toBBCode(doc, { flavor: o.bbcodeFlavor ?? 'phpbb' }),
  },
  registry: [
    // BBCode for forums, phpBB's flavour: a zero-width space after an escaped [ parts no word.
    { order: 160, name: 'BBCode', package: '@portable-doc/text', export: 'toBBCode', writes: 'bbcode', write: (blocks) => ({ output: toBBCode(blocks) }) },
  ],
};
