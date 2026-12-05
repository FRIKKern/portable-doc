// SPDX-License-Identifier: Apache-2.0
// `portable-doc unlock`: take a lock set by lock off a block or a heading's section, with its reason in meta.locks.

import { lockRun } from './lock.js';

export const order = 7.761;
export const synopsis = '<file>#<block> [--section]';
export const summary = "unlock a block, or a heading's whole section, locked by lock, and drop its kept reason";
export const usage = `Usage: portable-doc unlock <file>#<block> [--section]

Takes locked off one block, named as lock names it (a heading's #anchor or id, any block's id,
or a block path such as /blocks/4), and drops its reason from meta.locks. The doc is rewritten
laid out as format lays it out; a block not locked is left as it is.
  --section   unlock the heading and every block of its section, up to the next heading as high
Exit: 0 unlocked or nothing to unlock, 1 the doc would not validate unlocked (nothing written),
2 usage error, unreadable file, bad JSON, not a doc, a block or section the doc has not (naming the
closest), a doc whose repeated key or inexact number a rewrite would change, or a file that cannot be written.`;

export const flags = { '--section': 'section' };

export const run = (args, io) => lockRun(args, io, 'unlock');

export const readme = `## Unlock

\`\`\`console
$ npx portable-doc unlock guide.json#install
guide.json: nothing to unlock, 1 block at install not locked
\`\`\`

\`unlock\` takes \`locked\` off a block that \`lock\` locked, named the same way, or
with \`--section\` off the heading and every block of its section, and drops its
reason from \`meta.locks\`. A block not locked is left as it is.`;
