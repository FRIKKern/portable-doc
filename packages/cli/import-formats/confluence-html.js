// SPDX-License-Identifier: Apache-2.0
// A Confluence space HTML export folder. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 440,
  id: 'confluence-html',
  name: 'Confluence space HTML export folder',
  ends: [],
  folder: true,
  module: 'confluence-html-import.js',
  is: 'isConfluenceHtml',
  run: 'runConfluenceHtml',
};
