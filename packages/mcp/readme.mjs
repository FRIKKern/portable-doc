// SPDX-License-Identifier: Apache-2.0
// Writes the tool part of README.md, between the tools markers, from tools/*.js: the picture of
// what each tool calls (its flow) and the table of what it takes and gives (its readme row); and
// the table of tool error codes, between the error-codes markers, from tool-kit.js's ERROR_CODES.
// `node packages/mcp/readme.mjs` writes it. A pull request that adds a tool file need not run
// it: the housekeeping job runs it on main, and readme.test.mjs only fails when the README
// lists a tool that has no file, or lists one other than its file says.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTools } from './tools.js';
import { ERROR_CODES } from './tool-kit.js';

export const FILE = new URL('README.md', import.meta.url);
export const START = '<!-- tools:start -->';
export const END = '<!-- tools:end -->';
const NOTE = '<!-- Built from tools/*.js by `node packages/mcp/readme.mjs`; the housekeeping job keeps it current on main. -->';
const INDENT = ' '.repeat(24);
export const ERRORS_START = '<!-- error-codes:start -->';
export const ERRORS_END = '<!-- error-codes:end -->';
const ERRORS_NOTE = '<!-- Built from ERROR_CODES in tool-kit.js by `node packages/mcp/readme.mjs`. -->';

/** The tool block for `tools`, markers included. */
export function block(tools) {
  const flows = tools.map((t) => `${INDENT}${t.name.padEnd(10)} ─► ${t.flow}`);
  return [START, NOTE, '', '```', 'MCP client ──stdio──► portable-doc-mcp', ...flows, '```', '', '| Tool | Takes | Gives |', '|---|---|---|', ...tools.map((t) => t.readme), END].join('\n');
}

/** The tool error code block, markers included: one row per ERROR_CODES entry, in its order. */
export function errorBlock(codes = ERROR_CODES) {
  return [ERRORS_START, ERRORS_NOTE, '', '| `code` | When |', '|---|---|', ...Object.entries(codes).map(([code, when]) => `| \`${code}\` | ${when} |`), '', ERRORS_END].join('\n');
}

/** README.md's text split around its tool block, or the block between `start` and `end`: { before, inside, after }. */
export function parts(text, start = START, end = END) {
  const count = (marker) => text.split(marker).length - 1;
  if (count(start) !== 1 || count(end) !== 1 || text.indexOf(start) > text.indexOf(end)) throw new Error(`README.md needs one ${start} and, after it, one ${end}`);
  const a = text.indexOf(start);
  const z = text.indexOf(end) + end.length;
  return { before: text.slice(0, a), inside: text.slice(a, z), after: text.slice(z) };
}

/** The tool names a tool block's table lists, in order. */
export const listed = (inside) => [...inside.matchAll(/^\| `([a-z][a-z0-9_]*)` \|/gm)].map((m) => m[1]);

/** README.md as the generator writes it today. */
export async function readme(text = fs.readFileSync(FILE, 'utf8')) {
  const { before, after } = parts(text);
  const errors = parts(before + block(await loadTools()) + after, ERRORS_START, ERRORS_END);
  return errors.before + errorBlock() + errors.after;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  fs.writeFileSync(FILE, await readme());
  console.log('wrote packages/mcp/README.md');
}
