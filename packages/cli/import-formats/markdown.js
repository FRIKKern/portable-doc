// SPDX-License-Identifier: Apache-2.0
// A Markdown note (GFM), or a Logseq or Roam page. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { markdownDoc } from '../import-kit.js';

export const format = {
  order: 10,
  id: 'markdown',
  name: 'Markdown (GFM)',
  ends: ['md', 'markdown'],
  text: true,
  browser: true,
  read: (text, { outliner, limits } = {}) => markdownDoc(text, { outliner, limits }),
};
