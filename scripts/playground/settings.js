// The playground's Settings: a portable-doc.json pasted or opened, read by the CLI's own strict
// reader (packages/cli/config-core.js), and its lint choices and budget applied to the Lint and
// Check tabs as `portable-doc lint` and `check` apply them. The settings ride in a share link as
// `&settings=<base64url>` after the doc, and are kept in localStorage. No React here: the tests run it.
import { BUDGET_KEYS, overBudget } from '../../packages/cli/budget-core.js';
import { parseConfig } from '../../packages/cli/config-core.js';
import { RULES } from '../../packages/cli/lint-core.js';
import { lineColumn, parseJson } from './parse.js';
import { overCap } from './share.js';

/** The most settings text the panel, a link or the store takes, in UTF-8 bytes. */
export const SETTINGS_MAX_BYTES = 64 * 1024;
export const SETTINGS_KEY = 'portable-doc:playground-settings';
const FIELD = '&settings=';
const tooBig = 'the settings are too big (over 64 KB)';
const noFiles = { readTerms: () => { throw new Error('the playground cannot open files; give the words as { "e-mail": "email" }'); } };

// Where a message's first quoted name sits in the text: "lint.maxWords" is found as "maxWords" when not as itself.
function placeOf(text, message) {
  const quoted = /"([^"]+)"/.exec(message)?.[1];
  if (!quoted) return {};
  for (const name of [quoted, quoted.split('.').at(-1)]) {
    const at = text.indexOf(JSON.stringify(name));
    if (at !== -1) return lineColumn(text, at);
  }
  return {};
}

/**
 * Settings text read as the CLI reads portable-doc.json: { config } with config as readConfig gives it
 * (null for blank text: the defaults), or { error, line, column } with the reader's message and,
 * when the text shows it, where the offending key or the JSON mistake is.
 */
export function readSettings(text) {
  if (!/\S/.test(text)) return { config: null };
  if (overCap(text, SETTINGS_MAX_BYTES)) return { error: tooBig };
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: `cannot be read as JSON (${parsed.error.message})`, line: parsed.error.line, column: parsed.error.column };
  try {
    return { config: parseConfig(text, { bad: (what) => new Error(what), ...noFiles }) };
  } catch (error) {
    return { error: error.message, ...placeOf(text, error.message) };
  }
}

/** lint's options from a config, as lint and check take them: { ignore: Set, maxWords, maxSentenceWords, terms, headingCase }. */
export function lintChoicesOf(config) {
  const lint = config?.lint ?? {};
  const ignore = lint.only ? new Set(RULES.filter((rule) => !lint.only.includes(rule))) : new Set(lint.ignore ?? []);
  return { ignore, maxWords: lint.maxWords, maxSentenceWords: lint.maxSentenceWords, terms: lint.terms, headingCase: lint.headingCase };
}

/** check's budget problems for `doc`: { rule, path, message }, none without a budget. A doc here has no folder, so paths do not apply. */
export function budgetOf(doc, config) {
  if (!config?.budget || doc === undefined) return [];
  const limits = Object.fromEntries(BUDGET_KEYS.filter((key) => config.budget[key] !== undefined).map((key) => [key, config.budget[key]]));
  return overBudget(doc, limits);
}

/** What a config sets, in a few words for the panel. */
export function settingsLine(config) {
  const lint = config.lint;
  const parts = [];
  if (lint.ignore) parts.push(`ignore ${lint.ignore.join(', ')}`);
  if (lint.only) parts.push(`only ${lint.only.join(', ')}`);
  if (lint.maxWords !== undefined) parts.push(`paragraphs to ${lint.maxWords} words`);
  if (lint.maxSentenceWords !== undefined) parts.push(`sentences to ${lint.maxSentenceWords} words`);
  if (lint.terms) parts.push(`${Object.keys(lint.terms).length} terms`);
  if (lint.headingCase) parts.push(`${lint.headingCase} case headings`);
  if (config.budget) parts.push(`budget ${BUDGET_KEYS.filter((key) => config.budget[key] !== undefined).map((key) => `${key} ${config.budget[key]}`).join(', ') || 'by folder only'}`);
  return parts.length ? parts.join('; ') : 'nothing that changes lint or check';
}

const toBase64url = (text) => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

/** The share link's settings field for valid settings text (its JSON without spaces), '' for none. */
export function settingsField(text) {
  if (!readSettings(text).config) return '';
  return FIELD + toBase64url(JSON.stringify(JSON.parse(text)));
}

/** A hash split into the doc's part and its settings: { hash, settings } with settings the text, or null when the field is missing or broken. */
export function splitSettings(hash) {
  const at = hash.indexOf(FIELD);
  if (at === -1) return { hash, settings: null };
  const data = hash.slice(at + FIELD.length);
  let settings = null;
  if (/^[A-Za-z0-9_-]+$/.test(data) && data.length <= Math.ceil((SETTINGS_MAX_BYTES * 4) / 3)) {
    try {
      const binary = atob(data.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (data.length % 4)) % 4));
      settings = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    } catch {
      // A cut or damaged field: the page keeps its own settings.
    }
  }
  return { hash: hash.slice(0, at), settings };
}

/** The kept settings text, '' when none or the store refuses. */
export function readSavedSettings(storage) {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    return typeof text === 'string' && !overCap(text, SETTINGS_MAX_BYTES) ? text : '';
  } catch {
    return '';
  }
}

/** Keeps `text` as the settings; blank text forgets them, text over 64 KB is not kept. */
export function saveSettings(storage, text) {
  try {
    if (!/\S/.test(text)) storage?.removeItem(SETTINGS_KEY);
    else if (!overCap(text, SETTINGS_MAX_BYTES)) storage?.setItem(SETTINGS_KEY, text);
  } catch {
    // A full or blocked store keeps no settings.
  }
}
