// SPDX-License-Identifier: Apache-2.0
// A GitHub or GitLab wiki clone. One row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 380,
  id: 'github-wiki',
  name: 'GitHub or GitLab wiki clone',
  ends: [],
  folder: true,
  module: 'github-wiki-import.js',
  is: 'isWiki',
  run: 'runWiki',
};
