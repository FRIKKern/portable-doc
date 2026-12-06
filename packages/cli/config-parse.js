// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's strict reader, alone: nothing Node-only, so the playground checks a pasted
// config with the same rules and messages the CLI uses. config.js finds and reads the file.

import { BUDGET_KEYS, budgetWrong } from './budget.js';
import { closest } from './closest.js';
import { kindsWrong } from './kinds.js';
import { CALLOUT_SHARE_RANGE } from './lint-callout-overuse.js';
import { PER_100_WORDS_RANGE } from './lint-footnote-overuse.js';
import { HEADING_CASES } from './lint-case.js';
import { idStyleWrong } from './lint-id-style.js';
import { LATIN_NAMES } from './lint-latin.js';
import { HEADING_WORDS_RANGE, RULES } from './lint-core.js';
import { SHARE_RANGE } from './lint-emphasis.js';
import { LIMITS } from './lint-table-image.js';
import { DATE_FORMATS } from './lint-dates.js';
import { termsWrong } from './lint-terms.js';
import { DASHES, QUOTES } from './lint-typography.js';
import { CONTRACTION_STYLES } from './lint-contractions.js';
import { bannedWrong } from './lint-banned-words.js';
import { shown } from './shown.js';
import { UsageError } from './usage-error.js';
import { varsWrong } from './vars.js';
import { HEADING_FORMS } from './lint-heading-form.js';

// The keys the reader takes, at each level; config-schema.js builds the file's JSON Schema from them.
export const KEYS = ['lint', 'exclude', 'format', 'budget', 'lsp', 'baseline', 'templates', 'index', 'references', 'journal', 'extends', 'kinds', 'redact', 'versions', 'vars', 'root', 'editUrl', 'translations', 'issueUrl', 'approvals', 'preflight', 'site'];
// approvals: required, the doc globs check holds to an approval; approvers, the names approve takes.
export const APPROVALS_KEYS = ['required', 'approvers'];
// preflight: minA11y, the accessibility score under which preflight fails a doc.
export const PREFLIGHT_KEYS = ['minA11y'];
// site: feedback, the "Was this page helpful?" prompt on standalone pages.
export const SITE_KEYS = ['feedback'];
export const FEEDBACK_KEYS = ['email', 'issueUrl'];
// redact: allow, the strings portable-doc redact never takes out.
export const REDACT_KEYS = ['allow'];
// versions: folders, the product's version folders oldest first; latest, the name publish --latest writes the newest under.
export const VERSIONS_KEYS = ['folders', 'latest'];
export const ON_SAVE = ['format', 'toc', 'fix'];
export const LINT_KEYS = ['ignore', 'only', 'maxWords', 'maxSentenceWords', 'terms', 'headingCase', 'dictionaries', 'words', 'severity', 'tags', 'domains', 'headingMaxWords', 'allowHosts', 'dateFormat', 'maxColumns', 'maxCellWords', 'maxKB', 'quotes', 'dash', 'maxShare', 'idStyle', 'sectionEmpty', 'codeLong', 'maxLines', 'calloutOveruse', 'maxCalloutsPerSection', 'maxCalloutShare', 'chartCaption', 'listSequence', 'listLeadIn', 'imageFormat', 'maxGifKB', 'footnoteOveruse', 'maxNotesPerHundredWords', 'maxNoteWords', 'headingRepeatsTitle', 'futureTense', 'latinAbbreviations', 'latinKeep', 'videoCaptions', 'contractions', 'altRedundant', 'altRedundantAdd', 'altRedundantRemove', 'linkTargetMismatch', 'maxWarnings', 'headingForm', 'bannedWords', 'equationDescription', 'timeRelative', 'timeRelativeAdd', 'timeRelativeRemove'];
// lint.severity: a rule to "error", "warning" (every rule's default) or "off".
export const SEVERITIES = ['error', 'warning', 'off'];
export const FORMAT_KEYS = ['canonical'];
export const TRANSLATION_KEYS = ['layout'];
// translations.layout: guide.nb.json beside guide.json, or top-level folders named by language tags.
export const TRANSLATION_LAYOUTS = ['suffix', 'folders'];
export const LSP_KEYS = ['onSave', 'overdue', 'debounceMs', 'maxProblems'];
// lsp.overdue: "warning", the default, or "off" to publish no overdue diagnostics.
export const OVERDUE_SETTINGS = ['warning', 'off'];
// lsp.debounceMs's largest value: ten seconds.
export const DEBOUNCE_MAX = 10000;

/** `rows` ({ rule, ... }) with a lint rule's severity from lint.severity (`severity`, none: as they are) as `severity`, on the rules it lists. */
export const withSeverity = (rows, severity) => (severity ? rows.map((p) => (severity[p.rule] ? { ...p, severity: severity[p.rule] } : p)) : rows);
/** Into `skip`, a Set of lint rules left out, the rules lint.severity (`severity`) turns off; `skip` back. */
export function offRules(skip, severity) {
  for (const [rule, level] of Object.entries(severity ?? {})) if (level === 'off') skip.add(rule);
  return skip;
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// One lint.domains entry: a host, or *. and a host for it and its subdomains.
const DOMAIN = /^(?:\*\.)?[^\s/:*@?#]+$/;
// One lint.allowHosts entry: a name (*. for its subdomains too), an IPv4 address or a bracketed IPv6 one; no port.
const ALLOW_HOST = /^(?:(?:\*\.)?[^\s/:*@?#[\]]+|\[[0-9a-f:.]+\])$/i;
const editUrlOk = (v) => typeof v === 'string' && /^https?:\/\/[^\s/?#]/i.test(v) && v.includes('{path}') && URL.canParse(v.replaceAll('{path}', 'x'));
// issueUrl: an http or https address, {title}, {path} and {url} filled in (each URL-encoded) before it is parsed.
const issueUrlOk = (v) => typeof v === 'string' && /^https?:\/\/[^\s/?#]/i.test(v) && URL.canParse(v.replace(/\{(?:title|path|url)\}/g, 'x'));
// site.feedback.issueUrl: an http, https or mailto address, {title}, {path}, {url} and {answer} filled in before it is parsed.
const feedbackUrlOk = (v) => typeof v === 'string' && /^(?:https?:\/\/[^\s/?#]|mailto:[^\s?#])/i.test(v) && URL.canParse(v.replace(/\{(?:title|path|url|answer)\}/g, 'x'));
// site.feedback.email: one plain address, no spaces and nothing a mailto: link would read as more than the address.
const EMAIL = /^[^\s@?#&,;:<>"]+@[^\s@?#&,;:<>"/]+$/;
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== '');

/**
 * A portable-doc.json already parsed, `data`, checked as readConfig checks the file: { lint, exclude, format, budget, lsp, baseline, templates, index, references, journal, kinds, redact, versions, vars, editUrl, translations, issueUrl, approvals, preflight, site },
 * or a UsageError starting `name: `. A lint.terms path goes to `readTerms(path)`, which gives the words parsed;
 * with no `readTerms` (the playground) lint.terms must be the words.
 * The error's `at` is the path to the key or value at fault (["lint", "ignore", 0]); for an unknown name, `near` is the closest allowed one.
 */
export function parseConfig(data, name = 'config', readTerms = null) {
  const bad = (what, at = [], near) => Object.assign(new UsageError(`${name}: ${what}`), { at, near });
  if (!isMap(data)) throw bad('must be an object such as { "lint": { "ignore": [] }, "exclude": [] }');
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) throw bad(`unknown key "${shown(key)}"; the keys: ${KEYS.join(', ')}`, [key], closest(key, KEYS));
  const lint = data.lint ?? {};
  if (!isMap(lint)) throw bad('"lint" must be an object', ['lint']);
  for (const key of Object.keys(lint)) if (!LINT_KEYS.includes(key)) throw bad(`unknown key "lint.${shown(key)}"; the lint keys: ${LINT_KEYS.join(', ')}`, ['lint', key], closest(key, LINT_KEYS));
  for (const key of ['ignore', 'only']) {
    if (lint[key] === undefined) continue;
    if (!strings(lint[key])) throw bad(`"lint.${key}" must be a list of rule names`, ['lint', key]);
    for (const [i, rule] of lint[key].entries()) if (!RULES.includes(rule)) throw bad(`unknown rule "${shown(rule)}" in lint.${key}; the rules: ${RULES.join(', ')}`, ['lint', key, i], closest(rule, RULES));
  }
  if (lint.ignore !== undefined && lint.only !== undefined) throw bad('give lint.ignore or lint.only, not both', ['lint', 'only']);
  if (lint.maxWords !== undefined && !(Number.isInteger(lint.maxWords) && lint.maxWords >= 20)) throw bad('"lint.maxWords" must be a whole number from 20', ['lint', 'maxWords']);
  if (lint.maxSentenceWords !== undefined && !(Number.isInteger(lint.maxSentenceWords) && lint.maxSentenceWords >= 10)) throw bad('"lint.maxSentenceWords" must be a whole number from 10', ['lint', 'maxSentenceWords']);
  if (lint.maxWarnings !== undefined && !(Number.isInteger(lint.maxWarnings) && lint.maxWarnings >= 0)) throw bad('"lint.maxWarnings" must be a whole number from 0', ['lint', 'maxWarnings']);
  const [fewest, most] = HEADING_WORDS_RANGE;
  if (lint.headingMaxWords !== undefined && !(Number.isInteger(lint.headingMaxWords) && lint.headingMaxWords >= fewest && lint.headingMaxWords <= most)) throw bad(`"lint.headingMaxWords" must be a whole number from ${fewest} to ${most}`, ['lint', 'headingMaxWords']);
  if (lint.severity !== undefined) {
    if (!isMap(lint.severity)) throw bad('"lint.severity" must be an object such as { "heading-jump": "error" }', ['lint', 'severity']);
    for (const [rule, level] of Object.entries(lint.severity)) {
      if (!RULES.includes(rule)) throw bad(`unknown rule "${shown(rule)}" in lint.severity; the rules: ${RULES.join(', ')}`, ['lint', 'severity', rule], closest(rule, RULES));
      if (!SEVERITIES.includes(level)) throw bad(`"lint.severity.${rule}" must be ${SEVERITIES.map((v) => `"${v}"`).join(', ')}`, ['lint', 'severity', rule]);
    }
  }
  for (const [key, [least, most]] of Object.entries(LIMITS)) {
    if (lint[key] !== undefined && !(Number.isInteger(lint[key]) && lint[key] >= least && lint[key] <= most)) throw bad(`"lint.${key}" must be a whole number from ${least} to ${most}`, ['lint', key]);
  }
  const [lowShare, highShare] = SHARE_RANGE;
  if (lint.maxShare !== undefined && !(typeof lint.maxShare === 'number' && lint.maxShare >= lowShare && lint.maxShare <= highShare)) throw bad(`"lint.maxShare" must be a number from ${lowShare} to ${highShare}`, ['lint', 'maxShare']);
  const idStyleBad = lint.idStyle === undefined ? null : idStyleWrong(lint.idStyle);
  if (idStyleBad) throw bad(`"lint.idStyle" ${shown(idStyleBad)}`, ['lint', 'idStyle']);
  if (lint.sectionEmpty !== undefined && typeof lint.sectionEmpty !== 'boolean') throw bad('"lint.sectionEmpty" must be true or false', ['lint', 'sectionEmpty']);
  if (lint.codeLong !== undefined && typeof lint.codeLong !== 'boolean') throw bad('"lint.codeLong" must be true or false', ['lint', 'codeLong']);
  if (lint.headingRepeatsTitle !== undefined && typeof lint.headingRepeatsTitle !== 'boolean') throw bad('"lint.headingRepeatsTitle" must be true or false', ['lint', 'headingRepeatsTitle']);
  if (lint.altRedundant !== undefined && typeof lint.altRedundant !== 'boolean') throw bad('"lint.altRedundant" must be true or false', ['lint', 'altRedundant']);
  for (const key of ['altRedundantAdd', 'altRedundantRemove']) if (lint[key] !== undefined && !strings(lint[key])) throw bad(`"lint.${key}" must be a list of phrases, such as ["diagram of"]`, ['lint', key]);
  if (lint.calloutOveruse !== undefined && typeof lint.calloutOveruse !== 'boolean') throw bad('"lint.calloutOveruse" must be true or false', ['lint', 'calloutOveruse']);
  if (lint.chartCaption !== undefined && typeof lint.chartCaption !== 'boolean') throw bad('"lint.chartCaption" must be true or false', ['lint', 'chartCaption']);
  if (lint.futureTense !== undefined && typeof lint.futureTense !== 'boolean') throw bad('"lint.futureTense" must be true or false', ['lint', 'futureTense']);
  if (lint.latinAbbreviations !== undefined && typeof lint.latinAbbreviations !== 'boolean') throw bad('"lint.latinAbbreviations" must be true or false', ['lint', 'latinAbbreviations']);
  if (lint.latinKeep !== undefined && !(Array.isArray(lint.latinKeep) && lint.latinKeep.every((k) => LATIN_NAMES.includes(k)))) throw bad(`"lint.latinKeep" must be a list of the abbreviations the team allows, of ${LATIN_NAMES.join(', ')}`, ['lint', 'latinKeep']);
  if (lint.listLeadIn !== undefined && typeof lint.listLeadIn !== 'boolean') throw bad('"lint.listLeadIn" must be true or false', ['lint', 'listLeadIn']);
  if (lint.imageFormat !== undefined && typeof lint.imageFormat !== 'boolean') throw bad('"lint.imageFormat" must be true or false', ['lint', 'imageFormat']);
  if (lint.linkTargetMismatch !== undefined && typeof lint.linkTargetMismatch !== 'boolean') throw bad('"lint.linkTargetMismatch" must be true or false', ['lint', 'linkTargetMismatch']);
  if (lint.equationDescription !== undefined && typeof lint.equationDescription !== 'boolean') throw bad('"lint.equationDescription" must be true or false', ['lint', 'equationDescription']);
  if (lint.timeRelative !== undefined && typeof lint.timeRelative !== 'boolean') throw bad('"lint.timeRelative" must be true or false', ['lint', 'timeRelative']);
  for (const key of ['timeRelativeAdd', 'timeRelativeRemove']) if (lint[key] !== undefined && !strings(lint[key])) throw bad(`"lint.${key}" must be a list of words or phrases, such as ["as yet"]`, ['lint', key]);
  if (lint.headingForm !== undefined && !HEADING_FORMS.includes(lint.headingForm)) throw bad('"lint.headingForm" must be "imperative", "gerund" or "consistent"', ['lint', 'headingForm']);
  if (lint.bannedWords !== undefined) {
    const wrong = bannedWrong(lint.bannedWords);
    if (wrong) throw bad(wrong.startsWith('"') ? wrong : `"lint.bannedWords" ${wrong}`, ['lint', 'bannedWords']);
  }
  const [lowCallouts, highCallouts] = CALLOUT_SHARE_RANGE;
  if (lint.maxCalloutShare !== undefined && !(typeof lint.maxCalloutShare === 'number' && lint.maxCalloutShare >= lowCallouts && lint.maxCalloutShare <= highCallouts)) throw bad(`"lint.maxCalloutShare" must be a number from ${lowCallouts} to ${highCallouts}`, ['lint', 'maxCalloutShare']);
  if (lint.listSequence !== undefined && typeof lint.listSequence !== 'boolean') throw bad('"lint.listSequence" must be true or false', ['lint', 'listSequence']);
  if (lint.footnoteOveruse !== undefined && typeof lint.footnoteOveruse !== 'boolean') throw bad('"lint.footnoteOveruse" must be true or false', ['lint', 'footnoteOveruse']);
  if (lint.videoCaptions !== undefined && typeof lint.videoCaptions !== 'boolean') throw bad('"lint.videoCaptions" must be true or false', ['lint', 'videoCaptions']);
  const [lowRate, highRate] = PER_100_WORDS_RANGE;
  if (lint.maxNotesPerHundredWords !== undefined && !(typeof lint.maxNotesPerHundredWords === 'number' && lint.maxNotesPerHundredWords >= lowRate && lint.maxNotesPerHundredWords <= highRate)) throw bad(`"lint.maxNotesPerHundredWords" must be a number from ${lowRate} to ${highRate}`, ['lint', 'maxNotesPerHundredWords']);
  if (lint.contractions !== undefined && !CONTRACTION_STYLES.includes(lint.contractions)) throw bad('"lint.contractions" must be "use", "avoid" or "consistent"', ['lint', 'contractions']);
  if (lint.headingCase !== undefined && !HEADING_CASES.includes(lint.headingCase)) throw bad('"lint.headingCase" must be "sentence" or "title"', ['lint', 'headingCase']);
  if (lint.terms !== undefined) {
    let terms = lint.terms;
    if (typeof terms === 'string' && readTerms) {
      try {
        terms = readTerms(terms);
      } catch (error) {
        throw bad(`lint.terms file ${shown(lint.terms)} cannot be read as JSON (${error.message})`, ['lint', 'terms']);
      }
    }
    const wrong = termsWrong(terms);
    if (wrong) throw bad(shown(`"lint.terms" ${wrong}`), ['lint', 'terms']);
    data = { ...data, lint: { ...lint, terms } };
  }
  // A dictionary is a file, from this file's folder, that the CLI reads; with no reader (MCP, the playground) a list of words.
  const dictionaries = lint.dictionaries;
  const dictionaryOk = (d) => (readTerms && typeof d === 'string' && d !== '') || strings(d);
  if (dictionaries !== undefined && !(Array.isArray(dictionaries) && dictionaries.length && dictionaries.every(dictionaryOk))) {
    throw bad(readTerms ? '"lint.dictionaries" must be a list of word-list or .dic files, such as ["words/en.dic"]' : '"lint.dictionaries" must be a list of word lists, such as [["harbour", "tide"]]', ['lint', 'dictionaries']);
  }
  if (lint.words !== undefined && !strings(lint.words)) throw bad('"lint.words" must be a list of words, such as ["portable-doc"]', ['lint', 'words']);
  if (lint.tags !== undefined && !(strings(lint.tags) && lint.tags.length)) throw bad('"lint.tags" must be a list of the allowed tags, such as ["ops", "billing"]', ['lint', 'tags']);
  if (lint.domains !== undefined && !(Array.isArray(lint.domains) && lint.domains.length && lint.domains.every((d) => typeof d === 'string' && DOMAIN.test(d)))) throw bad('"lint.domains" must be a list of the hosts docs may link to, such as ["example.com", "*.example.org"]', ['lint', 'domains']);
  if (lint.allowHosts !== undefined && !(Array.isArray(lint.allowHosts) && lint.allowHosts.length && lint.allowHosts.every((h) => typeof h === 'string' && ALLOW_HOST.test(h)))) throw bad('"lint.allowHosts" must be a list of the team\'s own hosts links may go to, such as ["build.internal", "*.corp.example", "10.0.0.5"]', ['lint', 'allowHosts']);
  if (lint.quotes !== undefined && !QUOTES.includes(lint.quotes)) throw bad('"lint.quotes" must be "any", "curly" or "straight"', ['lint', 'quotes']);
  if (lint.dash !== undefined && !Object.hasOwn(DASHES, lint.dash)) throw bad('"lint.dash" must be "en" or "em"', ['lint', 'dash']);
  if (lint.dateFormat !== undefined && !Object.hasOwn(DATE_FORMATS, lint.dateFormat)) throw bad(`"lint.dateFormat" must be one of ${Object.keys(DATE_FORMATS).map((f) => `"${f}"`).join(', ')}`, ['lint', 'dateFormat']);
  const format = data.format ?? {};
  if (!isMap(format)) throw bad('"format" must be an object such as { "canonical": true }', ['format']);
  for (const key of Object.keys(format)) if (!FORMAT_KEYS.includes(key)) throw bad(`unknown key "format.${shown(key)}"; the format keys: ${FORMAT_KEYS.join(', ')}`, ['format', key], closest(key, FORMAT_KEYS));
  if (format.canonical !== undefined && typeof format.canonical !== 'boolean') throw bad('"format.canonical" must be true or false', ['format', 'canonical']);
  const budget = data.budget ?? null;
  const budgetAt = [];
  const budgetBad = budget === null ? null : budgetWrong(budget, true, budgetAt);
  const budgetNear = budgetBad?.startsWith('unknown key') ? closest(budgetAt.at(-1), budgetAt.length === 1 ? [...BUDGET_KEYS, 'paths'] : BUDGET_KEYS) : undefined;
  if (budgetBad) throw bad(shown(budgetBad), ['budget', ...budgetAt], budgetNear);
  const lsp = data.lsp ?? {};
  if (!isMap(lsp)) throw bad('"lsp" must be an object such as { "onSave": ["format"] }', ['lsp']);
  for (const key of Object.keys(lsp)) if (!LSP_KEYS.includes(key)) throw bad(`unknown key "lsp.${shown(key)}"; the lsp keys: ${LSP_KEYS.join(', ')}`, ['lsp', key], closest(key, LSP_KEYS));
  if (lsp.onSave !== undefined && !(Array.isArray(lsp.onSave) && lsp.onSave.every((s) => ON_SAVE.includes(s)) && new Set(lsp.onSave).size === lsp.onSave.length)) {
    throw bad(`"lsp.onSave" must be a list of ${ON_SAVE.map((s) => `"${s}"`).join(', ')}, each at most once`, ['lsp', 'onSave']);
  }
  if (lsp.overdue !== undefined && !OVERDUE_SETTINGS.includes(lsp.overdue)) throw bad(`"lsp.overdue" must be ${OVERDUE_SETTINGS.map((s) => `"${s}"`).join(' or ')}`, ['lsp', 'overdue']);
  // lsp.debounceMs: how long after the last change a typed doc is checked; lsp.maxProblems: the most diagnostics a doc gets.
  if (lsp.debounceMs !== undefined && !(Number.isInteger(lsp.debounceMs) && lsp.debounceMs >= 0 && lsp.debounceMs <= DEBOUNCE_MAX)) throw bad(`"lsp.debounceMs" must be a whole number of milliseconds from 0 to ${DEBOUNCE_MAX}, such as 300`, ['lsp', 'debounceMs']);
  if (lsp.maxProblems !== undefined && !(Number.isInteger(lsp.maxProblems) && lsp.maxProblems >= 1)) throw bad('"lsp.maxProblems" must be a whole number of 1 or more, such as 500', ['lsp', 'maxProblems']);
  const exclude = data.exclude ?? [];
  if (!strings(exclude)) throw bad('"exclude" must be a list of globs, such as ["drafts/**"]', ['exclude']);
  const baseline = data.baseline ?? null;
  if (baseline !== null && !(typeof baseline === 'string' && baseline !== '')) throw bad('"baseline" must be the path of check\'s baseline file, from this file\'s folder, such as "check-baseline.json"', ['baseline']);
  const templates = data.templates ?? null;
  if (templates !== null && !(typeof templates === 'string' && templates !== '')) throw bad('"templates" must be a folder, from this file\'s folder, such as "templates"', ['templates']);
  const index = data.index ?? null;
  if (index !== null && !(typeof index === 'string' && index !== '')) throw bad('"index" must be the path, from this file\'s folder, of the index file search reads, such as "search.json"', ['index']);
  const references = data.references ?? null;
  if (references !== null && !(typeof references === 'string' && references !== '')) throw bad('"references" must be the path, from this file\'s folder, of the doc check reads [@key] citations against, such as "references.json"', ['references']);
  // extends: a profile's name or a shared file; config.js and the playground merge what it names (config-extends.js).
  if (data.extends !== undefined && !(typeof data.extends === 'string' && data.extends !== '')) throw bad('"extends" must be "strict", "relaxed" or the path, from this file\'s folder, of a shared portable-doc.json', ['extends']);
  const journal = data.journal ?? null;
  if (journal !== null && !(typeof journal === 'string' && journal !== '')) throw bad('"journal" must be the folder, from this file\'s folder, new --daily writes the day\'s note into, such as "journal"', ['journal']);
  // kinds: each doc kind's required sections, which check's structure check holds its docs to (kinds.js).
  const kinds = data.kinds ?? null;
  const kindsBad = kinds === null ? null : kindsWrong(kinds);
  if (kindsBad) throw bad(shown(kindsBad.what), ['kinds', ...kindsBad.at], kindsBad.near);
  const redact = data.redact ?? {};
  if (!isMap(redact)) throw bad('"redact" must be an object such as { "allow": ["press@example.com"] }', ['redact']);
  for (const key of Object.keys(redact)) if (!REDACT_KEYS.includes(key)) throw bad(`unknown key "redact.${shown(key)}"; the redact keys: ${REDACT_KEYS.join(', ')}`, ['redact', key], closest(key, REDACT_KEYS));
  if (redact.allow !== undefined && !strings(redact.allow)) throw bad('"redact.allow" must be a list of the strings redact keeps, such as ["press@example.com"]', ['redact', 'allow']);
  const versions = data.versions ?? null;
  if (versions !== null) {
    if (!isMap(versions)) throw bad('"versions" must be an object such as { "folders": ["v1", "v2"], "latest": "latest" }', ['versions']);
    for (const key of Object.keys(versions)) if (!VERSIONS_KEYS.includes(key)) throw bad(`unknown key "versions.${shown(key)}"; the versions keys: ${VERSIONS_KEYS.join(', ')}`, ['versions', key], closest(key, VERSIONS_KEYS));
    const name = (v) => typeof v === 'string' && v !== '' && !v.split(/[\\/]/).some((part) => ['', '.', '..'].includes(part)) && !/^[a-z]:/i.test(v);
    const { folders, latest = 'latest' } = versions;
    if (!(Array.isArray(folders) && folders.length && folders.every(name) && new Set(folders).size === folders.length)) throw bad('"versions.folders" must be a list of the version folders, from this file\'s folder, oldest first, each once, such as ["v1", "v2"]', ['versions', 'folders']);
    if (!name(latest) || folders.includes(latest)) throw bad('"versions.latest" must be a folder name no version has, such as "latest"', ['versions', 'latest']);
  }
  // root: true stops the walk up for more portable-doc.json files to layer under this one (config.js).
  if (data.root !== undefined && typeof data.root !== 'boolean') throw bad('"root" must be true or false: true layers no portable-doc.json above this one under it', ['root']);
  // vars: names to strings, each {{name}} filled when docs are rendered, published or converted (vars.js).
  const vars = data.vars ?? null;
  const varsBad = vars === null ? null : varsWrong(vars);
  if (varsBad) throw bad(shown(`"vars" ${varsBad.what}`), ['vars', ...varsBad.at]);
  // editUrl: where a page's Edit this page link goes, {path} the doc's path from the repo's root.
  const editUrl = data.editUrl ?? null;
  if (editUrl !== null && !editUrlOk(editUrl)) throw bad('"editUrl" must be an http or https address holding {path}, such as "https://forge.example.com/edit/main/{path}"', ['editUrl']);
  // issueUrl: where a page's Report a problem link goes, {title}, {path} and {url} the page's own.
  const issueUrl = data.issueUrl ?? null;
  if (issueUrl !== null && !issueUrlOk(issueUrl)) throw bad('"issueUrl" must be an http or https address, {title}, {path} and {url} filled in, such as "https://forge.example.com/issues/new?title={title}"', ['issueUrl']);
  const translations = data.translations ?? {};
  if (!isMap(translations)) throw bad('"translations" must be an object such as { "layout": "folders" }', ['translations']);
  for (const key of Object.keys(translations)) if (!TRANSLATION_KEYS.includes(key)) throw bad(`unknown key "translations.${shown(key)}"; the translations keys: ${TRANSLATION_KEYS.join(', ')}`, ['translations', key], closest(key, TRANSLATION_KEYS));
  if (translations.layout !== undefined && !TRANSLATION_LAYOUTS.includes(translations.layout)) throw bad(`"translations.layout" must be ${TRANSLATION_LAYOUTS.map((l) => `"${l}"`).join(' or ')}`, ['translations', 'layout']);
  const approvals = data.approvals ?? null;
  if (approvals !== null) {
    if (!isMap(approvals)) throw bad('"approvals" must be an object such as { "required": ["policies/**"], "approvers": ["Ana"] }', ['approvals']);
    for (const key of Object.keys(approvals)) if (!APPROVALS_KEYS.includes(key)) throw bad(`unknown key "approvals.${shown(key)}"; the approvals keys: ${APPROVALS_KEYS.join(', ')}`, ['approvals', key], closest(key, APPROVALS_KEYS));
    for (const key of APPROVALS_KEYS) if (approvals[key] !== undefined && !strings(approvals[key])) throw bad(`"approvals.${key}" must be a list of ${key === 'required' ? 'doc globs, such as ["policies/**"]' : 'names, such as ["Ana"]'}`, ['approvals', key]);
  }
  const preflight = data.preflight ?? null;
  if (preflight !== null) {
    if (!isMap(preflight)) throw bad('"preflight" must be an object such as { "minA11y": 80 }', ['preflight']);
    for (const key of Object.keys(preflight)) if (!PREFLIGHT_KEYS.includes(key)) throw bad(`unknown key "preflight.${shown(key)}"; the preflight keys: ${PREFLIGHT_KEYS.join(', ')}`, ['preflight', key], closest(key, PREFLIGHT_KEYS));
    if (preflight.minA11y !== undefined && !(Number.isInteger(preflight.minA11y) && preflight.minA11y >= 0 && preflight.minA11y <= 100)) throw bad('"preflight.minA11y" must be a whole number from 0 to 100', ['preflight', 'minA11y']);
  }
  const site = data.site ?? null;
  if (site !== null) {
    if (!isMap(site)) throw bad('"site" must be an object such as { "feedback": { "email": "docs@example.com" } }', ['site']);
    for (const key of Object.keys(site)) if (!SITE_KEYS.includes(key)) throw bad(`unknown key "site.${shown(key)}"; the site keys: ${SITE_KEYS.join(', ')}`, ['site', key], closest(key, SITE_KEYS));
    const feedback = site.feedback;
    if (feedback !== undefined) {
      if (!isMap(feedback)) throw bad('"site.feedback" must be an object such as { "email": "docs@example.com" }', ['site', 'feedback']);
      for (const key of Object.keys(feedback)) if (!FEEDBACK_KEYS.includes(key)) throw bad(`unknown key "site.feedback.${shown(key)}"; the site.feedback keys: ${FEEDBACK_KEYS.join(', ')}`, ['site', 'feedback', key], closest(key, FEEDBACK_KEYS));
      if (Object.keys(feedback).length !== 1) throw bad('"site.feedback" must hold one of "email" or "issueUrl"', ['site', 'feedback']);
      if (feedback.email !== undefined && !(typeof feedback.email === 'string' && EMAIL.test(feedback.email))) throw bad('"site.feedback.email" must be one email address, such as "docs@example.com"', ['site', 'feedback', 'email']);
      if (feedback.issueUrl !== undefined && !feedbackUrlOk(feedback.issueUrl)) throw bad('"site.feedback.issueUrl" must be an http, https or mailto address, {title}, {path}, {url} and {answer} filled in, such as "https://forge.example.com/issues/new?title={title}%20{answer}"', ['site', 'feedback', 'issueUrl']);
    }
  }
  return { lint: data.lint ?? lint, exclude, format, budget, lsp, baseline, templates, index, references, journal, kinds, redact, versions: versions && { folders: versions.folders, latest: versions.latest ?? 'latest' }, vars, editUrl, translations, issueUrl, approvals: approvals && { required: approvals.required ?? [], approvers: approvals.approvers ?? null }, preflight, site };
}
