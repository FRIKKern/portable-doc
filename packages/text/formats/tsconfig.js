// SPDX-License-Identifier: Apache-2.0
// A TypeScript tsconfig.json or jsconfig.json: a .json file only when its root object (comments left out) has
// compilerOptions, or extends with include, exclude, files or references, so it never takes a doc, a
// package.json or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js):
// this file is the whole of it.
import { fromTsconfig, tsconfigRoot } from '../tsconfig-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 491,
  id: 'tsconfig',
  name: 'TypeScript tsconfig.json',
  // Its own ending first, which convert --from tsconfig names its input by; a .json file only by its root.
  ends: ['tsconfig', 'json'],
  root: (text, end) => end === 'tsconfig' || tsconfigRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromTsconfig(text, limits, { title: typeof name === 'string' && name ? name.replace(/^.*[/\\]/, '') : 'tsconfig.json' })),
  help: `A TypeScript tsconfig.json or jsconfig.json (a .json whose root has compilerOptions, or extends with include,
exclude, files or references; convert --from tsconfig) imports as a settings doc titled by its file name. Its //
and /* */ comments and trailing commas are allowed; a comment on its own line above an option is that option's
note. extends is a line, never read; the compiler options are tables grouped by purpose (Type checking, Modules,
Emit, Language, Projects, Other), each option with its value and, for the most used ones, what it does in plain
words; paths is a table of alias and targets; include, exclude and files are lists; references is a list of paths,
never read. Passwords, tokens and keys show as (hidden) where a name, an address or their shape tells them. tsc
never runs and no other file is read.`,
  sample: '{\n  "extends": "./tsconfig.base.json",\n  "compilerOptions": {\n    // Catch more mistakes.\n    "strict": true,\n    "module": "nodenext",\n    "outDir": "dist",\n    "paths": { "@app/*": ["src/*"] },\n  },\n  "include": ["src"],\n}\n',
};
