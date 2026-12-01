// SPDX-License-Identifier: Apache-2.0
// The two plain outputs of `portable-doc codes`: one code's example doc alone, as JSON to pipe
// into validate or explain, and the list as a Markdown table to paste into a wiki or a PR comment.

import { jsonText } from './shared.js';

/** A code's example doc as JSON, from codeDetail; nothing else, so it pipes. */
export const exampleText = (detail) => jsonText(detail.example.doc);

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

/** listCodes() as a Markdown table, each code linked to its section on the docs site's codes page. */
export function markdownTable({ codes }) {
  const rows = codes.map((c) => `| [\`${c.code}\`](codes.html#${encodeURIComponent(c.code)}) | ${cell(c.meaning)} |`);
  return ['| code | refused when |', '|---|---|', ...rows, ''].join('\n');
}
