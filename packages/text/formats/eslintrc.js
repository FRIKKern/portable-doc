// SPDX-License-Identifier: Apache-2.0
// A legacy ESLint config (.eslintrc, .eslintrc.json) as a lint rules doc, read as text: ESLint never runs and no
// extended config or plugin is loaded. A .json file only by its root, so it never takes a doc, a package.json or
// another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { eslintrcRoot, fromEslintrc } from '../eslintrc-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 496,
  id: 'eslintrc',
  name: 'ESLint config',
  // Its own ending first, which a file named .eslintrc has and convert --from eslintrc names its input by; a generic .json file only by its root; exact legacy ESLint filenames route here so rules-only .eslintrc.json imports and JS/YAML configs emit eslintrc_refused.
  ends: ['eslintrc', 'json'],
  names: ['.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.mjs', '.eslintrc.yaml', '.eslintrc.yml'],
  root: eslintrcRoot,
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => {
    const file = (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined;
    return fromEslintrc(text, limits, { title: file, name: file });
  }),
  help: `A legacy ESLint config (.eslintrc, or a .json whose root has a rules object and extends or plugins; convert --from
eslintrc) imports as a lint rules doc titled by its file name, read as JSON with comments and trailing commas
allowed. root and parser are facts; Extends and Plugins are lists, named only; Rules is a table sorted by rule,
each rule as code (a core rule linked to its page), its level as off, warn or error (0, 1 and 2 too) and its
options as code; each of the Overrides is a heading of its files, a line of its excludedFiles and its own rules
table; env is a list, globals a table of readonly or writable, ignorePatterns a list. Passwords, tokens and keys
show as (hidden) where a name, an address or their shape tells them. ESLint never runs and nothing it names is
read: a config that is code (.eslintrc.js, .cjs) or YAML is refused with a notice.`,
  sample: '{\n  // House rules.\n  "root": true,\n  "extends": ["eslint:recommended"],\n  "rules": {\n    "semi": ["error", "always"],\n    "no-console": "warn",\n  },\n  "env": { "node": true },\n}\n',
};
