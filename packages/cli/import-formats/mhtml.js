// SPDX-License-Identifier: Apache-2.0
// An MHTML web archive. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 320,
  id: 'mhtml',
  name: 'MHTML web archive',
  ends: ['mhtml', 'mht'],
  module: 'mhtml-import.js',
  is: 'isMhtml',
  run: 'runMhtml',
};
