// SPDX-License-Identifier: Apache-2.0
// A Prettier config as a formatting style doc, read as text: Prettier never runs and no plugin is loaded. A .json
// file only when its top holds at least two of printWidth, tabWidth, useTabs, semi, singleQuote and trailingComma,
// so it never takes a doc, a package.json or another export's JSON. One row of portable-doc import's table
// (packages/cli/import-formats.js): this file is the whole of it.
import { fromPrettierrc, prettierRoot } from '../prettierrc-import.js';

export const format = {
  order: 271,
  id: 'prettierrc',
  name: 'Prettier config',
  // Its own ending first, which a file named .prettierrc has and convert --from prettierrc names its input by.
  ends: ['prettierrc', 'json'],
  root: (text, end) => end === 'prettierrc' || prettierRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromPrettierrc(text, limits, { name }),
  help: `A Prettier config (.prettierrc, or a .json whose top holds two of printWidth, tabWidth, useTabs, semi,
singleQuote and trailingComma; convert --from prettierrc) imports as a formatting style doc titled by its file
name, JSON with comments and trailing commas allowed. An Options table gives each option as code, its value and
what it means in words ("wrap lines at 100 characters", "no semicolons", "single quotes"), noting a value that is
Prettier 3's default; Plugins are listed as written, never loaded; each override is a heading of its files (and
excludeFiles) with its own options table. Prettier never runs. A .prettierrc.js, .cjs or other config written as
code, and a YAML .prettierrc, are refused with a notice.`,
  sample: '{\n  // Two-space indent, no semicolons.\n  "tabWidth": 2,\n  "semi": false,\n  "singleQuote": true,\n  "overrides": [{ "files": "*.md", "options": { "proseWrap": "always" } }],\n}\n',
};
