// SPDX-License-Identifier: Apache-2.0
// A Turborepo turbo.json: a .json file only when it holds a turbo $schema, or a tasks or pipeline key with
// task settings in it, so it never takes a doc, a package.json or another export's JSON. One row of
// portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { fromTurbo, turboRoot } from '../turbo-import.js';

export const format = {
  order: 491,
  id: 'turbo',
  name: 'Turborepo turbo.json',
  // Its own ending first, which convert --from turbo names its input by; a .json file only by its root.
  ends: ['turbo', 'json'],
  root: (text, end) => end === 'turbo' || turboRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromTurbo(text, limits, { title: typeof name === 'string' && name ? name.replace(/^.*[/\\]/, '') : 'turbo.json' })),
  help: `A Turborepo turbo.json (a .json with a turbo $schema, or a tasks or pipeline key holding dependsOn, outputs or
persistent; convert --from turbo; comments and trailing commas allowed) imports as a build pipeline doc: the
file's name as the title; a facts table ($schema, extends, globalDependencies, globalEnv); Tasks as a table in
the file's order of each task, what it depends on (^name: that task in each dependency first; pkg#task a
package's own task), outputs, inputs, cache, persistent and env names; and Run order, the tasks sorted by their
dependsOn, a cycle given a notice. The 1.x pipeline key is read as tasks with a notice. Env lists give names
only, never values, and a password in an address and what has the shape of a key show as (hidden). Turbo never
runs; no package or workspace is read.`,
  sample: '{"$schema": "https://turbo.build/schema.json", "globalEnv": ["CI"], "tasks": {"build": {"dependsOn": ["^build"], "outputs": ["dist/**"]}, "test": {"dependsOn": ["build"]}, "dev": {"cache": false, "persistent": true}}}',
};
