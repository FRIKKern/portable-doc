// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp`: a language server over stdio, so any editor with an LSP client shows
// validate errors and lint warnings at their blocks as a doc is typed, offers lint fixes, completes
// block types and fields, and outlines the headings (see ../lsp-core.js).

import fs from 'node:fs';
import { server } from '../lsp-core.js';
import { UsageError, parseArgs } from '../shared.js';

export const order = 8.9;
export const synopsis = '[--stdio]';
export const summary = 'a language server: validate and lint problems, fixes, completion and an outline in any editor';
export const usage = `Usage: portable-doc lsp [--stdio]

A Language Server Protocol server on stdin and stdout, for an editor's LSP client.
Each open .json doc gets diagnostics as it is typed: bad JSON at its line and column,
every validate error as an Error and every lint problem as a Warning (with portable-doc.json's
lint choices, found from the doc's folder), each at the block it names, its code the reason
code or rule. A file that is not a doc gets none; closing a doc clears them. Hover on a
block's "type" value shows that type's fields, as portable-doc types <type> prints them.
Code actions: a quick fix for each heading-jump, empty-paragraph and terms problem, as lint --fix
makes it (the block rewritten as format lays it out), a type guessed from a typeless block's
fields, and one fix-all for the doc. Completion: in a "type" value every block type and alias
with its tier; at a key of a block, the fields its type has and it lacks, required first.
The outline (document symbols): the headings, each under the one above it of a lower level.
  --stdio    talk over stdin and stdout, the only way; accepted because LSP clients pass it
Exit: 0 after shutdown then exit, 1 on exit without shutdown or when stdin ends first, 2 usage error.`;

const flags = { '--stdio': 'stdio' };
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export async function run(args, io) {
  const { files } = parseArgs(flags, args);
  if (files.length) throw new UsageError('lsp takes no file; the editor sends the docs');
  const input = io.stdinStream ?? process.stdin;
  const lsp = server((text) => io.stdout(text), VERSION);
  const onData = (chunk) => lsp.receive(chunk);
  input.on('data', onData);
  input.once('end', lsp.end);
  const code = await lsp.done;
  input.off('data', onData);
  input.off('end', lsp.end);
  input.pause();
  input.destroy?.();
  return code;
}

export const readme = `## Lsp

\`\`\`lua
vim.lsp.start({ name = 'portable-doc', cmd = { 'npx', 'portable-doc', 'lsp', '--stdio' } })
\`\`\`

A language server for any editor with an LSP client (Neovim, Helix, Zed, Sublime
Text, VS Code with a generic client): start \`portable-doc lsp\` and it talks
Language Server Protocol on stdin and stdout. Each open \`.json\` doc gets
diagnostics as it is typed, without a save: bad JSON at its line and column,
every \`validate\` error as an Error and every \`lint\` problem as a Warning, each
at the line of the block it names, its code the reason code or the rule.
\`portable-doc.json\` above the doc sets the lint rules as it does for \`lint\`.
A \`.json\` file that is not a doc (no blocks, such as \`package.json\`) gets
none, and closing a doc clears them. Hover on a block's \`"type"\` value shows
that type's fields, as \`portable-doc types <type>\` prints them.

Code actions fix what \`lint --fix\` fixes: a quick fix on a \`heading-jump\`,
\`empty-paragraph\` or \`terms\` problem rewrites that block as \`format\` lays it
out (or takes the empty paragraph out), a block with no type gets the type
the MCP \`validate\` tool's explain guesses from its fields, and one \`source.fixAll\` action
fixes the whole doc. Completion in a block's \`"type"\` value lists every block
type and alias with its tier; at a key of a block it lists the fields its type
has and the block lacks, required ones first, as \`portable-doc types <type>\`
shows them. The outline (document symbols) is the doc's headings, each under
the nearest heading above it of a lower level, at its block. \`--stdio\` is
accepted, as clients pass it. Exit 0 after \`shutdown\` then \`exit\`; 1 on an
\`exit\` without \`shutdown\`, or when stdin ends first.`;
