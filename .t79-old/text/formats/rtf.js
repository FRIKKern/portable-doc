// SPDX-License-Identifier: Apache-2.0
// An RTF document. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromRtf } from '../rtf-import.js';

export const format = {
  order: 190,
  id: 'rtf',
  name: 'RTF document',
  ends: ['rtf'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromRtf(text, limits),
};
