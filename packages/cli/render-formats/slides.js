// SPDX-License-Identifier: Apache-2.0
// render --format slides: one row of the render formats (formats.js). This file is the whole of it.

export const writer = {
  order: 300,
  format: {
    // A whole page, written by commands/render.js through slides.js; not in MCP yet.
    name: 'slides', writer: '@portable-doc/cli deck', about: 'one offline HTML page, a slide per top-level section, keys to move and a slide per printed page', key: 'html', ending: 'html', mcp: false, options: [], flags: ['--heading-level'], write: null,
  },
};
