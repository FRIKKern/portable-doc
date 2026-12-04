// SPDX-License-Identifier: Apache-2.0
// render --format docx: one row of the render formats (formats.js). This file is the whole of it.
import { toDocx } from '../docx.js';

export const writer = {
  order: 230,
  format: {
    // With no base folder nothing is read: a local image is its alt text, named in notes.
    name: 'docx', writer: '@portable-doc/cli toDocx', about: 'a Word file', key: 'docx', ending: 'docx', binary: true, mcp: true, options: ['omit_types'], flags: [],
    write: (doc, o = {}) => toDocx(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
};
