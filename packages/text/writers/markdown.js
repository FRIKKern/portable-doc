// SPDX-License-Identifier: Apache-2.0
// render --format markdown: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { fromMarkdown } from '../heading-attrs.js';
import { toMarkdown } from '../index.js';

export const writer = {
  order: 20,
  format: {
    name: 'markdown', writer: '@portable-doc/text toMarkdown', about: 'Markdown', key: 'markdown', mcp: true, options: ['mode', 'links', 'heading_offset', 'omit_types', 'callouts'],
    flags: ['--links', '--images', '--front-matter', '--callouts', '--flavor', '--round-trip', '--wikilinks'], write: (doc) => toMarkdown(doc),
    label: 'Markdown', file: ['md', 'text/markdown;charset=utf-8'],
  },
  registry: [
    { order: 10, name: 'readable Markdown', package: '@portable-doc/text', export: 'toMarkdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks) }) },
    {
      order: 240,
      name: 'round-trip Markdown',
      package: '@portable-doc/text',
      export: 'toMarkdown',
      writes: 'markdown',
      // A portabledoc fence holds its blocks as JSON: what it writes is what reads back.
      write: (blocks) => {
        const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
        return { output: markdown, lost: lost.map((l) => l.path), readBack: fromMarkdown(markdown) };
      },
    },
  ],
};
