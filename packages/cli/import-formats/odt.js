// SPDX-License-Identifier: Apache-2.0
// An OpenDocument text file. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 290,
  id: 'odt',
  name: 'OpenDocument text',
  ends: ['odt'],
  module: 'odt-import.js',
  is: 'isOdt',
  run: 'runOdt',
};
