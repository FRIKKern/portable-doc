// SPDX-License-Identifier: Apache-2.0
// A Google Keep export folder. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 400,
  id: 'keep',
  name: 'Google Keep export folder',
  ends: [],
  folder: true,
  module: 'keep-import.js',
  is: 'isKeep',
  run: 'runKeep',
};
