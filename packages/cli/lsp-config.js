// SPDX-License-Identifier: Apache-2.0
// portable-doc.json open in `portable-doc lsp`: the config reader runs on its text at each change, and its
// error is published at the key it names (an unknown name with the closest allowed one), else a Hint at each
// key whose value its extends chain already gives. Hover on a key shows its meaning (config-schema.js, a rule's
// from lint's rule table), default and effective value with its source, as `portable-doc config` reads them;
// completion offers the keys of the object it is in, and rule names in lint.severity, lint.ignore and lint.only.
// A file of 1 MiB or more is not read.

import path from 'node:path';
import { LINT_RULES, pointerOffsets } from './check-sarif.js';
import { settingsOf } from './commands/config.js';
import { CONFIG_FILE, configChain, parseConfig } from './config.js';
import { blankJsonc } from './config-jsonc.js';
import { configSchema } from './config-schema.js';
import { RULES } from './lint-core.js';
import { lineStarts, offsetAt, positionAt, rangeAt } from './lsp-text.js';
import { shown } from './words.js';
import { markdownCode } from './markdown-text.js';

/** The most bytes of portable-doc.json the server reads; a bigger one gets no diagnostics. */
export const CONFIG_MAX = 1024 * 1024;

/** Whether `file` is a portable-doc.json. */
export const isConfig = (file) => typeof file === 'string' && path.basename(file) === CONFIG_FILE;

const pointerOf = (at) => at.map((part) => `/${String(part).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');

/**
 * The diagnostics of a portable-doc.json whose JSON parsed as `data`: none when the reader takes it, else
 * one Error at the key (or list item) the reader's error names. `body` is the text without its BOM, `shift` the BOM's length.
 */
export function configDiagnostics(data, text, body, shift, file) {
  try {
    parseConfig(data, CONFIG_FILE, file);
    return file ? sameHints(data, text, body, shift, file) : [];
  } catch (error) {
    if (!Array.isArray(error.at)) return [];
    const starts = lineStarts(text);
    const offsets = pointerOffsets(body);
    let at = error.at;
    while (at.length && !offsets.has(pointerOf(at))) at = at.slice(0, -1);
    const value = offsets.get(pointerOf(at)) ?? 0;
    const key = at.at(-1);
    // A key's range is the quoted key before its value; a list item's, or the root's, runs from the value to its line's end.
    const quoted = typeof key === 'string' ? JSON.stringify(key) : null;
    const from = quoted === null ? -1 : body.lastIndexOf(quoted, value);
    const range = from === -1 ? rangeAt(text, starts, value + shift) : { start: positionAt(starts, from + shift), end: positionAt(starts, from + shift + quoted.length) };
    const message = error.message.slice(`${CONFIG_FILE}: `.length) + (error.near === undefined ? '' : ` (did you mean ${error.near}?)`);
    return [{ range, severity: 1, source: 'portable-doc', code: 'config', message }];
  }
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const valueAt = (data, at) => at.reduce((v, k) => (isMap(v) || Array.isArray(v) ? v[k] : undefined), data);
const inline = (value) => markdownCode(shown(JSON.stringify(value)));

/** Where `from`, a source of withSources, is, as a hover or hint names it from `real` (the open file's real path). */
const sourceLabel = (from, real) => (from === real ? 'this file' : from.startsWith('profile:') ? `profile ${from.slice('profile:'.length)}` : shown(path.relative(path.dirname(real), from) || from));
const sourceAt = (sources, key) => sources.get(key) ?? [...sources].find(([k]) => k.startsWith(`${key}.`))?.[1];

/** What the extends chain of `data` alone gives, as configChain's { data, sources }; null without extends or for a chain the reader refuses. */
function under(data, file) {
  if (!isMap(data) || typeof data.extends !== 'string') return null;
  try {
    return configChain({ extends: data.extends }, file);
  } catch {
    return null;
  }
}

/** The range of the key `at` (a list of keys) in the text: its quoted name before its value; null when not found. */
function keyRange(at, text, starts, body, shift, offsets) {
  const value = offsets.get(pointerOf(at));
  if (value === undefined) return null;
  const quoted = JSON.stringify(at.at(-1));
  const from = body.lastIndexOf(quoted, value);
  return from === -1 ? null : { start: positionAt(starts, from + shift), end: positionAt(starts, from + shift + quoted.length) };
}

/** A Hint at each key of `data` (not an object) whose value its extends chain already gives: "same as profile strict". */
function sameHints(data, text, body, shift, file) {
  const chain = under(data, file);
  if (!chain) return [];
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const hints = [];
  const walk = (value, at) => {
    for (const [key, v] of Object.entries(value)) {
      if (at.length === 0 && key === 'extends') continue;
      const here = [...at, key];
      if (isMap(v) && Object.keys(v).length) walk(v, here);
      else if (JSON.stringify(valueAt(chain.data, here)) === JSON.stringify(v)) {
        const range = keyRange(here, text, starts, body, shift, offsets);
        if (range) hints.push({ range, severity: 4, source: 'portable-doc', code: 'config-same', message: `same as ${sourceLabel(sourceAt(chain.sources, here.join('.')), chain.real)}; this file need not set it` });
      }
    }
  };
  walk(data, []);
  return hints;
}

/**
 * Where `offset` is in a JSON text, typed or not: `at`, the keys and list indices down to the object or list it is
 * in; `key`, the key string it is on ({ name, from, to }, to past the closing quote) or null; `string`, the opening
 * quote of a value string it is in, or null; `atKey`, whether a key goes there.
 */
function placeOf(body, offset) {
  const open = [];
  const pathOf = () => open.slice(0, -1).map((f) => (f.object ? f.key : f.index));
  for (let i = 0; i < body.length && i <= offset; i++) {
    const c = body[i];
    const top = open.at(-1);
    if (c === '"') {
      let j = i + 1;
      while (j < body.length && body[j] !== '"' && body[j] !== '\n') j += body[j] === '\\' ? 2 : 1;
      const isKey = Boolean(top?.object && top.expectKey);
      let name = null;
      try {
        name = JSON.parse(body.slice(i, j + 1));
      } catch {
        name = body.slice(i + 1, j);
      }
      if (offset > i && offset <= j) return { at: pathOf(), key: isKey ? { name, from: i, to: j + 1 } : null, string: isKey ? null : i, atKey: isKey };
      if (isKey) top.key = name;
      i = j;
    } else if (i === offset) break;
    else if (c === '{' || c === '[') open.push({ object: c === '{', key: null, index: 0, expectKey: c === '{' });
    else if (c === '}' || c === ']') open.pop();
    else if (c === ':' && top?.object) top.expectKey = false;
    else if (c === ',' && top) {
      if (top.object) top.expectKey = true;
      else top.index++;
    }
  }
  return { at: pathOf(), key: null, string: null, atKey: Boolean(open.at(-1)?.object && open.at(-1).expectKey) };
}

/** The schema of the key `at` names in portable-doc.json's (config-schema.js), or null for a key it has not. */
function schemaAt(at) {
  const root = configSchema();
  const resolve = (s) => (s?.$ref ? root.definitions[s.$ref.split('/').at(-1)] : s);
  let s = root;
  for (const key of at) {
    s = resolve(s);
    if (typeof key === 'number') s = s?.items;
    else if (s?.properties && Object.hasOwn(s.properties, key)) s = s.properties[key];
    else s = isMap(s?.additionalProperties) ? s.additionalProperties : null;
    if (!s) return null;
  }
  return resolve(s);
}

const isRuleKey = (at) => at.length === 3 && at[0] === 'lint' && at[1] === 'severity' && RULES.includes(at[2]);

/** What the key `at` names means: its schema's description, a rule's short meaning from lint's table; null for none. */
function meaningOf(at) {
  if (isRuleKey(at)) return `${at[2]}: ${LINT_RULES[at[2]][0]}. "error", "warning" or "off".`;
  return schemaAt(at)?.description ?? null;
}

/** The hover on a key of a portable-doc.json's text: its meaning, default and effective value with its source; null off a key. */
export function configHover(text, position, file) {
  const body = blankJsonc(text.replace(/^\uFEFF/, ''));
  const shift = text.length - body.length;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position) - shift;
  // A key's opening quote is on the key too.
  const first = placeOf(body, offset);
  const place = first.key || body[offset] !== '"' ? first : placeOf(body, offset + 1);
  if (!place.key) return null;
  const at = [...place.at, place.key.name];
  const meaning = meaningOf(at);
  if (meaning === null) return null;
  const key = at.join('.');
  const lines = [`**${markdownCode(key)}**`, meaning];
  const fallback = settingsOf(null).find((r) => r.key === key);
  if (fallback) lines.push(`Default: ${fallback.value === null ? 'unset' : inline(fallback.value)}`);
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    data = null;
  }
  if (isMap(data) && file && !isMap(valueAt(data, at))) {
    try {
      const chain = configChain(data, file);
      const row = settingsOf(parseConfig(chain.data, CONFIG_FILE, file), chain.sources).find((r) => r.key === key);
      if (row) lines.push(`In effect: ${row.value === null ? 'unset' : inline(row.value)}, from ${row.source === 'default' ? 'the default' : sourceLabel(sourceAt(chain.sources, key), chain.real)}`);
      const below = under(data, file);
      const own = valueAt(data, at);
      if (row && below && own !== undefined) {
        const was = valueAt(below.data, at);
        const from = was === undefined ? 'the default' : sourceLabel(sourceAt(below.sources, key), below.real);
        const shownWas = was === undefined ? (fallback?.value ?? null) : was;
        if (JSON.stringify(shownWas) !== JSON.stringify(own)) lines.push(`Overrides ${from}: ${shownWas === null ? 'unset' : inline(shownWas)}`);
      }
    } catch {
      // A file the reader refuses has its error as a diagnostic; the hover keeps the meaning and default.
    }
  }
  const range = { start: positionAt(starts, place.key.from + shift), end: positionAt(starts, place.key.to + shift) };
  return { contents: { kind: 'markdown', value: lines.join('\n\n') }, range };
}

/** Completion in a portable-doc.json's text: the keys of the object `position` is in, with their meanings; rule names in a lint.ignore or lint.only list; null elsewhere. */
export function configCompletion(text, position) {
  const body = blankJsonc(text.replace(/^\uFEFF/, ''));
  const shift = text.length - body.length;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position) - shift;
  const place = placeOf(body, offset);
  const quote = place.key?.from ?? place.string;
  const item = (label, detail, kind) => ({
    label,
    kind,
    detail,
    ...(quote === null || quote === undefined
      ? { insertText: JSON.stringify(label) }
      : { textEdit: { range: { start: positionAt(starts, quote + 1 + shift), end: positionAt(starts, offset + shift) }, newText: label } }),
  });
  const rules = (kind) => RULES.map((rule) => item(rule, LINT_RULES[rule][0], kind));
  if (place.string !== null) {
    const [lint, list] = place.at;
    return place.at.length === 2 && lint === 'lint' && (list === 'ignore' || list === 'only') ? rules(20) : null;
  }
  if (!place.atKey) return null;
  if (place.at.length === 2 && place.at[0] === 'lint' && place.at[1] === 'severity') return rules(10);
  const s = schemaAt(place.at);
  if (!s?.properties) return null;
  return Object.entries(s.properties).map(([key, shape]) => item(key, shape.description ?? '', 10));
}
