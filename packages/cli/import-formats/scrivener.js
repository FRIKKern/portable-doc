// SPDX-License-Identifier: Apache-2.0
// A Scrivener project folder. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 360,
  id: 'scrivener',
  name: 'Scrivener project (.scriv)',
  ends: [],
  folder: true,
  module: 'scrivener-import.js',
  is: 'isScrivener',
  run: 'runScrivener',
  owns: { flags: ['research'], said: '--research goes with a Scrivener .scriv project' },
};
