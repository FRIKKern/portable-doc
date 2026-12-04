// SPDX-License-Identifier: Apache-2.0
// render --format ipynb: one row of the render formats (formats.js). This file is the whole of it.
import { toIpynb } from '../notebook-export.js';

export const writer = {
  order: 250,
  format: { name: 'ipynb', writer: '@portable-doc/cli toIpynb', about: 'a Jupyter notebook', key: 'ipynb', ending: 'ipynb', mcp: true, options: [], flags: ['--language'], write: (doc, o = {}) => toIpynb(doc, { language: o.language }) },
};
