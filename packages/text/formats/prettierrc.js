// SPDX-License-Identifier: Apache-2.0
// A Prettier config (.prettierrc, .prettierrc.json) as a formatting style doc, read as text: Prettier never runs
// and no plugin is loaded. A .json file only by its root, so it never takes a doc, a package.json or another
// export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPrettierrc, prettierrcRoot } from '../prettierrc-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 495,
  id: 'prettierrc',
  name: 'Prettier config',
  // Its own ending first, which a file named .prettierrc has and convert --from prettierrc names its input by; a .json file only by its root.
  ends: ['prettierrc', 'json'],
  root: prettierrcRoot,
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => {
    const file = (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined;
    return fromPrettierrc(text, limits, { title: file, name: file });
  }),
  help: `A Prettier config (.prettierrc, or a .json holding two or more of printWidth, tabWidth, useTabs, semi, singleQuote
and trailingComma; convert --from prettierrc) imports as a formatting style doc titled by its file name, read as
JSON with comments and trailing commas allowed. An Options table gives each option as code, its value and what it
means in words ("lines up to 100 characters", "no semicolons", "single quotes"), an option left at Prettier's
default marked as the default; Plugins are a list, named only; each of the Overrides is a heading of its files, a
line of its excludeFiles and its own options table. Passwords, tokens and keys show as (hidden) where a name, an
address or their shape tells them. Prettier never runs and no plugin is loaded: a config that is code
(.prettierrc.js, .cjs) or YAML is refused with a notice.`,
  sample: '{\n  // House style.\n  "printWidth": 100,\n  "semi": false,\n  "singleQuote": true,\n  "trailingComma": "all",\n  "overrides": [{ "files": "*.md", "options": { "proseWrap": "always" } }],\n}\n',
};
