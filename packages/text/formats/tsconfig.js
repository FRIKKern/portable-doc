// SPDX-License-Identifier: Apache-2.0
// A TypeScript tsconfig.json or jsconfig.json: a .json file only when it is named tsconfig.json, tsconfig.<any>.json
// or jsconfig.json, so it never takes a doc, a package.json or another export's JSON. One row of portable-doc
// import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTsconfig, tsconfigName } from '../tsconfig-import.js';

export const format = {
  order: 269,
  id: 'tsconfig',
  name: 'TypeScript tsconfig.json',
  // Its own ending first, which convert --from tsconfig names its input by; a .json file only by its name.
  ends: ['tsconfig', 'json'],
  root: (text, end, name) => end === 'tsconfig' || tsconfigName(name),
  browser: true,
  read: (text, { name, limits } = {}) => fromTsconfig(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined }),
  help: `A TypeScript tsconfig.json, tsconfig.<name>.json or jsconfig.json (convert --from tsconfig) imports as a
settings doc, read as JSON with comments and trailing commas: the file's name as the title and extends as a line;
compilerOptions as tables grouped by purpose (Type checking, Modules, Emit, Language, Projects and Other), each option
as code with its value, what it does in plain words and its note (the comment above it or after it on its line), an
unknown option with its value only; Paths as a table of alias and targets; Files, Include and Exclude as lists; and
References as a list of paths. tsc never runs, and no extended or referenced config is read.`,
  sample: '{\n  "extends": "./tsconfig.base.json",\n  "compilerOptions": {\n    // Every strict check.\n    "strict": true,\n    "module": "nodenext",\n    "outDir": "dist",\n    "paths": { "@app/*": ["./src/*"] },\n  },\n  "include": ["src"],\n}\n',
};
