// SPDX-License-Identifier: Apache-2.0
// A PowerPoint deck. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 310,
  id: 'pptx',
  name: 'PowerPoint deck',
  ends: ['pptx'],
  module: 'pptx-import.js',
  is: 'isPptx',
  run: 'runPptx',
  owns: { flags: ['hidden'], said: '--hidden goes with a PowerPoint .pptx deck' },
};
