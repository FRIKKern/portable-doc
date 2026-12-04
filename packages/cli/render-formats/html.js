// SPDX-License-Identifier: Apache-2.0
// render --format html: one row of the render formats (formats.js). This file is the whole of it.

export const writer = {
  order: 10,
  format: {
    name: 'html', writer: '@portable-doc/react renderPortableDocument', about: "the reader's HTML", key: 'html', ending: 'html', mcp: true, options: ['standalone'],
    flags: ['--standalone', '--template', '--social', '--base-url', '--heading-ids', '--wikilinks'],
    write: null, print: (html) => `<div class="bp-paper-surface">${html}</div>\n`,
  },
};
