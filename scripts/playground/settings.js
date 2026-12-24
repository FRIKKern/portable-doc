// The playground's settings: a team's portable-doc.json, pasted or opened, read by the CLI's own
// strict reader (config-parse.js), so a bad key gets the message portable-doc gives. When valid, its
// lint choices go to the Lint tab and its budget to the Check pane, as portable-doc lint and check
// apply them. The settings ride in a share link as `&settings=<base64url>` after the doc and are
// kept in localStorage. Plain functions: the tests run them without a browser.
import { BUDGET_KEYS, overBudget } from '../../packages/cli/budget.js';
import { withExtends } from '../../packages/cli/config-extends.js';
import { offRules, parseConfig } from '../../packages/cli/config-parse.js';
import { RULES } from '../../packages/cli/lint-core.js';
import { spellingSet } from '../../packages/cli/lint-spelling.js';
import { errorOffset, lineColumn } from './parse.js';
import { overCap } from './share.js';

/** Settings text past this many UTF-8 bytes is refused, pasted, opened, stored or linked. */
export const SETTINGS_CAP_BYTES = 64 * 1024;
export const SETTINGS_KEY = 'portable-doc:playground-settings';
const NAME = 'portable-doc.json';
const FIELD = '&settings=';
const tooBig = () => `${NAME}: over ${SETTINGS_CAP_BYTES / 1024} KB, so it is not read`;

// Where the reader's message points: the first quoted name in it ("lint.maxWords", a rule), found in
// the text as a key, else as a value. { line, column, start, end }, or null when it names nothing found.
function placeOf(text, message) {
  const quoted = /"([^"]+)"/.exec(message.slice(NAME.length));
  if (!quoted) return null;
  const name = JSON.stringify(quoted[1].split('.').pop()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp(`${name}(?=\\s*:)`).exec(text) ?? new RegExp(name).exec(text);
  return found ? { ...lineColumn(text, found.index), start: found.index, end: found.index + found[0].length } : null;
}

/**
 * `text` read as portable-doc.json: { config } (null for blank text, the defaults), or { error, place }
 * with the reader's message and where in the text it points (null when nowhere). Its extends takes a
 * profile, or a shared config's path when `files` (a path, as extends names it, to its text) holds it.
 */
export function readSettings(text, files = {}) {
  if (!/\S/.test(text)) return { config: null };
  if (overCap(text, SETTINGS_CAP_BYTES)) return { error: tooBig(), place: null };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const at = errorOffset(text);
    return { error: `${NAME}: cannot be read as JSON${at === null ? '' : `: line ${lineColumn(text, at).line}, column ${lineColumn(text, at).column}`}`, place: at === null ? null : { ...lineColumn(text, at), start: at, end: at } };
  }
  try {
    const load = (path) => {
      if (!Object.hasOwn(files, path)) throw new Error(`${NAME}: extends "${path}" is not among the opened files`);
      return { file: path, name: path, data: JSON.parse(files[path]) };
    };
    return { config: parseConfig(withExtends(data, NAME, NAME, load), NAME) };
  } catch (error) {
    return { error: error.message, place: placeOf(text, error.message) };
  }
}

/** lint's options from a config (null: the defaults): { skip, severity, maxWords, maxSentenceWords, terms, headingCase, dictionary, tags, domains, headingMaxWords, allowHosts, dateFormat, maxColumns, maxCellWords, maxKB, quotes, dash, maxShare, idStyle, sectionEmpty, codeLong, maxLines, calloutOveruse, maxCalloutsPerSection, maxCalloutShare, chartCaption, listSequence, footnoteOveruse, maxNotesPerHundredWords, maxNoteWords, headingRepeatsTitle, futureTense, latinAbbreviations, latinKeep, listLeadIn, videoCaptions, contractions, altRedundant, altRedundantAdd, altRedundantRemove, linkTargetMismatch, imageFormat, maxGifKB, bannedWords, headingForm, equationDescription, timeRelative, timeRelativeAdd, timeRelativeRemove }, skip the rules left out (lint.severity's off ones too), dictionary the Set of lint.dictionaries' word lists and lint.words. */
export function lintOptionsOf(config) {
  const lint = config?.lint ?? {};
  const skip = offRules(lint.only ? new Set(RULES.filter((rule) => !lint.only.includes(rule))) : new Set(lint.ignore ?? []), lint.severity);
  return { skip, severity: lint.severity, maxWords: lint.maxWords, maxSentenceWords: lint.maxSentenceWords, terms: lint.terms, headingCase: lint.headingCase, dictionary: lint.dictionaries ? spellingSet(lint.dictionaries, lint.words) : undefined, tags: lint.tags, domains: lint.domains, headingMaxWords: lint.headingMaxWords, allowHosts: lint.allowHosts, dateFormat: lint.dateFormat, maxColumns: lint.maxColumns, maxCellWords: lint.maxCellWords, maxKB: lint.maxKB, quotes: lint.quotes, dash: lint.dash, maxShare: lint.maxShare, idStyle: lint.idStyle, sectionEmpty: lint.sectionEmpty, codeLong: lint.codeLong, maxLines: lint.maxLines, calloutOveruse: lint.calloutOveruse, maxCalloutsPerSection: lint.maxCalloutsPerSection, maxCalloutShare: lint.maxCalloutShare, chartCaption: lint.chartCaption, listSequence: lint.listSequence, footnoteOveruse: lint.footnoteOveruse, maxNotesPerHundredWords: lint.maxNotesPerHundredWords, maxNoteWords: lint.maxNoteWords, headingRepeatsTitle: lint.headingRepeatsTitle, futureTense: lint.futureTense, latinAbbreviations: lint.latinAbbreviations, latinKeep: lint.latinKeep, listLeadIn: lint.listLeadIn, videoCaptions: lint.videoCaptions, contractions: lint.contractions, altRedundant: lint.altRedundant, altRedundantAdd: lint.altRedundantAdd, altRedundantRemove: lint.altRedundantRemove, linkTargetMismatch: lint.linkTargetMismatch, imageFormat: lint.imageFormat, maxGifKB: lint.maxGifKB, bannedWords: lint.bannedWords, headingForm: lint.headingForm, equationDescription: lint.equationDescription, timeRelative: lint.timeRelative, timeRelativeAdd: lint.timeRelativeAdd, timeRelativeRemove: lint.timeRelativeRemove };
}

/** `doc`'s budget problems under a config, { rule, path, message } as check lists them; budget.paths is left out, as a pasted doc has no folder. */
export function budgetOf(doc, config) {
  if (!config?.budget) return [];
  return overBudget(doc, Object.fromEntries(Object.entries(config.budget).filter(([key]) => BUDGET_KEYS.includes(key))));
}

/** A hash split into the doc's part and its settings field: { hash, field }, field null when there is none. */
export function splitSettings(hash) {
  const at = hash.indexOf(FIELD);
  return at === -1 ? { hash, field: null } : { hash: hash.slice(0, at), field: hash.slice(at + FIELD.length) };
}

/** `hash` with valid, non-blank settings `text` added as their compact JSON; else `hash` as it is. */
export function withSettings(hash, text) {
  if (!readSettings(text).config) return hash;
  const bytes = new TextEncoder().encode(JSON.stringify(JSON.parse(text)));
  return `${hash}${FIELD}${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

/** A link's settings field as { text } laid out, or { error } when it is broken, too big or not a valid config. */
export function settingsFromLink(field) {
  if (!/^[A-Za-z0-9_-]+$/.test(field)) return { error: "the link's settings are broken" };
  if (overCap(Math.floor((field.length * 3) / 4), SETTINGS_CAP_BYTES)) return { error: tooBig() };
  let text;
  try {
    const binary = atob(field.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (field.length % 4)) % 4));
    text = JSON.stringify(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))), null, 2);
  } catch {
    return { error: "the link's settings are broken" };
  }
  const read = readSettings(text);
  return read.config ? { text } : { error: read.error };
}

/** The kept settings text, '' when there is none, it is over the cap or the store refuses. */
export function storedSettings(storage) {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    return typeof text === 'string' && !overCap(text, SETTINGS_CAP_BYTES) ? text : '';
  } catch {
    return '';
  }
}

/** Keeps `text` for the next visit; blank text forgets it, text over the cap is not kept. */
export function storeSettings(storage, text) {
  try {
    if (!/\S/.test(text)) storage?.removeItem(SETTINGS_KEY);
    else if (!overCap(text, SETTINGS_CAP_BYTES)) storage?.setItem(SETTINGS_KEY, text);
  } catch {
    // A full or blocked store keeps nothing.
  }
}
