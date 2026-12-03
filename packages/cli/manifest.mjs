// SPDX-License-Identifier: Apache-2.0
// Writes commands/manifest.json from commands/*.js: each command's name, order, synopsis and
// summary, which the bin lists without loading any command (see registry.js).
// `node packages/cli/manifest.mjs` writes it; registry.test.mjs fails when it differs.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { manifestText } from './registry.js';

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  fs.writeFileSync(new URL('commands/manifest.json', import.meta.url), await manifestText());
  console.log('wrote packages/cli/commands/manifest.json');
}
