// SPDX-License-Identifier: Apache-2.0
// A legacy ESLint .eslintrc.json: a .json file only when its top holds a rules object and an extends or
// plugins key, so it never takes a doc, a package.json or another export's JSON. One row of portable-doc
// import's table (packages/cli/import-formats.js): this file is the whole of it.
import { eslintrcRoot, fromEslintrc } from '../eslintrc-import.js';

export const format = {
  order: 490,
  id: 'eslintrc',
  name: 'ESLint .eslintrc.json',
  // Its own ending first (a bare .eslintrc, and convert --from eslintrc); a .json file only by its root.
  ends: ['eslintrc', 'json'],
  root: (text, end) => end === 'eslintrc' || eslintrcRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromEslintrc(text, limits, { name }),
  help: `A legacy ESLint .eslintrc.json (a .json whose top has a rules object and extends or plugins; comments and
trailing commas allowed; convert --from eslintrc) imports as a lint rules doc: the file's name as the title, root,
parser, ecmaVersion and sourceType as facts; Extends and Plugins as lists; Rules as a table sorted by rule, each rule
as code (a core rule linked to its page), its level as off, warn or error (0, 1 and 2 too) and its options as code;
Overrides as a heading each, its files and excludedFiles globs, with its own rules table; env as a list, globals as
a table of readonly or writable, and ignorePatterns as a list. ESLint never runs and no extended config or plugin is
loaded; an .eslintrc.js is code and is refused.`,
  sample: '{\n  // Lint rules for the app.\n  "root": true,\n  "extends": ["eslint:recommended"],\n  "plugins": ["import"],\n  "rules": {"semi": ["error", "always"], "no-console": 1, "import/no-cycle": "warn",},\n  "env": {"browser": true}\n}',
};
