// SPDX-License-Identifier: Apache-2.0
// Jira wiki markup. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromJira } from '../jira-import.js';

export const format = {
  order: 220,
  id: 'jira',
  name: 'Jira wiki markup',
  ends: ['jira'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromJira(text, limits),
};
