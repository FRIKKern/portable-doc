// SPDX-License-Identifier: Apache-2.0
// fromEslintrc: a legacy ESLint .eslintrc.json (JSON with comments and trailing commas) as a lint rules doc.
//   title          the file's name (.eslintrc.json)
//   facts          a table: root, parser, parserOptions' ecmaVersion and sourceType
//   Extends, Plugins  lists, each name as code, as written
//   Rules          a table sorted by rule: the rule as code (a core rule linked to its page on eslint.org),
//                  its level from 0/1/2 or off/warn/error as off, warn or error, its options as code
//   Overrides      a heading each, its files globs (and excludedFiles, after "not"), with its own rules table
//   Environments   a list; Globals, a table of name and readonly, writable or off; Ignore patterns, a list
// Text only: ESLint never runs, no extended config or plugin is loaded, nothing is read or fetched. A .js
// config is code and is refused. All the work is drawn from the import's work meter (import-work.js);
// where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { stringOf } from './number-text.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
const OPTION_LAYERS = 8;
const CORE = /^[a-z]+(?:-[a-z]+)*$/;
const LEVELS = new Map([[0, 'off'], [1, 'warn'], [2, 'error'], ['off', 'off'], ['warn', 'warn'], ['error', 'error']]);
const ACCESS = new Map([[true, 'writable'], ['writable', 'writable'], ['writeable', 'writable'], [false, 'readonly'], ['readonly', 'readonly'], ['readable', 'readonly'], ['off', 'off']]);
// A JSON string (its end optional, so an unclosed one never backtracks), a // or /* comment (an unclosed one to the end).
const STRING = String.raw`"[^"\\\n]*(?:\\.[^"\\\n]*)*"?`;
const COMMENTS = new RegExp(String.raw`${STRING}|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, 'g');
const TRAILING = new RegExp(String.raw`${STRING}|,(?=\s*[}\]])`, 'g');
const CUT = "The rest of this .eslintrc was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Whether `v` is an object with a key, found by its first one. */
const filled = (v) => {
  if (isObject(v)) for (const key in v) return key !== undefined;
  return false;
};
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message } });

/** True when the first 16 kB of `text` (comments allowed) are an object with a rules object and an extends or plugins key at its top. */
export function eslintrcRoot(text) {
  const s = str(text).slice(0, ROOT_BYTES);
  if (!/^﻿?\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)*\{/.test(s)) return false;
  const keys = new Map();
  let depth = 0;
  const token = new RegExp(String.raw`(${STRING})(\s*:(?=(\s*\{)?))?|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|[{}[\]]`, 'g');
  for (const m of s.matchAll(token)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2]) keys.set(m[1].slice(1, -1), Boolean(m[3]));
  }
  return keys.get('rules') === true && (keys.has('extends') || keys.has('plugins'));
}

/**
 * An .eslintrc.json (JSON text, comments and trailing commas allowed) as { doc, notices }, by the rules above;
 * `name` the file's name. A .js, .cjs or .mjs config, text that is not JSON or a root that is not an object
 * gives { doc: null, notices: [], failure }. `limits` are the import's. Never throws, reads no file, runs
 * nothing and fetches nothing.
 */
export function fromEslintrc(text, limits, { name } = {}) {
  const file = str(name).replace(/^.*[/\\]/, '');
  if (/\.[cm]?js$/i.test(file)) return fail(`${file} is code, and an ESLint config is never run: save it as .eslintrc.json (JSON) to import it`);
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  const title = file || 'ESLint config';
  const cut = () => ({ doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] });
  // Comments out, then trailing commas: each pass over the text charged before it runs.
  if (!meter.spend(src.length)) return cut();
  let open = false;
  const bare = src.replace(COMMENTS, (m) => {
    if (m[0] === '"') return m;
    if (m[1] === '*' && (m.length < 4 || !m.endsWith('*/'))) open = true;
    return ' ';
  });
  if (open) return fail('not an .eslintrc.json: a /* comment is never closed');
  if (!meter.spend(src.length)) return cut();
  const json = bare.replace(TRAILING, (m) => (m === ',' ? '' : m));
  if (!meter.spend(src.length)) return cut();
  let rc;
  try {
    rc = JSON.parse(json);
  } catch {
    return fail('not an .eslintrc.json: its text is not JSON (a YAML .eslintrc is not read)');
  }
  if (!isObject(rc)) return fail('not an .eslintrc.json: its root is not an object');

  const blocks = [];
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: str(v) }] : []);
  const heading = (level, content) => {
    if (!meter.over) blocks.push({ type: 'heading', level, content });
  };
  // An object's entries, each charged before it is taken.
  const entries = (v) => {
    const out = [];
    if (!isObject(v)) return out;
    for (const key in v) {
      if (!meter.spend(CELL_WORK + key.length)) break;
      out.push([key, v[key]]);
    }
    return out;
  };
  // A string or a list of strings, the list charged before it is read.
  const names = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) && meter.spend(v.length * CELL_WORK) ? v.filter((x) => typeof x === 'string') : []);
  // A value as short JSON: each node charged, deeper than OPTION_LAYERS levels shown as […] or {…}.
  const brief = (v, depth = 0) => {
    if (!meter.spend(CELL_WORK)) return '…';
    if (typeof v === 'string') return meter.spend(v.length) ? JSON.stringify(v) : '…';
    if (!v || typeof v !== 'object') return stringOf(v);
    const list = Array.isArray(v);
    if (depth >= OPTION_LAYERS) return list ? '[…]' : '{…}';
    const out = [];
    if (list) {
      for (const x of v) {
        if (meter.over) break;
        out.push(brief(x, depth + 1));
      }
      return `[${out.join(', ')}]`;
    }
    for (const [key, x] of entries(v)) {
      if (meter.over) break;
      out.push(`${JSON.stringify(key)}: ${brief(x, depth + 1)}`);
    }
    return `{${out.join(', ')}}`;
  };
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  const list = (items) => {
    if (items.length && !meter.over) blocks.push({ type: 'list', ordered: false, items: items.map((content) => ({ content })) });
  };
  const level = (v) => {
    const raw = Array.isArray(v) ? v[0] : v;
    const key = typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
    return LEVELS.get(key) ?? `${brief(raw)} (not a level)`;
  };
  const rulesTable = (rules) => {
    const all = entries(rules);
    if (!all.length || !meter.spend(all.length * Math.ceil(Math.log2(all.length + 1)))) return;
    all.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    table(['Rule', 'Level', 'Options'], all, ([rule, value]) => {
      const href = CORE.test(rule) ? safeUrl(`https://eslint.org/docs/latest/rules/${rule}`) : null;
      const options = Array.isArray(value) && value.length > 1 && meter.spend(value.length) ? value.slice(1).map((x) => brief(x)).join(', ') : '';
      return [href ? [{ type: 'link', href, children: code(rule) }] : code(rule), t(level(value)), code(options)];
    });
  };

  const parserOptions = isObject(rc.parserOptions) ? rc.parserOptions : {};
  const facts = [
    ['root', typeof rc.root === 'boolean' ? t(rc.root ? 'true' : 'false') : []],
    ['parser', code(rc.parser)],
    ['ecmaVersion', ['number', 'string'].includes(typeof parserOptions.ecmaVersion) ? code(stringOf(parserOptions.ecmaVersion)) : []],
    ['sourceType', code(parserOptions.sourceType)],
  ].filter(([, value]) => value.length);
  table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);

  for (const [key, label] of [['extends', 'Extends'], ['plugins', 'Plugins']]) {
    const items = names(rc[key]).map((x) => code(x)).filter((c) => c.length);
    if (!items.length) continue;
    heading(2, t(label));
    list(items);
  }

  if (filled(rc.rules)) {
    heading(2, t('Rules'));
    rulesTable(rc.rules);
  }

  const overrides = Array.isArray(rc.overrides) && meter.spend(rc.overrides.length * CELL_WORK) ? rc.overrides.filter(isObject) : [];
  if (overrides.length) heading(2, t('Overrides'));
  for (const o of overrides) {
    if (meter.over) break;
    const files = names(o.files).join(', ') || '(no files)';
    const not = names(o.excludedFiles).join(', ');
    heading(3, t(not ? `${files} (not ${not})` : files));
    rulesTable(o.rules);
  }

  const env = entries(rc.env);
  if (env.length) {
    heading(2, t('Environments'));
    list(env.map(([key, on]) => [...code(key), ...(on === false ? t(' (off)') : [])]));
  }

  const globals = entries(rc.globals);
  if (globals.length && !meter.over) {
    heading(2, t('Globals'));
    table(['Name', 'Access'], globals, ([key, value]) => [code(key), t(ACCESS.get(typeof value === 'string' ? value.trim().toLowerCase() : value) ?? brief(value))]);
  }

  const ignored = names(rc.ignorePatterns).map((x) => code(x)).filter((c) => c.length);
  if (ignored.length) {
    heading(2, t('Ignore patterns'));
    list(ignored);
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
