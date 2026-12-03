// SPDX-License-Identifier: Apache-2.0
// Writes commands/manifest.json, each command's name, order, synopsis and summary, from
// commands/*.js, so the usage and the dispatch load no command file (see registry.js).
// `node packages/cli/manifest.mjs` writes it; registry.test.mjs fails when it differs.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MANIFEST, loadCommands, manifestOf, manifestText } from './registry.js';

const FILE = new URL(`commands/${MANIFEST}`, import.meta.url);

/** commands/manifest.json as the generator writes it today. */
export const manifest = async () => manifestText(manifestOf(await loadCommands()));

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  fs.writeFileSync(FILE, await manifest());
  console.log(`wrote packages/cli/commands/${MANIFEST}`);
}
