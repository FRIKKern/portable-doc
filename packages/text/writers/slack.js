// SPDX-License-Identifier: Apache-2.0
// render --format slack: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toChatMessages } from '../chat.js';
import { json } from '../format-kit.js';

export const writer = {
  order: 270,
  format: {
    name: 'slack', writer: '@portable-doc/text toChatMessages', about: 'Slack mrkdwn chat messages, each under 4000 characters, as a JSON list', key: 'messages', ending: 'json', mcp: true, options: [], flags: [],
    write: (doc) => toChatMessages(doc, { flavor: 'slack' }), print: json,
  },
  registry: [
    // The messages a doc posts as, in Slack's mrkdwn and Discord's Markdown, read as one text with a
    // blank line between messages: a message's cut falls between words, never inside one.
    { order: 210, name: 'Slack messages', package: '@portable-doc/text', export: 'toChatMessages', writes: 'slack', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n\n') }) },
  ],
};
