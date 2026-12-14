// SPDX-License-Identifier: Apache-2.0
// A Gemini gemtext page. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromGemtext } from '../gemtext-import.js';

export const format = {
  order: 230,
  id: 'gemtext',
  name: 'Gemini gemtext page',
  ends: ['gmi', 'gemini'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromGemtext(text, limits),
};
