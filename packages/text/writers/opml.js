// SPDX-License-Identifier: Apache-2.0
// render --format opml: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toOpml } from '../opml.js';

export const writer = {
  order: 130,
  format: {
    // For outliners: headings, lists, notes, links and checked items as nested outlines.
    name: 'opml', writer: '@portable-doc/text toOpml', about: 'an OPML outline for Workflowy, Dynalist, OmniOutliner and other outliners', key: 'opml', ending: 'opml', mcp: true, options: [], flags: [],
    write: (doc) => toOpml(doc),
  },
  registry: [
    // An OPML outline: XML whose words are its outlines' text and _note attributes; the escape, footnote,
    // title and callout tests read them through opmlText (scripts/lib/writers.mjs).
    { order: 110, name: 'OPML', package: '@portable-doc/text', export: 'toOpml', writes: 'opml', write: (blocks) => ({ output: toOpml(blocks) }) },
  ],
};
