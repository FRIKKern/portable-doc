// SPDX-License-Identifier: Apache-2.0
// An npm package.json: a .json file only when its root object has name, version and one of scripts, dependencies, exports or bin, so it never takes a doc or another export's JSON. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromPackageJson, packageJsonRoot } from '../packagejson-import.js';

export const format = {
  order: 249,
  id: 'packagejson',
  name: 'npm package.json',
  // Its own ending first, which convert --from packagejson names its input by; a .json file only by its root.
  ends: ['packagejson', 'json'],
  root: (text, end) => end === 'packagejson' || packageJsonRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromPackageJson(text, limits, { title: stem(name) }),
  help: `An npm package.json (a .json whose root has name, version and one of scripts, dependencies, exports or bin;
convert --from packagejson) imports as a package reference doc: name and version as the title, description as the
intro, a table of license, homepage, repository, type, main, types, private and workspaces; Scripts as a table of
each name and command, a pre or post script noted on its row; Commands from bin; Exports as a table of subpath,
condition and file, nested conditions joined by >; engines, os and cpu as lines; and dependencies, devDependencies,
peerDependencies and optionalDependencies as tables of name and range, sorted. Read as text: no script is run, no
registry is asked and no range is resolved or read (workspace: and file: ranges stay as written).`,
  sample: '{"name": "pets-cli", "version": "1.2.0", "description": "List pets.", "license": "MIT", "bin": {"pets": "bin/pets.js"}, "scripts": {"pretest": "lint .", "test": "node --test"}, "exports": {".": {"import": "./index.js", "types": "./index.d.ts"}}, "engines": {"node": ">=18"}, "dependencies": {"left-pad": "^1.3.0"}}',
};
