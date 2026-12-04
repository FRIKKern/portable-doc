// SPDX-License-Identifier: Apache-2.0
// An MDX file. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { markdownDoc } from '../import-kit.js';

export const format = {
  order: 60,
  id: 'mdx',
  name: 'MDX',
  ends: ['mdx'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => markdownDoc(text, { mdx: true, limits }),
};
