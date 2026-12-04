// SPDX-License-Identifier: Apache-2.0
// An HTML page. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { htmlDoc } from '../import-kit.js';

export const format = {
  order: 20,
  id: 'html',
  name: 'HTML page',
  ends: ['html', 'htm'],
  text: true,
  browser: true,
  read: (text, { wholePage } = {}) => htmlDoc(text, { wholePage }),
};
