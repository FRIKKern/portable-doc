// SPDX-License-Identifier: Apache-2.0
// A Jupyter notebook; convert names it --from ipynb. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { readNotebook } from '../notebook-read.js';

export const format = {
  order: 30,
  id: 'notebook',
  from: 'ipynb',
  name: 'Jupyter notebook',
  ends: ['ipynb'],
  text: true,
  browser: true,
  read: (text, { images, allCells } = {}) => readNotebook(text, { images, allCells }),
};
