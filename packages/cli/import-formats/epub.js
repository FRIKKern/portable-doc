// SPDX-License-Identifier: Apache-2.0
// An EPUB book. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 270,
  id: 'epub',
  name: 'EPUB book',
  ends: ['epub'],
  module: 'epub-import.js',
  is: 'isEpub',
  run: 'runEpub',
  owns: { flags: ['split'], said: '--split goes with an EPUB book' },
};
