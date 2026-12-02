// The playground's Settings: a portable-doc.json pasted or opened, read with the CLI's own checks
// (config-core.js), so the Lint tab lists what `portable-doc lint` lists with that file and the
// Check pane adds what `portable-doc check` finds over its budget. Kept in localStorage; a share
// link carries it as `&settings=<base64url>` after the doc.
import { overBudget } from '../../packages/cli/budget.js';
import { configOf } from '../../packages/cli/config-core.js';
import { RULES } from '../../packages/cli/lint-core.js';
import { utf8Length } from './share.js';

/** The most settings text read, in UTF-8 bytes; a portable-doc.json over it is refused. */
export const SETTINGS_CAP = 64 * 1024;
export const SETTINGS_KEY = 'portable-doc:playground-settings';
const FIELD = '&settings=';

const noFiles = (path) => {
  throw new Error(`lint.terms names the file ${path}, which the playground cannot open; give the words, such as { "e-mail": "email" }`);
};

/** Settings text as portable-doc.json: { config } when valid, { config: null } when empty (the defaults), else { error }. */
export function readSettings(text) {
  if (typeof text !== 'string' || text.trim() === '') return { config: null };
  if (utf8Length(text) > SETTINGS_CAP) return { error: `the settings are over ${SETTINGS_CAP / 1024} KB, so they are not read` };
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { error: `cannot be read as JSON (${error.message})` };
  }
  try {
    return { config: configOf(data, String, noFiles) };
  } catch (error) {
    return { error: error.message };
  }
}

/** Where an error's key sits in the settings text, as { start, end } of its last quoted name, or null. */
export function keyAt(text, error) {
  const name = /"([^"]+)"/.exec(error ?? '')?.[1]?.split('.').at(-1);
  const start = name ? text.indexOf(`"${name}"`) : -1;
  return start === -1 ? null : { start, end: start + name.length + 2 };
}

/** lint's options from a config as lint and check take them from the file: { skip, maxWords, maxSentenceWords, terms, headingCase }. */
export function lintOptionsOf(config) {
  const lint = config?.lint ?? {};
  const skip = new Set(lint.only ? RULES.filter((rule) => !lint.only.includes(rule)) : (lint.ignore ?? []));
  return { skip, maxWords: lint.maxWords, maxSentenceWords: lint.maxSentenceWords, terms: lint.terms, headingCase: lint.headingCase };
}

/** What check's budget finds in `doc` under the config's own limits (paths name folders, which a pasted doc is in none of). */
export function budgetOf(doc, config) {
  if (!config?.budget || !(Array.isArray(doc) || Array.isArray(doc?.blocks))) return [];
  const root = Array.isArray(doc) ? '' : '/blocks';
  return overBudget(doc, config.budget).map((p) => ({ ...p, path: p.path && root + p.path.slice('/blocks'.length) }));
}

function toBase64url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** `hash` with the settings added as a small field: the valid `text` minified; none leaves the hash as it is. */
export function withSettings(hash, text) {
  if (readSettings(text).config == null) return hash;
  return `${hash}${FIELD}${toBase64url(JSON.stringify(JSON.parse(text)))}`;
}

/** { hash, settings }: the hash without its settings field, and the settings text it held (null for none or a damaged one). */
export function settingsIn(hash) {
  const at = hash.indexOf(FIELD);
  if (at === -1) return { hash, settings: null };
  const data = hash.slice(at + FIELD.length);
  let settings = null;
  if (/^[A-Za-z0-9_-]+$/.test(data) && data.length <= Math.ceil((SETTINGS_CAP * 4) / 3)) {
    try {
      const binary = atob(data.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (data.length % 4)) % 4));
      settings = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    } catch {
      settings = null;
    }
  }
  return { hash: hash.slice(0, at), settings };
}

/** The settings kept in `storage`, or '' when none, over the cap, or the store refuses. */
export function readStoredSettings(storage) {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    return typeof text === 'string' && utf8Length(text) <= SETTINGS_CAP ? text : '';
  } catch {
    return '';
  }
}

/** Keeps `text` as the settings; '' (Reset) forgets them. */
export function saveSettings(storage, text) {
  try {
    if (text === '') storage?.removeItem(SETTINGS_KEY);
    else if (utf8Length(text) <= SETTINGS_CAP) storage?.setItem(SETTINGS_KEY, text);
  } catch {
    // A full or blocked store keeps no settings.
  }
}
