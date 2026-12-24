// SPDX-License-Identifier: Apache-2.0
// init --profile: a built-in portable-doc.json profile or a team's own profile file checked by the config
// reader, and what each key a profile sets does.

import fs from 'node:fs';
import path from 'node:path';
import { PROFILES } from './config-extends.js';
import { parseConfig } from './config.js';
import { configSchema } from './config-schema.js';
import { ruleInfo } from './lint-explain.js';
import { jsonOf } from './json.js';
import { UsageError, readWords } from './shared.js';
import { shown } from './words.js';

// The built-in profiles and the merge live beside portable-doc.json's extends, which takes the same names.
export { PROFILES, mergeUnder } from './config-extends.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** --profile's `value`: a built-in profile's name, else a team's profile file (a portable-doc.json) the config reader takes. */
export function loadProfile(value) {
  if (Object.hasOwn(PROFILES, value)) return { name: value, ...PROFILES[value] };
  const file = path.resolve(value);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new UsageError(`--profile ${shown(value)} is neither ${Object.keys(PROFILES).join(' nor ')} nor a profile file`);
  let data;
  try {
    data = jsonOf(fs.readFileSync(file, 'utf8'), 'it');
  } catch (error) {
    throw new UsageError(`${shown(value)}: ${readWords(error)}`);
  }
  parseConfig(data, shown(value), file);
  return { name: value, config: data, newOnly: false };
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
