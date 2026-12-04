// SPDX-License-Identifier: Apache-2.0
// A TextBundle or TextPack. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 350,
  id: 'textbundle',
  name: 'TextBundle or TextPack',
  ends: ['textbundle', 'textpack'],
  module: 'textbundle-import.js',
  is: 'isTextBundle',
  run: 'runTextBundle',
};
