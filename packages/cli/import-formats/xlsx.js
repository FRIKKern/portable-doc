// SPDX-License-Identifier: Apache-2.0
// An Excel workbook. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 300,
  id: 'xlsx',
  name: 'Excel workbook',
  ends: ['xlsx'],
  module: 'xlsx-import.js',
  is: 'isXlsx',
  run: 'runXlsx',
  owns: { flags: ['sheet', 'allSheets', 'noHead'], said: '--sheet, --all-sheets and --no-head go with an Excel .xlsx workbook' },
};
