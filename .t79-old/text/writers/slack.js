// SPDX-License-Identifier: Apache-2.0
// render --format slack: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { CHAT_LIMITS, toChatMessages } from '../chat.js';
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

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'Slack messages': {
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
      unread: 'no chat reader here: packages/text/chat.test.mjs pins its code (a fence, closed and reopened between messages, never cut)',
    },
    'code-tabs': {
      unread: "no chat reader here: Slack's mrkdwn turns a ``` in code into ʼʼʼ; packages/text/chat.test.mjs pins its code",
    },
    diagrams: {
      excused: [
        ['source', 'Slack messages writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid'],
      ],
    },
    embeds: {
      excused: [
        ['link', 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change'],
      ],
    },
    escape: {
      unread: 'mrkdwn has no escape for * _ ~ or `, so its words cannot be read back as written',
    },
    expandables: {
      // No bold in the format: the summary is the first line, the body after it.
      marks: { mark: /^[ \t]*(\S.*)$/m },
    },
    'eyebrow-badge': {
      drops: [
        ['tone', "a badge's colour: its tone is written as a word in its brackets, so no meaning rides on colour alone"],
        ['anchor', "a badge's placement: under the byline or in the flow, a layout a chat message has no place for"],
      ],
    },
    'link-words': {
      excused: [
        ['tel', 'the email and chat writers link only http, https and mailto (emailHref in email-html.js), as a mail or chat app may not dial: a tel: link is its words, and in MJML and reveal.js the address after them'],
        ['words in table', 'Slack and Discord have no tables: a table is a code block of aligned columns, where no link can be one'],
        ['words at the depth limit', "the chat writers stop an inline tree at validate's MAX_DEPTH, not MAX_VALUE_DEPTH, so a link at the depth limit is its bare address; scripts/depth-limit-writers.test.mjs leaves them out for the same cut"],
      ],
    },
    lists: {
      unread: 'no chat reader here: packages/text/chat.test.mjs pins its lists (• items, 1. numbered)',
    },
    marks: {
      excused: [
        ['code', `a code span longer than one message (${CHAT_LIMITS.slack} characters) is cut between messages, so no message holds both its backticks`, (run) => run.text.length > CHAT_LIMITS.slack],
      ],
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
        ['output', "Slack's mrkdwn has no fence longer than ```, so a ``` line in code is written ʼʼʼ (packages/text/chat.js), or it would end the fence"],
      ],
    },
    title: {
      unread: "chat messages post a doc's blocks in a channel, which has no title or language of a doc",
    },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
