// SPDX-License-Identifier: Apache-2.0
// A Notion export folder; import's folder walk reads it (import-notion.js), so it has no module of its own. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 430,
  id: 'notion',
  name: 'Notion export folder',
  ends: [],
  folder: true,
};
