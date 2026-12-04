// SPDX-License-Identifier: Apache-2.0
// render --format odt: one row of the render formats (formats.js). This file is the whole of it.
import { toOdt } from '../odt.js';

export const writer = {
  order: 240,
  format: {
    // The OpenDocument schema, not the Word one; with no base folder nothing is read: a local image is its alt text.
    name: 'odt', writer: '@portable-doc/cli toOdt', about: 'an OpenDocument Text file for LibreOffice', key: 'odt', ending: 'odt', binary: true, mcp: true, options: [], flags: [],
    write: (doc, o = {}) => toOdt(doc, o.base === undefined ? { files: false } : { base: o.base }),
  },
};
