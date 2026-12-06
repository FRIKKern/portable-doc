// SPDX-License-Identifier: Apache-2.0
// A tsconfig.json or jsconfig.json (JSONC), read as text: a .json file only when its top keys are all
// tsconfig keys, one of them compilerOptions, extends or references, so it never takes a doc, a package.json
// or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file
// is the whole of it.
import { fromTsconfig, tsconfigRoot } from '../tsconfig-import.js';

export const format = {
  order: 269,
  id: 'tsconfig',
  name: 'TypeScript tsconfig.json',
  // Its own ending first, which convert --from tsconfig names its input by; a .json file only by its root.
  ends: ['tsconfig', 'json'],
  root: (text, end) => end === 'tsconfig' || tsconfigRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromTsconfig(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined }),
  help: `A tsconfig.json or jsconfig.json (a .json whose top keys are tsconfig keys, with compilerOptions, extends
or references; convert --from tsconfig) imports as a TypeScript settings doc titled by its file name, read as
JSONC: // and /* */ comments and trailing commas allowed. extends is a line (never read); compilerOptions are
tables by purpose (Type checking, Modules, Emit, Language, Projects, Other), each option as code with its value
and, for 65 of the most used, what it does in plain words; a comment right above an option, or after it on its
line, is its note. paths is a table of alias and targets; files, include, exclude and references are lists of
paths. tsc never runs and no extended or referenced config is read.`,
  sample: '{\n  // Shared settings.\n  "extends": "./tsconfig.base.json",\n  "compilerOptions": {\n    // Catch more mistakes.\n    "strict": true,\n    "module": "nodenext",\n    "outDir": "dist",\n    "paths": { "@app/*": ["./src/*"] },\n  },\n  "include": ["src"],\n  "references": [{ "path": "../core" }],\n}\n',
};
