// SPDX-License-Identifier: Apache-2.0
// A day of a Slack channel export (<channel>/<YYYY-MM-DD>.json): a .json file only when it is an array of message objects with a ts, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromSlackExport } from '../slack-import.js';

// The first 4 kB of a JSON array whose first object holds a message's type and a ts.
const SLACK = (text) => /^\uFEFF?\s*\[\s*\{/.test(text) && /"type"\s*:\s*"message"/.test(text.slice(0, 4096)) && /"ts"\s*:\s*"\d+(?:\.\d+)?"/.test(text.slice(0, 4096));

export const format = {
  order: 245,
  id: 'slack',
  name: 'Slack channel export',
  // Its own ending first, which convert --from slack names its input by; a .json file only by its root.
  ends: ['slack', 'json'],
  root: (text, end) => end === 'slack' || SLACK(text),
  browser: true,
  read: (text, { name, thread, limits } = {}) => fromSlackExport(text, { name, thread, limits }),
  help: `A Slack channel export's day (<channel>/<date>.json, an array of messages; convert --from slack) imports too: each
message in time order led by its author and UTC time, its mrkdwn read, a thread's replies quoted under it (--thread
<ts> keeps one thread); files as links to their page by name, never fetched; attachments as callouts; bot messages
and joins or leaves left out with a notice.`,
  sample: '[{"type": "message", "user": "U1", "ts": "1712345678.000100", "text": "Pack *water* before <https://example.com|noon>.", "user_profile": {"real_name": "Ana"}}]',
};
