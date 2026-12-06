// SPDX-License-Identifier: Apache-2.0
// A Turborepo turbo.json: a .json file only when its root has a turbo $schema, or only turbo.json's keys with
// tasks or pipeline among them, so it never takes a doc, a package.json or another export's JSON. One row of
// portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTurbo, turboRoot } from '../turbo-import.js';

export const format = {
  order: 271,
  id: 'turbo',
  name: 'Turborepo turbo.json',
  // Its own ending first, which convert --from turbo names its input by; a .json file only by its root.
  ends: ['turbo', 'json'],
  root: (text, end) => end === 'turbo' || turboRoot(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromTurbo(text, limits, { title: String(name ?? '').replace(/^.*[/\\]/, '') || 'turbo.json' }),
  help: `A Turborepo turbo.json (a .json with a turbo $schema, or only turbo.json's keys and tasks; --from turbo;
comments and trailing commas allowed) imports as a build pipeline doc titled by the file's name: a facts table
(extends, ui, envMode, cacheDir, remoteCache, globalDependencies, the names of globalEnv); a Tasks table in the
file's order of each task, what it depends on (^name: this task in each dependency first; pkg#task one package's
task), its outputs, inputs, cache, persistent and env names; then a Run order list of the tasks sorted by the
dependsOn among them, a cycle said with a notice. turbo 1.x's pipeline key is read too, with a notice. Env lists
give names only; a setting whose name holds KEY, TOKEN, SECRET or PASSWORD shows as (hidden). turbo never runs
and no package or workspace is read.`,
  sample: '{\n  "$schema": "https://turbo.build/schema.json",\n  // build upstream first\n  "globalEnv": ["CI"],\n  "tasks": {\n    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"] },\n    "test": { "dependsOn": ["build"], "env": ["NODE_ENV"] },\n    "dev": { "cache": false, "persistent": true },\n  },\n}\n',
};
