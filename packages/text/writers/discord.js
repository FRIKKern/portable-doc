// SPDX-License-Identifier: Apache-2.0
// render --format discord: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toChatMessages } from '../chat.js';
import { json } from '../format-kit.js';

export const writer = {
  order: 280,
  format: {
    name: 'discord', writer: '@portable-doc/text toChatMessages', about: 'Discord Markdown chat messages, each under 2000 characters, as a JSON list', key: 'messages', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toChatMessages(doc, { flavor: 'discord' }), print: json,
  },
  registry: [
    { order: 220, name: 'Discord messages', package: '@portable-doc/text', export: 'toChatMessages', writes: 'discord', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }) },
  ],
};
