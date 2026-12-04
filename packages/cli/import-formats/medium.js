// SPDX-License-Identifier: Apache-2.0
// A Medium export folder. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 420,
  id: 'medium',
  name: 'Medium export folder',
  ends: [],
  folder: true,
  module: 'medium-import.js',
  is: 'isMedium',
  run: 'runMedium',
  owns: { flags: ['drafts'], said: '--drafts goes with a Medium export folder' },
};
