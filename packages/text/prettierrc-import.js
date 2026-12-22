// SPDX-License-Identifier: Apache-2.0
// fromPrettierrc: a Prettier config (.prettierrc or .prettierrc.json, JSON with comments and trailing commas
// allowed) as a formatting style doc, read as text only: Prettier never runs and no plugin is loaded.
// Written: the file name as the title; an Options table of each option as code, its value and what it means
// in words (an option left at Prettier's default says so); Plugins as a list, named only; Overrides as a
// heading each of its files (and a line of its excludeFiles) with its own options table. A config that is
// code (.prettierrc.js, .cjs, .mjs, .ts) or YAML is refused with a notice, nothing read. All the work is
// drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice. No link is made, nothing is fetched and no other file is read.

import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { stringOf } from './number-text.js';

/** The notice for a config this import does not read (code or YAML). */
export const REFUSED = 'prettierrc_refused';
const ROOT_BYTES = 16_384;
const ROOT_KEYS = new Set(['printWidth', 'tabWidth', 'useTabs', 'semi', 'singleQuote', 'trailingComma']);
const CUT = "The rest of this config was not read: the import's work budget ran out.";

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const str = (v) => (typeof v === 'string' ? v : '');
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const on = (yes, no) => (v) => (v === true ? yes : v === false ? no : '');
const one = (words) => (v) => (typeof v === 'string' && Object.hasOwn(words, v) ? words[v] : '');
const ENDINGS = { lf: 'LF line endings', crlf: 'CRLF line endings', cr: 'CR line endings', auto: 'line endings kept as found' };

// Each documented option: its default and what a value means in words ('' for a value Prettier does not know).
const OPTIONS = {
  printWidth: [80, (v) => (Number.isInteger(v) && v > 0 ? `lines up to ${v} characters` : '')],
  tabWidth: [2, (v) => (Number.isInteger(v) && v > 0 ? `indent levels are ${v} spaces wide` : '')],
  useTabs: [false, on('indent with tabs', 'indent with spaces')],
  semi: [true, on('semicolons at the end of statements', 'no semicolons')],
  singleQuote: [false, on('single quotes', 'double quotes')],
  jsxSingleQuote: [false, on('single quotes in JSX', 'double quotes in JSX')],
  quoteProps: ['as-needed', one({ 'as-needed': 'object keys quoted only where needed', consistent: 'all keys of an object quoted if one needs it', preserve: 'object key quotes kept as written' })],
  trailingComma: ['all', one({ all: 'trailing commas wherever possible', es5: 'trailing commas where ES5 allows them', none: 'no trailing commas' })],
  bracketSpacing: [true, on('spaces inside object braces', 'no spaces inside object braces')],
  objectWrap: ['preserve', one({ preserve: 'an object stays on many lines when its first key is on a new line', collapse: 'objects on one line when they fit' })],
  bracketSameLine: [false, on('the > of a multi-line tag at the end of its last line', 'the > of a multi-line tag on a line of its own')],
  arrowParens: ['always', one({ always: 'parentheses around a lone arrow function parameter', avoid: 'no parentheses around a lone arrow function parameter' })],
  proseWrap: ['preserve', one({ always: 'prose wrapped at the print width', never: 'each paragraph of prose on one line', preserve: 'prose wrapped as written' })],
  htmlWhitespaceSensitivity: ['css', one({ css: 'HTML whitespace kept where CSS display makes it matter', strict: 'all HTML whitespace kept', ignore: 'HTML whitespace never kept' })],
  vueIndentScriptAndStyle: [false, on('script and style indented in Vue files', 'script and style not indented in Vue files')],
  endOfLine: ['lf', one(ENDINGS)],
  embeddedLanguageFormatting: ['auto', one({ auto: 'embedded code formatted where recognised', off: 'embedded code left as written' })],
  singleAttributePerLine: [false, on('one attribute per line in HTML, Vue and JSX', 'many attributes on a line where they fit')],
  experimentalTernaries: [false, on('ternaries in the experimental style', 'ternaries in the usual style')],
  experimentalOperatorPosition: ['end', one({ start: 'operators at the start of a wrapped line', end: 'operators at the end of a wrapped line' })],
  requirePragma: [false, on('only files with a @format pragma are formatted', 'every file is formatted')],
  insertPragma: [false, on('a @format pragma added to formatted files', 'no @format pragma added')],
  parser: [undefined, (v) => (typeof v === 'string' && v ? `files parsed as ${v}` : '')],
  filepath: [undefined, (v) => (typeof v === 'string' && v ? `parser chosen as for ${v}` : '')],
};

/** True when `end` is prettierrc, or the first 16 kB of `text` are a JSON object with two or more of printWidth, tabWidth, useTabs, semi, singleQuote and trailingComma at its top. */
export function prettierrcRoot(text, end) {
  if (end === 'prettierrc') return true;
  const s = str(text).slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(uncomment(s))) return false;
  const keys = new Set();
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\\n]|\\.)*)"(?=\s*:)|"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[1] !== undefined && ROOT_KEYS.has(m[1])) keys.add(m[1]);
  }
  return keys.size >= 2;
}

// JSON with comments and trailing commas as plain JSON, in two linear passes that keep strings as they are:
// each // and /* comment as a space, then each comma right before a } or ] dropped. Every match moves on.
const uncomment = (src) => src.replace(/("(?:[^"\\\n]|\\.)*"?)|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (all, s) => s ?? ' ');
const dropTrailingCommas = (src) => src.replace(/("(?:[^"\\\n]|\\.)*"?)|,(?=\s*[}\]])/g, (all, s) => s ?? '');

/**
 * A Prettier config as { doc, notices }, by the rules above; `title` the doc's title (the file name). Text
 * that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are the import's.
 * Never throws, runs nothing, loads no plugin, reads no file and fetches nothing.
 */
export function fromPrettierrc(text, limits, options) {
  return maskedDoc(readSource, text, limits, options, { units: 'escaped' });
}

function readSource(text, limits, { title = '.prettierrc', name = '' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  const refuse = (what, why) => ({ doc: importMeta({ title, blocks: [para(`This Prettier config is ${what}, so it was not read: ${why}.`)] }), notices: [{ code: REFUSED, path: '/blocks/0', line: 1, fix: `Prettier configs ${what === 'code' ? 'in JavaScript or TypeScript run as code' : 'in YAML'} are not read; save it as .prettierrc.json to import it` }] });
  // A line's indent is any whitespace but a line break, not \s*: under /m each line break starts a line, and \s*
  // there ran on over every blank line after it, a square over the 16 kB looked at.
  if (/\.(?:[cm]?js|[cm]?ts)$/i.test(str(name)) || /^[^\S\r\n\u2028\u2029]*(?:module\.exports\b|export\s+default\b|(?:import|const|let|var)\s)/m.test(src.slice(0, ROOT_BYTES))) return refuse('code', 'Prettier runs such a config, and an import runs nothing');
  const cut = (blocks, line) => ({ doc: importMeta({ title, blocks: [...blocks, para(CUT)] }), notices: [budgetNotice(meter, `/blocks/${blocks.length}`, line, lines() - line + 1)] });
  // Two passes over the text to drop comments, then JSON.parse: three times its length, drawn before any of it.
  if (!meter.spend(src.length * 3)) return cut([], 1);
  const plain = dropTrailingCommas(uncomment(src));
  if (!/^\s*\{/.test(plain) && /^[^\S\r\n\u2028\u2029]*[\w"'-]+\s*:/m.test(src.slice(0, ROOT_BYTES))) return refuse('YAML', 'this import reads JSON configs only');
  let config;
  try {
    config = JSON.parse(plain);
  } catch {
    return { doc: null, notices: [], failure: { message: 'its text is not JSON (comments and trailing commas allowed)' } };
  }
  if (!isObject(config)) return { doc: null, notices: [], failure: { message: 'its text is not a Prettier config: not a JSON object' } };

  const blocks = [];
  // A value as code, drawn from the meter by its length: a string as written, a list joined, an object not read.
  const value = (v) => {
    const s = typeof v === 'string' ? v : Array.isArray(v) ? (meter.spend(v.length) ? v.filter((x) => typeof x === 'string').join(', ') : '') : isObject(v) ? '' : stringOf(v);
    return isObject(v) ? t('(an object)') : meter.spend(s.length) ? code(s) : [];
  };
  const optionsTable = (options) => {
    const keys = Object.keys(options).filter((k) => k !== 'overrides' && k !== 'plugins' && k !== 'files' && k !== 'excludeFiles');
    if (!keys.length) return blocks.push(para('No options set here.'));
    if (!meter.spend((keys.length + 1) * 3 * CELL_WORK)) return;
    const rows = [];
    for (const key of keys) {
      const v = options[key];
      const known = Object.hasOwn(OPTIONS, key) ? OPTIONS[key] : undefined;
      const said = key === '$schema' ? 'the schema editors check this file by' : !known ? 'not a Prettier option: a plugin may read it' : known[1](v) ? `${known[1](v)}${v === known[0] ? ' (the default)' : ''}` : 'not a value Prettier knows';
      if (!meter.spend(key.length)) return;
      rows.push([code(key), value(v), t(said)]);
      if (meter.over) return;
    }
    blocks.push({ type: 'table', head: [t('Option'), t('Value'), t('In words')], rows });
  };

  blocks.push({ type: 'heading', level: 1, content: t('Options') });
  optionsTable(config);
  const plugins = Array.isArray(config.plugins) ? config.plugins.filter((p) => typeof p === 'string') : [];
  if (plugins.length && !meter.over && meter.spend(plugins.length * CELL_WORK)) {
    blocks.push({ type: 'heading', level: 1, content: t('Plugins') }, para('Named here only: no plugin is loaded.'));
    blocks.push({ type: 'list', ordered: false, items: plugins.map((p) => ({ content: value(p) })) });
  }
  const overrides = Array.isArray(config.overrides) ? config.overrides : [];
  if (overrides.length && !meter.over) blocks.push({ type: 'heading', level: 1, content: t('Overrides') });
  for (const o of overrides) {
    if (meter.over || !meter.spend(CELL_WORK)) break;
    const files = value(o?.files);
    blocks.push({ type: 'heading', level: 2, content: files.length ? files : t('(no files)') });
    if (o?.excludeFiles !== undefined) blocks.push({ type: 'paragraph', content: [...t('Not for: '), ...value(o.excludeFiles)] });
    optionsTable(isObject(o?.options) ? o.options : {});
  }
  if (meter.over) return cut(blocks, lines());
  return { doc: importMeta({ title, blocks }), notices: [] };
}
