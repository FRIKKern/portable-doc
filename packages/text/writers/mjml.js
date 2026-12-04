// SPDX-License-Identifier: Apache-2.0
// render --format mjml: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMjml } from '../mjml.js';

export const writer = {
  order: 210,
  format: {
    // Not a playground tab yet. Nothing is fetched: an image keeps its address for the mail app to load.
    name: 'mjml', writer: '@portable-doc/text toMjml', about: 'MJML for newsletters, which mjml and email platforms compile to responsive email', key: 'mjml', ending: 'mjml', mcp: true, options: [], flags: [],
    write: (doc) => toMjml(doc),
  },
  registry: [
    // MJML for newsletters: HTML inside <mj-text>, its words read as an HTML writer's are, an address in an attribute.
    { order: 190, name: 'MJML', package: '@portable-doc/text', export: 'toMjml', writes: 'mjml', write: (blocks) => ({ output: toMjml(blocks) }) },
  ],
};
