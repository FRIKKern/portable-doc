// SPDX-License-Identifier: Apache-2.0
// An Evernote export. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 330,
  id: 'enex',
  name: 'Evernote export',
  ends: ['enex'],
  module: 'enex-import.js',
  is: 'isEnex',
  run: 'runEnex',
};
