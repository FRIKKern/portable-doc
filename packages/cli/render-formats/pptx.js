// SPDX-License-Identifier: Apache-2.0
// render --format pptx: one row of the render formats (formats.js). This file is the whole of it.
import { toPptx } from '../pptx.js';

export const writer = {
  order: 310,
  format: {
    // The slides cut as a PowerPoint file; not in MCP yet. With no base folder nothing is read: a local image is its alt text.
    name: 'pptx', writer: '@portable-doc/cli toPptx', about: 'a PowerPoint deck, a slide per top-level section as slides cuts them, for PowerPoint and Keynote', key: 'pptx', ending: 'pptx', binary: true, mcp: false, options: [], flags: [],
    write: (doc, o = {}) => toPptx(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
};
