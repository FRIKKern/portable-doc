// SPDX-License-Identifier: Apache-2.0
// render --format slack-blocks: its row of the render formats (formats.js). This file is the whole of it.
import { toSlackBlocks } from '../slack-blocks.js';
import { json } from '../format-kit.js';

export const writer = {
  order: 260,
  format: {
    name: 'slack-blocks', writer: '@portable-doc/text toSlackBlocks', about: 'Slack Block Kit messages as JSON, for a bot to send; nothing is sent', key: 'slack_blocks', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toSlackBlocks(doc), print: json,
  },
};
