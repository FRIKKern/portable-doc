// SPDX-License-Identifier: Apache-2.0
// portable-doc.json explained in `portable-doc lsp`: hover on a key shows its meaning (config-schema.js, and
// lint --rules for a rule), its default and the value in effect for the file's folder with where it was set, read
// from the text as typed by the config reader and portable-doc config's source tracking; completion offers
// the keys each level takes, lint.severity's rule names and the rules in lint.ignore and lint.only.

import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { settingsOf } from './commands/config.js';
import { configSources } from './config.js';
import { PROFILES } from './config-extends.js';
import { configSchema } from './config-schema.js';
import { RULES } from './lint-core.js';
import { ruleInfo } from './lint-explain.js';
import { keysOf, scan } from './lsp-complete.js';
import { lineStarts, offsetAt, positionAt } from './lsp-text.js';
import { shown } from './words.js';

const FIELD = 5;
const ENUM_MEMBER = 20;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

let schema;
const schemaOf = () => (schema ??= configSchema());

/** The schema of the value at `parts` (keys from the root), or null for a key the reader does not take. */
function nodeAt(parts) {
  const root = schemaOf();
  const deref = (n) => (n?.$ref ? root.definitions[n.$ref.slice('#/definitions/'.length)] : n);
  let node = root;
  for (const part of parts) {
    node = deref(node);
    if (isMap(node?.properties) && Object.hasOwn(node.properties, part)) node = node.properties[part];
    else if (node?.propertyNames ? node.propertyNames.enum.includes(part) : isMap(node?.additionalProperties)) node = node.additionalProperties;
    else return null;
  }
  return deref(node);
}

/** What the key at `parts` means: a rule's line from lint --rules under lint.severity, else its schema description. */
function meaning(parts) {
  if (parts.length === 3 && parts[0] === 'lint' && parts[1] === 'severity' && RULES.includes(parts[2])) return `${parts[2]}: ${ruleInfo(parts[2]).short}. ${nodeAt(['lint', 'severity']).description}`;
  return nodeAt(parts)?.description ?? null;
}

/** Each key of the object `data` read from `body`, as { parts, from, to }, from and to its quoted key. */
function keysIn(data, body) {
  const offsets = pointerOffsets(body);
  const out = [];
  const walk = (value, parts, pointer) => {
    if (!isMap(value)) return;
    for (const key of Object.keys(value)) {
      const at = `${pointer}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`;
      const quoted = JSON.stringify(key);
      const from = offsets.has(at) ? body.lastIndexOf(quoted, offsets.get(at)) : -1;
      if (from !== -1) out.push({ parts: [...parts, key], from, to: from + quoted.length });
      walk(value[key], [...parts, key], at);
    }
  };
  walk(data, [], '');
  return out;
}

/** The setting `key` among settingsOf's `rows`: its row, or a row of null when an unset object above it holds it. */
const rowOf = (rows, key) => rows.find((r) => r.key === key) ?? rows.find((r) => key.startsWith(`${r.key}.`) && r.value === null) ?? null;
const valueText = (value) => (value === null ? 'none' : `\`${shown(JSON.stringify(value))}\``);

/**
 * The hover on a key of portable-doc.json `text` at `position`, `file` its path: the key's meaning, then, for a
 * setting, its default and the value in effect with its source, and what this file's own value overrides. null off a key.
 */
export function configHover(text, position, file) {
  const body = text.replace(/^\uFEFF/, '');
  const shift = text.length - body.length;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isMap(data)) return null;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position) - shift;
  const hit = keysIn(data, body).find((k) => offset >= k.from && offset <= k.to);
  const what = hit && meaning(hit.parts);
  if (!what) return null;
  const key = hit.parts.join('.');
  const lines = [`**${key}**: ${what}`];
  const node = nodeAt(hit.parts);
  if (node.type !== 'object' || key === 'lint.terms') {
    const def = rowOf(settingsOf(null), key);
    if (def) lines.push(`Default: ${valueText(def.value)}`);
    const labelOf = (from) => (from === file ? 'this file' : from.startsWith('profile:') ? `profile ${from.slice('profile:'.length)}` : shown(path.relative(path.dirname(file), from)));
    const effect = (config) => {
      try {
        const read = configSources(config, file);
        return rowOf(settingsOf(read.config, read.sources, labelOf), key);
      } catch {
        return null;
      }
    };
    const now = effect(data);
    if (def && now) lines.push(`In effect here: ${valueText(now.value)} (${now.source})`);
    // What the value would be without this file's own keys: its extends chain's, or the default.
    const under = now?.source === 'this file' ? (data.extends === undefined ? def : effect({ extends: data.extends })) : null;
    if (under) {
      const same = JSON.stringify(under.value) === JSON.stringify(now.value);
      const chain = data.extends === undefined ? '' : `; ${Object.hasOwn(PROFILES, data.extends) ? `profile ${data.extends}` : shown(data.extends)} does not set it`;
      lines.push(under.source === 'default' ? `This file ${same ? 'repeats' : 'overrides'} the default ${valueText(under.value)}${chain}.` : `This file ${same ? 'repeats' : 'overrides'} ${valueText(under.value)} from ${under.source}.`);
    }
  }
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range: { start: positionAt(starts, hit.from + shift), end: positionAt(starts, hit.to + shift) } };
}

/** The keys portable-doc.json takes in the object at `parts`, as [name, meaning]; none where any name goes. */
function keysAt(parts) {
  const node = nodeAt(parts);
  if (isMap(node?.properties)) return Object.entries(node.properties).map(([name, n]) => [name, nodeAt([...parts, name])?.description ?? n.description ?? '']);
  if (node?.propertyNames) return node.propertyNames.enum.map((rule) => [rule, ruleInfo(rule).short]);
  return [];
}

/**
 * The completion at `position` in portable-doc.json `text`: at a key, the keys its object takes and lacks, each with
 * its meaning; in lint.ignore or lint.only, the rule names. null elsewhere.
 */
export function configCompletion(text, position) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const { open, string } = scan(text, offset);
  if (!open.length || text[open[0]] !== '{') return null;
  // The key naming each container inside the root.
  const parts = [];
  for (const at of open.slice(1)) {
    const m = /"((?:[^"\\]|\\.)*)"\s*:\s*$/.exec(text.slice(Math.max(0, at - 200), at));
    if (!m) return null;
    try {
      parts.push(JSON.parse(`"${m[1]}"`));
    } catch {
      return null;
    }
  }
  const from = string ?? offset;
  const typed = string === null ? '' : text.slice(string + 1, offset);
  const before = text.slice(Math.max(0, from - 200), from);
  const range = { start: positionAt(starts, from + (string === null ? 0 : 1)), end: positionAt(starts, offset) };
  const item = ([label, detail], i, kind) => ({ label, kind, detail, sortText: `${i}`.padStart(4, '0'), textEdit: { range, newText: string === null ? JSON.stringify(label) : label } });
  let names;
  let kind = FIELD;
  if (text[open.at(-1)] === '[') {
    if (parts.length !== 2 || parts[0] !== 'lint' || !['ignore', 'only'].includes(parts[1]) || !/[[,]\s*$/.test(before)) return null;
    names = RULES.map((rule) => [rule, ruleInfo(rule).short]);
    kind = ENUM_MEMBER;
  } else {
    if (!/[{,]\s*$/.test(before)) return null;
    const { keys } = keysOf(text, open.at(-1), string);
    names = keysAt(parts).filter(([name]) => !keys.has(name));
    if (parts.length === 2 && parts[1] === 'severity') kind = ENUM_MEMBER;
  }
  const items = names.filter(([name]) => name.startsWith(typed)).map((n, i) => item(n, i, kind));
  return items.length ? { isIncomplete: false, items } : null;
}
