// SPDX-License-Identifier: Apache-2.0
// A portable-doc bundle. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 460,
  id: 'bundle',
  name: 'portable-doc bundle (.pdoc.zip)',
  ends: ['zip'],
  module: 'bundle-import.js',
  is: 'isBundle',
  run: 'runBundle',
  help: `A portable-doc bundle (.pdoc.zip, as bundle packs it) imports too, -o a folder: its doc is written under
its own name and every file it uses at its path beside it. Each entry is checked against the sha256 manifest.json
lists, and an entry named with a .. part or an absolute path is refused before anything is written.`,
};
