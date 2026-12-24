// SPDX-License-Identifier: Apache-2.0
// An npm package.json: a .json file only when its root object has name and version strings and a scripts,
// dependencies, exports or bin key, so it never takes a doc, an OpenAPI file or another export's JSON. One row of
// portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { hidesKeys } from '../hides-keys.js';
import { fromPackageJson, packageJsonRoot } from '../packagejson-import.js';

export const format = {
  order: 268,
  id: 'packagejson',
  name: 'npm package.json',
  // Its own ending first, which convert --from packagejson names its input by; a .json file only by its root.
  ends: ['packagejson', 'json'],
  root: (text, end) => end === 'packagejson' || packageJsonRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromPackageJson(text, limits, { title: stem(name) })),
  help: `An npm package.json (a .json whose root has name, version and scripts, dependencies, exports or bin; convert
--from packagejson) imports as a package reference doc: name and version as the title, the description first, then
a facts table (license, homepage, repository, type, main, types, private, workspaces); Scripts as a table of each
name and command, a pre or post script noted on its row; Commands from bin with their files; Exports as a table of
subpath, condition and file, nested conditions flattened; Engines, OS and CPU as lines; and Dependencies, Dev
dependencies, Peer dependencies and Optional dependencies as tables of package and range, sorted, each range as
written (workspace: and file: ones never read). Passwords, tokens and keys show as (hidden) where a name, an
address or their shape tells them, also in a command. No script runs, no registry is asked and no dependency is
resolved.`,
  sample: '{"name": "@acme/lights", "version": "1.2.0", "description": "Turns the lights on.", "license": "MIT", "type": "module", "bin": {"lights": "./bin/lights.js"}, "scripts": {"pretest": "npm run build", "test": "node --test"}, "exports": {".": {"types": "./index.d.ts", "import": "./index.js"}}, "engines": {"node": ">=20"}, "dependencies": {"zod": "^3.23.0", "chalk": "^5.3.0"}}',
};
