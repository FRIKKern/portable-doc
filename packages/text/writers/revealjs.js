// SPDX-License-Identifier: Apache-2.0
// render --format revealjs: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRevealJs } from '../revealjs.js';

export const writer = {
  order: 220,
  format: {
    // Not a playground tab yet. MCP writes the <div class="slides"> fragment; nothing is fetched.
    name: 'revealjs', writer: '@portable-doc/text toRevealJs', about: 'reveal.js slides, a section per top-level section and vertical slides for subsections, with speaker notes', key: 'html', ending: 'html', mcp: true, options: [], flags: ['--standalone', '--fragments'],
    write: (doc, o = {}) => toRevealJs(doc, { standalone: o.standalone === true, fragments: o.fragments === true }),
  },
  registry: [
    // reveal.js slides: the MJML writer's HTML in <section>s, its words read as an HTML writer's are.
    { order: 200, name: 'reveal.js', package: '@portable-doc/text', export: 'toRevealJs', writes: 'revealjs', write: (blocks) => ({ output: toRevealJs(blocks) }) },
  ],
};
