// The playground's Settings: a portable-doc.json pasted or opened, read by the CLI's own strict
// reader (config-parse.js, without its file reading), and what it sets for the Lint and Check
// tabs: lint.ignore or lint.only, maxWords, maxSentenceWords, terms, headingCase and the budget's
// own limits (budget.paths is checked and left alone, as one doc has no folder). Kept in
// localStorage and in a share link's `&settings=` field. Plain functions, run by the tests in node.
import { BUDGET_KEYS, overBudget } from '../../packages/cli/budget.js';
import { parseConfig } from '../../packages/cli/config-parse.js';
import { RULES } from '../../packages/cli/lint-core.js';
import { lintOf, MAX_PROBLEMS } from './lint.js';
import { lineColumn, parseJson, rangeOfPointer } from './parse.js';
import { decodeShare, encodeShare, utf8Length } from './share.js';

/** The most settings text the page reads, keeps or shares. */
export const MAX_SETTINGS_BYTES = 64 * 1024;
export const SETTINGS_KEY = 'portable-doc:playground-settings';
const NAME = 'portable-doc.json';
const FIELD = '&settings=';
const tooBig = `${NAME}: over 64 KB; the playground reads settings up to 64 KB`;

/** No settings: lint's own defaults, no budget. */
export const DEFAULTS = Object.freeze({ ok: true, text: '', lint: {}, limits: null });

// Where the reader's message points: the key it names in quotes, or the rule list it names.
function placeOf(text, message) {
  const m = /unknown rule "[^"]*" in ([\w.]+)|lint\.ignore or lint\.only|"([^"]+)"/.exec(message.slice(NAME.length + 2));
  if (!m) return null;
  const key = m[1] ?? m[2] ?? 'lint.only';
  const range = rangeOfPointer(text, `/${key.split('.').map((k) => k.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')}`);
  return range ? lineColumn(text, range.start) : null;
}

/**
 * `text` read as portable-doc.json: DEFAULTS when blank; { ok: true, text, lint, limits } when the
 * reader takes it, lint being lintOf's and lintFixOf's options ({ skip, maxWords, ..., terms, headingCase })
 * and limits the budget's (null with none); else { ok: false, error, at }, error the reader's message
 * and at its key's { line, column } in `text`, or null. Over MAX_SETTINGS_BYTES is refused unread.
 */
export function settingsOf(text) {
  if (typeof text !== 'string' || !/\S/.test(text)) return DEFAULTS;
  if (utf8Length(text) > MAX_SETTINGS_BYTES) return { ok: false, error: tooBig, at: null };
  const parsed = parseJson(text);
  if (!parsed.ok) {
    const { line, column, message } = parsed.error;
    return { ok: false, error: `${NAME}: cannot be read as JSON (${message})`, at: line ? { line, column } : null };
  }
  let config;
  try {
    config = parseConfig(parsed.value, NAME);
  } catch (error) {
    return { ok: false, error: error.message, at: placeOf(text, error.message) };
  }
  const { ignore, only, ...rest } = config.lint;
  const skip = new Set(only ? RULES.filter((rule) => !only.includes(rule)) : (ignore ?? []));
  const limits = Object.fromEntries(BUDGET_KEYS.filter((key) => config.budget?.[key] !== undefined).map((key) => [key, config.budget[key]]));
  return { ok: true, text, lint: { ...rest, skip }, limits: Object.keys(limits).length ? limits : null };
}

/** The Lint tab's rows under `settings`: lintOf with its rules, terms and heading case; an invalid one gives lint's defaults. */
export const lintRowsOf = (doc, settings = DEFAULTS, cap = MAX_PROBLEMS) => lintOf(doc, cap, settings.ok ? settings.lint : {});

/** The Check tab's budget rows: check's over-budget problems, paths as the doc is written (/blocks/N, or /N for a bare array). */
export function budgetRowsOf(doc, settings = DEFAULTS) {
  if (!settings.ok || !settings.limits || !(Array.isArray(doc) || Array.isArray(doc?.blocks))) return [];
  const root = Array.isArray(doc) ? '' : '/blocks';
  return overBudget(doc, settings.limits).map((p) => ({ ...p, path: p.path === '' ? '' : root + p.path.slice('/blocks'.length) }));
}

/** The settings text kept in `storage`, '' with none, over the cap or a refusing store. */
export function readSettings(storage) {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    return typeof text === 'string' && utf8Length(text) <= MAX_SETTINGS_BYTES ? text : '';
  } catch {
    return '';
  }
}

/** Keeps `text` for the next visit; '' (Reset) forgets it. */
export function saveSettings(storage, text) {
  try {
    if (!/\S/.test(text)) storage?.removeItem(SETTINGS_KEY);
    else if (utf8Length(text) <= MAX_SETTINGS_BYTES) storage?.setItem(SETTINGS_KEY, text);
  } catch {
    // A blocked or full store keeps nothing; the page works the same.
  }
}

/** A hash as { hash, field }: the hash without its `&settings=` field, and the field (null with none). */
export function splitSettings(hash) {
  const at = hash.indexOf(FIELD);
  return at === -1 ? { hash, field: null } : { hash: hash.slice(0, at), field: hash.slice(at + FIELD.length) };
}

/** The `&settings=` field a share link ends with: the text packed as a doc link packs it, '' with no settings. */
export async function settingsField(text, options) {
  if (!/\S/.test(text)) return '';
  if (utf8Length(text) > MAX_SETTINGS_BYTES) throw new Error('These settings are too big to share (over 64 KB)');
  return FIELD + (await encodeShare(text, options)).slice('#doc='.length);
}

/** The settings text in a field from splitSettings; throws a plain sentence on a broken one. */
export async function settingsFromField(field) {
  const text = await decodeShare(`#doc=${field}`);
  if (utf8Length(text) > MAX_SETTINGS_BYTES) throw new Error('This link holds settings too big to open (over 64 KB)');
  return text;
}
