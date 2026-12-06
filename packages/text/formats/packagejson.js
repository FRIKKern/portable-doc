// SPDX-License-Identifier: Apache-2.0
// An npm package.json: a .json file only when its root object has name and version strings and a scripts,
// dependencies, exports or bin key, so it never takes a doc or another export's JSON. One row of portable-doc
// import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromPackageJson, packageJsonRoot } from '../packagejson-import.js';

export const format = {
  order: 246,
  id: 'packagejson',
  name: 'npm package.json',
  // Its own ending first, which convert --from packagejson names its input by; a .json file only by its root.
  ends: ['packagejson', 'json'],
  root: (text, end) => end === 'packagejson' || packageJsonRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromPackageJson(text, limits, { title: stem(name) }),
  help: `An npm package.json (.packagejson, or a .json whose root has name, version and scripts, dependencies, exports or
bin; convert --from packagejson) imports as a package reference doc: name and version as the title, the description
first, then a facts table (license, homepage, repository, type, main, types, private, workspaces); Scripts as a
table of each name and command, pre and post scripts noted on their rows; Commands from bin; Exports as rows of
subpath, condition and file, nested conditions flattened; engines, os and cpu as lines; and each kind of
dependencies as a sorted table of name and range, as written. No script is run and no range is resolved.`,
  sample: '{"name": "lights", "version": "1.2.0", "description": "Turns the lights on.", "license": "MIT", "scripts": {"prebuild": "rm -rf dist", "build": "tsc"}, "bin": {"lights": "bin/lights.js"}, "dependencies": {"zod": "^3.0.0", "chalk": "^5.0.0"}}',
};
