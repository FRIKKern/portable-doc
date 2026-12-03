// SPDX-License-Identifier: Apache-2.0
// init --profile: the built-in portable-doc.json profiles in one table, a team's own profile file checked
// by the config reader, the merge that keeps a file's own keys, and what each key a profile sets does.

import fs from 'node:fs';
import path from 'node:path';
import { parseConfig } from './config.js';
import { configSchema } from './config-schema.js';
import { ruleInfo } from './lint-explain.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/**
 * The built-in profiles: `config` is written into portable-doc.json; `newOnly` makes init's pre-commit hook
 * run check --staged --new-since HEAD, refusing only the problems a commit adds. relaxed is init's defaults,
 * every lint rule a warning. Under either, check's links (a relative link to a missing file) are errors.
 */
export const PROFILES = {
  relaxed: { config: { lint: {}, exclude: [], format: { canonical: false } }, newOnly: false },
  strict: {
    config: {
      lint: {
        headingCase: 'sentence',
        severity: { 'heading-jump': 'error', 'image-alt': 'error', 'link-words': 'error', 'table-head': 'error', 'long-sentence': 'warning', 'heading-case': 'warning' },
      },
      exclude: [],
      format: { canonical: false },
      budget: { sectionWords: 800 },
    },
    newOnly: true,
  },
};

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** --profile's `value`: a built-in profile's name, else a team's profile file (a portable-doc.json) the config reader takes. */
export function loadProfile(value) {
  if (Object.hasOwn(PROFILES, value)) return { name: value, ...PROFILES[value] };
  const file = path.resolve(value);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new UsageError(`--profile ${shown(value)} is neither ${Object.keys(PROFILES).join(' nor ')} nor a profile file`);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new UsageError(`${shown(value)}: cannot be read as JSON (${error.message})`);
  }
  parseConfig(data, shown(value), file);
  return { name: value, config: data, newOnly: false };
}

/**
 * `profile` merged under `existing`, both portable-doc.json objects: a key `existing` has is kept (objects
 * merged key by key, a list or value whole) unless `force`, when the profile's wins. { config, kept }, kept
 * the dotted keys whose own value stayed over a different one of the profile's.
 */
export function mergeUnder(existing, profile, force, at = '') {
  const config = { ...existing };
  const kept = [];
  for (const [key, value] of Object.entries(profile)) {
    const name = `${at}${key}`;
    if (isMap(value) && isMap(config[key])) {
      const inner = mergeUnder(config[key], value, force, `${name}.`);
      config[key] = inner.config;
      for (const key of inner.kept) kept.push(key);
    } else if (!Object.hasOwn(config, key) || force) config[key] = value;
    else if (JSON.stringify(config[key]) !== JSON.stringify(value)) kept.push(name);
  }
  return { config, kept };
}

/** Each key `config` sets, as { key, value, does }: a lint.severity rule from the rule's own words, any other key from portable-doc.json's schema. */
export function profileKeys(config) {
  const schema = configSchema();
  const rows = [];
  const walk = (value, keys, node, does) => {
    if (keys.length === 3 && keys[0] === 'lint' && keys[1] === 'severity') return rows.push({ key: keys.join('.'), value, does: ruleInfo(keys[2]).short });
    if (!isMap(value) || (Object.keys(value).length === 0 && keys.length)) return rows.push({ key: keys.join('.'), value, does });
    for (const [key, inner] of Object.entries(value)) {
      const next = node?.properties?.[key];
      walk(inner, [...keys, key], next, next?.description ?? does);
    }
  };
  walk(config, [], schema, null);
  return rows;
}
