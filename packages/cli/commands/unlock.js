// SPDX-License-Identifier: Apache-2.0
// `portable-doc unlock`: take locked off a block, or off every block of a heading's section, named as
// lock names it, and drop their reasons from meta.locks (lock.js does the work).

import { change } from './lock.js';

export const order = 8.813;
export const synopsis = '<file#target> [--section]';
export const summary = 'take a lock off a block or a whole section, and its recorded reason';
export const usage = `Usage: portable-doc unlock <file>#<target> [--section]

Takes locked off the block <target> names, as lock names it: a heading's #anchor, any block's id,
or a block path such as /blocks/4; the target may also come as a second argument. Its entry in
meta.locks goes too. The doc is written back laid out as format lays it out.
  --section   the target is a top-level heading: unlock it and every block of its section
Exit: 0 unlocked, 2 usage error, unreadable file, bad JSON, not a doc, a target the doc has not
(naming the closest), or a file it cannot write.`;

export const flags = { '--section': 'section' };

export const run = (args, io) => change(args, io, false);

export const readme = `## Unlocking blocks

\`\`\`console
$ npx portable-doc unlock 'guide.json#install' --section
guide.json: unlocked 4 blocks at install
\`\`\`

\`unlock\` takes off what \`lock\` put on: \`locked\` on the block the target
names (a heading's \`#anchor\`, a block id or a block path), or with
\`--section\` on every block of that heading's section, and their entries in
\`meta.locks\`. A target the doc has not exits 2 and names the closest.`;
