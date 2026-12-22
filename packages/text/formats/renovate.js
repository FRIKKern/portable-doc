// SPDX-License-Identifier: Apache-2.0
// A Renovate config: a .renovaterc, or a .json only when its root has a Renovate $schema, a packageRules key or an
// extends list opening with a Renovate preset, so it never takes a doc, a package.json or another export's JSON. One
// row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { fromRenovate, renovateRoot } from '../renovate-import.js';

export const format = {
  order: 491,
  id: 'renovate',
  name: 'Renovate config',
  // Its own ending first, which convert --from renovate names its input by; a .json file only by its root.
  ends: ['renovaterc', 'json'],
  root: (text, end) => end === 'renovaterc' || renovateRoot(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromRenovate(text, limits, { title: typeof name === 'string' && name ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A Renovate config (a .renovaterc, or a renovate.json whose root has Renovate's $schema, packageRules or an
extends list of Renovate presets; convert --from renovate; comments and trailing commas allowed) imports as a
dependency update policy doc titled by its file name: a facts table (extends presets, timezone, schedule as written
and in words, automerge, rangeStrategy, prConcurrentLimit, labels, lock file maintenance); Package rules as a table
in order, each rule's match* matchers as code and its effect (automerge, disabled, group, schedule, labels), later
rules overriding earlier ones; Grouping by group name; Host rules by host, a token, password or encrypted value
(hidden); other settings by name only. A URL's credentials and a value whose name holds KEY, TOKEN, SECRET or
PASSWORD show as (hidden). Renovate never runs and no preset is fetched or resolved.`,
  sample: '{\n  // Weekly updates.\n  "$schema": "https://docs.renovatebot.com/renovate-schema.json",\n  "extends": ["config:recommended", "group:monorepos"],\n  "timezone": "Europe/Oslo",\n  "schedule": ["before 6am on monday"],\n  "packageRules": [\n    {"matchUpdateTypes": ["minor", "patch"], "automerge": true},\n    {"matchPackageNames": ["eslint", "prettier"], "groupName": "lint tools"},\n  ],\n}\n',
};
