// SPDX-License-Identifier: Apache-2.0
// `portable-doc unlock`: clear what lock set, locked: true and its meta.locks reason (lock.js).

import { change } from './lock.js';

export const order = 8.87;
export const synopsis = '<file>#<anchor or /blocks/n> [--section]';
export const summary = 'clear the lock and its reason from a block or a whole section';
export const usage = `Usage: portable-doc unlock <file>#<anchor | id | /blocks/n> [--section]

Clears locked: true from the block named by its #anchor, its id or its block path (also given
apart, as <file> <anchor>), and the reason lock kept for it in the doc's meta.locks.
  --section  unlock the heading and every block of its section, up to the next heading as high
Exit: 0 unlocked, 2 usage error, unreadable file, bad JSON, not a doc, a block the doc has not
(naming the closest), or a file it cannot write.`;

export const flags = { '--section': 'section' };

export const run = (args, io) => change(args, io, false);

export const readme = `## Unlock

\`\`\`console
$ npx portable-doc unlock guide.json#install --section
guide.json: unlocked install, 2 blocks
\`\`\`

Clears what \`lock\` set: \`locked: true\` on the named block, or with
\`--section\` on the heading and every block of its section, and each reason
\`meta.locks\` kept for them. The doc is written back as \`format\` writes it.`;
