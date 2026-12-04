// SPDX-License-Identifier: Apache-2.0
// A Zettelkasten folder. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 410,
  id: 'zettel',
  name: 'Zettelkasten folder',
  ends: [],
  folder: true,
  module: 'zettel-import.js',
  is: 'isZettel',
  run: 'runZettel',
  owns: { flags: ['keepIds', 'keepWikilinks'], said: '--keep-ids and --keep-wikilinks go with a Zettelkasten folder' },
};
