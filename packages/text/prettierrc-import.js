// SPDX-License-Identifier: Apache-2.0
// fromPrettierrc: a Prettier config (JSON with comments and trailing commas) as a formatting style doc, read as
// text: Prettier never runs, no plugin is loaded, no file is read. The file's name is the title; an Options table
// gives each option as code, its value and its meaning in words (a value at Prettier 3's default says so);
// Plugins are listed as written; each override is a heading of its globs with its own options table. A config
// written as code (.prettierrc.js, .cjs, .mjs, .ts) or as YAML is refused with a notice. Every token is drawn from
// the import's work meter (import-work.js), a bracket its depth more, and every cell; where the budget runs out
// the rest is left out, said in a last paragraph and the budget notice. No link is made, nothing is fetched.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';

/** The notice for a config written as code: it is not run. */
export const CODE = 'prettierrc_code';
/** The notice for a YAML config: there is no YAML reader. */
export const YAML = 'prettierrc_yaml';
const ROOT_BYTES = 16_384;
const ROOT_KEYS = new Set(['printWidth', 'tabWidth', 'useTabs', 'semi', 'singleQuote', 'trailingComma']);
const CUT = "The rest of this file was not read: the import's work budget ran out.";
// One JSONC token: a string (closed or not), a // or /* */ comment, a run of spaces, a run of other plain
// characters, or one other character (a bracket, comma or colon).
const TOKEN = /"[^"\\]*(?:\\[\s\S][^"\\]*)*"?|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\s+|[^\s"/,:{}[\]]+|[\s\S]/y;

const n = (v) => Number.isSafeInteger(v) && v > 0 && numberText(v);
// What each documented option's value means: [words for true, words for false], words per value, or a function.
const SAYS = {
  printWidth: (v) => n(v) && `wrap lines at ${numberText(v)} characters`,
  tabWidth: (v) => n(v) && `indent levels ${numberText(v)} columns wide`,
  useTabs: ['indent with tabs', 'indent with spaces'], semi: ['semicolons at the ends of statements', 'no semicolons'],
  singleQuote: ['single quotes', 'double quotes'], jsxSingleQuote: ['single quotes in JSX', 'double quotes in JSX'],
  quoteProps: { 'as-needed': 'quote object keys only where needed', consistent: 'quote every key of an object if one needs it', preserve: 'object key quotes as written' },
  trailingComma: { all: 'trailing commas wherever possible', es5: 'trailing commas where ES5 allows them', none: 'no trailing commas' },
  bracketSpacing: ['spaces inside object braces', 'no spaces inside object braces'],
  objectWrap: { preserve: 'an object stays on several lines when its first key starts a new line', collapse: 'an object on one line when it fits' },
  bracketSameLine: ['the > of a multi-line tag at the end of its last line', 'the > of a multi-line tag on a line of its own'],
  arrowParens: { always: 'parentheses around a lone arrow function parameter', avoid: 'no parentheses around a lone arrow function parameter where possible' },
  proseWrap: { always: 'wrap prose at the print width', never: 'each paragraph of prose on one line', preserve: 'prose wrapped as written' },
  htmlWhitespaceSensitivity: { css: 'HTML whitespace matters as CSS display says', strict: 'all HTML whitespace matters', ignore: 'HTML whitespace does not matter' },
  vueIndentScriptAndStyle: ['indent the code in Vue script and style tags', 'no indent for the code in Vue script and style tags'],
  endOfLine: { lf: 'LF line endings', crlf: 'CRLF line endings', cr: 'CR line endings', auto: "keep each file's line endings" },
  embeddedLanguageFormatting: { auto: 'format code embedded in other code', off: 'embedded code left as written' },
  singleAttributePerLine: ['one attribute per line in HTML, Vue and JSX', 'several attributes on a line where they fit'],
  requirePragma: ['format only files with a @format or @prettier comment', 'format files with no pragma comment too'],
  insertPragma: ['add a @format comment to formatted files', 'add no @format comment'], experimentalTernaries: ['the new ternary style', 'the usual ternary style'],
  experimentalOperatorPosition: { start: 'operators at the start of wrapped lines', end: 'operators at the end of wrapped lines' },
  parser: (v, shown) => typeof v === 'string' && shown !== '' && `read every file with the ${shown} parser`,
  rangeStart: (v) => Number.isSafeInteger(v) && v >= 0 && `format from character ${numberText(v)}`, rangeEnd: (v) => n(v) && `format up to character ${numberText(v)}`,
};
const DEFAULTS = { printWidth: 80, tabWidth: 2, useTabs: false, semi: true, singleQuote: false, jsxSingleQuote: false, quoteProps: 'as-needed', trailingComma: 'all', bracketSpacing: true, objectWrap: 'preserve', bracketSameLine: false, arrowParens: 'always', proseWrap: 'preserve', htmlWhitespaceSensitivity: 'css', vueIndentScriptAndStyle: false, endOfLine: 'lf', embeddedLanguageFormatting: 'auto', singleAttributePerLine: false, requirePragma: false, insertPragma: false, experimentalTernaries: false, experimentalOperatorPosition: 'end', rangeStart: 0 };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const t = (value) => (value ? [{ type: 'text', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });

/** `src`'s tokens but comments and spaces, each charged its length and an opening bracket its depth too; null when the meter ran out. */
function tokens(src, meter) {
  const out = [];
  let depth = 0;
  TOKEN.lastIndex = 0;
  for (let m; TOKEN.lastIndex < src.length && (m = TOKEN.exec(src)); ) {
    const s = m[0];
    if (s === '}' || s === ']') depth = Math.max(0, depth - 1);
    else if (s === '{' || s === '[') depth++;
    if (!meter.spend(s.length + 1 + (s === '{' || s === '[' ? depth : 0))) return null;
    if (!/^\s|^\/[/*]/.test(s)) out.push(s);
  }
  return out;
}

/** True when the first 16 kB of `text` are a JSON (or JSONC) object with at least two of printWidth, tabWidth, useTabs, semi, singleQuote and trailingComma at its top. */
export function prettierRoot(text) {
  const toks = tokens((typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').slice(0, ROOT_BYTES), meterFor()) ?? [];
  let depth = 0;
  let found = 0;
  for (let i = 0; i < toks.length && toks[0] === '{'; i++) {
    const s = toks[i];
    if (s === '{' || s === '[') depth++;
    else if (s === '}' || s === ']') depth--;
    else if (depth === 1 && toks[i + 1] === ':' && ROOT_KEYS.has(s.slice(1, -1))) found++;
  }
  return found >= 2;
}

/**
 * A Prettier config as { doc, notices }, by the rules above; `name` the file's name (its title, and how a .js
 * config is told). Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits`
 * are the import's limits or its meter. Never throws, reads no file, loads no plugin and fetches nothing.
 */
export function fromPrettierrc(text, limits, { name } = {}) {
  const base = typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : '';
  const title = base ? { title: base } : {};
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const head = src.slice(0, 4096);
  const refuse = (code, fix) => ({ doc: importMeta({ ...title, blocks: [] }), notices: [{ code, path: '', line: 1, fix }] });
  const code = () => refuse(CODE, `${base || 'This config'} is code, and import never runs code: write the config as JSON in .prettierrc or .prettierrc.json`);
  if (/\.[cm]?[jt]s$/i.test(base)) return code();
  const meter = meterFor(limits);
  const toks = tokens(src, meter);
  if (!toks) return { doc: importMeta({ ...title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, src.split('\n').length)] };
  let config;
  try {
    // Trailing commas dropped; the tokens joined by spaces, so no two run together.
    config = JSON.parse(toks.filter((s, i) => !(s === ',' && (toks[i + 1] === '}' || toks[i + 1] === ']'))).join(' '));
  } catch {}
  if (!isObject(config) && toks[0] !== '{') {
    if (/\bmodule\.exports\b|\bexport\s+default\b|^[ \t]*import\s/m.test(head)) return code();
    if (/^[ \t]*(?:---|[\w$"'-]+[ \t]*:)/m.test(head)) return refuse(YAML, 'A YAML .prettierrc is not read (there is no YAML reader here): write it as JSON, or import a .prettierrc.json');
  }
  if (!isObject(config)) return { doc: null, notices: [], failure: { kind: 'usage', message: `not a Prettier config: ${config === undefined ? 'its text is not JSON' : 'its root is not an object'}` } };

  const blocks = [];
  const words = (v) => (meter.spend(v.length) ? v.replace(/\s+/g, ' ').trim() : '');
  const section = (level, value) => {
    const w = words(value);
    if (!meter.over) blocks.push({ type: 'heading', level, content: t(w || '(none)') });
  };
  // An object's entries (an array's items), each charged before it is taken.
  const entries = (v) => {
    const out = [];
    for (const key in isObject(v) || Array.isArray(v) ? v : {}) {
      if (!meter.spend(CELL_WORK)) break;
      out.push([key, v[key]]);
    }
    return out;
  };
  const scalar = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : v === true ? 'true' : v === false ? 'false' : v === null ? 'null' : '');
  const shown = (v) => (Array.isArray(v) ? entries(v).map(([, x]) => scalar(x)).filter(Boolean).join(', ') : isObject(v) ? '(an object)' : scalar(v));
  // What `v` means for option `key`; `value` is `v` as shown, already charged.
  const says = (key, v, value) => {
    const say = Object.hasOwn(SAYS, key) ? SAYS[key] : null;
    const w = typeof say === 'function' ? say(v, value) : Array.isArray(say) ? (v === true ? say[0] : v === false ? say[1] : '') : say && typeof v === 'string' && Object.hasOwn(say, v) ? say[v] : '';
    return w ? (DEFAULTS[key] === v ? `${w} (default)` : w) : '';
  };
  const options = (rows) => {
    const out = [];
    for (const [key, v] of rows) {
      const value = meter.spend(3 * CELL_WORK + key.length) ? words(shown(v)) : '';
      if (meter.over) break;
      out.push([key ? [{ type: 'code', value: key }] : [], t(value), t(says(key, v, value))]);
    }
    if (out.length) blocks.push({ type: 'table', head: [t('Option'), t('Value'), t('Meaning')], rows: out });
  };

  const top = entries(config).filter(([key]) => key !== 'plugins' && key !== 'overrides');
  if (top.length) section(2, 'Options');
  options(top);
  const plugins = entries(config.plugins).map(([, v]) => words(scalar(v))).filter(Boolean);
  if (plugins.length) {
    section(2, 'Plugins');
    if (!meter.over) blocks.push(para('Listed as written: no plugin is loaded.'), { type: 'list', ordered: false, items: plugins.map((p) => ({ content: [{ type: 'code', value: p }] })) });
  }
  const overrides = entries(config.overrides).filter(([, o]) => isObject(o));
  if (overrides.length) section(2, 'Overrides');
  for (const [, o] of overrides) {
    if (meter.over) break;
    const except = shown(o.excludeFiles);
    section(3, `${shown(o.files)}${except ? `, except ${except}` : ''}`);
    options(entries(o.options));
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, src.split('\n').length));
  }
  return { doc: importMeta({ ...title, blocks }), notices };
}
