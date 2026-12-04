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
    {
      order: 220, name: 'Discord messages', package: '@portable-doc/text', export: 'toChatMessages', writes: 'discord', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }),
      keeps: {
        anchors: {
          noAnchors: 'a chat message has no anchors inside it',
        },
        'block-ids': {
          noAnchors: 'a chat message has no anchors inside it',
        },
        callouts: {
          shows: 'label',
        },
        code: {
          unread: 'no chat reader here: packages/text/chat.test.mjs pins its code (a fence with its language, closed and reopened between messages, never cut)',
        },
        'code-tabs': {
          unread: 'no chat reader here: packages/text/chat.test.mjs pins its code (a fence, closed and reopened between messages, never cut)',
        },
        diagrams: {
          excused: [
            ['source', 'Discord messages writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
          ],
        },
        embeds: {
          excused: [
            ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
          ],
        },
        escape: {
          unread: 'no Discord Markdown reader here: packages/text/chat.test.mjs pins its escapes',
        },
        expandables: {
          marks: { mark: /^[ \t]*(\S.*)$/m },
        },
        lists: {
          unread: 'no chat reader here: packages/text/chat.test.mjs pins its lists (- items, 1. numbered)',
        },
        meta: {
          unread: "chat messages post a doc's blocks in a channel, which has no field for a doc's meta",
        },
        parse: {
          parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
        },
        spans: {
          excused: [
            ['words', "the chat writer's table reads no spans: a covered cell's words show"],
            ['spread', "the chat writer's table reads no spans: a covered cell's words show"],
          ],
        },
        steps: {
          form: null,
        },
        terminal: {
          excused: [
            ['output', "Discord's Markdown has no fence longer than ```, so a ``` line in code is written ʼʼʼ (packages/text/chat.js), or it would end the fence"],
          ],
        },
        title: {
          unread: "chat messages post a doc's blocks in a channel, which has no title or language of a doc",
        },
      },
    },
  ],
};
