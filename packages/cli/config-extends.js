// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's extends: the built-in profiles, the merge that keeps a file's own keys, and the walk
// down a chain of configs. Nothing Node-only, so the playground follows a chain with the files it is given.

import { shown } from './shown.js';
import { UsageError } from './usage-error.js';

/**
 * The built-in profiles: `config` is a portable-doc.json; `newOnly` makes init's pre-commit hook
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

/** The most configs a chain of extends may reach past the first. */
export const EXTENDS_MAX = 5;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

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

const without = (data) => Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'extends'));

/**
 * `data`, a portable-doc.json read from `file` (shown as `name`), with the chain its extends names merged
 * under its own keys, and no extends left. A built-in profile's name gives that profile; any other value goes
 * to `load(value, from)`, `from` the file naming it, which gives { file, name, data } (`file` the same for the
 * same file) or throws; without `load` only the profiles are taken. A chain past EXTENDS_MAX configs, or one
 * reaching a file again, is a UsageError naming the chain.
 */
export function withExtends(data, file, name, load = null) {
  if (!isMap(data) || data.extends === undefined) return data;
  const chain = [{ file, name, data }];
  let merged = without(data);
  for (let at = data; at.extends !== undefined; ) {
    const value = at.extends;
    const here = chain.at(-1);
    if (typeof value !== 'string' || value === '') throw new UsageError(`${here.name}: "extends" must be ${Object.keys(PROFILES).map((p) => `"${p}"`).join(', ')} or the path, from this file's folder, of a shared portable-doc.json`);
    if (chain.length > EXTENDS_MAX) throw new UsageError(`${name}: extends reaches more than ${EXTENDS_MAX} configs: ${chain.map((c) => c.name).join(' -> ')} -> ${shown(value)}`);
    let next;
    if (Object.hasOwn(PROFILES, value)) next = { file: `profile:${value}`, name: value, data: PROFILES[value].config };
    else if (load) next = load(value, here.file);
    else throw new UsageError(`${here.name}: "extends" ${shown(value)} is not ${Object.keys(PROFILES).join(' or ')}, and a file cannot be read here`);
    if (!isMap(next.data)) throw new UsageError(`${next.name}: must be an object such as { "lint": { "ignore": [] } }`);
    if (chain.some((c) => c.file === next.file)) throw new UsageError(`${name}: extends makes a cycle: ${[...chain, next].map((c) => c.name).join(' -> ')}`);
    chain.push(next);
    // A file's own lint.ignore or lint.only replaces both of the lists under it, as --ignore and --only do.
    let under = without(next.data);
    if (isMap(merged.lint) && isMap(under.lint) && ('ignore' in merged.lint || 'only' in merged.lint)) under = { ...under, lint: Object.fromEntries(Object.entries(under.lint).filter(([key]) => key !== 'ignore' && key !== 'only')) };
    merged = mergeUnder(merged, under, false).config;
    at = next.data;
  }
  return merged;
}
