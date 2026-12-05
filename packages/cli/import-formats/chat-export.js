// SPDX-License-Identifier: Apache-2.0
// A ChatGPT or Claude conversation export (conversations.json); a .json file only when its root is an array of
// conversations with ChatGPT's mapping or Claude's chat_messages, so no doc or other export's JSON is taken. One
// row of portable-doc import's table (import-formats.js): this file is the whole of it.

export const format = {
  order: 248,
  id: 'chat-export',
  name: 'ChatGPT or Claude conversation export',
  ends: ['json'],
  // The first 4 kB decide, as import reads only that much before it picks: an array whose first object has the key.
  root: (text) => typeof text === 'string' && /^\uFEFF?\s*\[\s*\{/.test(text) && /"(?:mapping"\s*:\s*\{|chat_messages"\s*:\s*\[)/.test(text.slice(0, 4096)),
  module: 'chat-export-import.js',
  is: 'isChatExport',
  run: 'runChatExport',
  owns: { flags: ['conversation'], said: '--conversation goes with a ChatGPT or Claude conversation export (.json)' },
  help: `A ChatGPT or Claude conversation export (conversations.json) imports too, -o a folder: one doc per conversation,
<slug of its title>.json (-2, -3 for a clash), titled by it with its create time as meta.date. Each turn, in order, is a
section with no heading: its role in bold (You, Assistant, System, Tool), then its text read as Markdown, so a code
fence is a code block. A branching ChatGPT chat follows the parent chain of its latest branch; a cycle, or a chain
over 100,000 deep, stops with a notice. Attachments and images are listed by name, never read. --conversation <id or
title> imports that one alone. Nothing is fetched, and no file but the export is read.`,
};
