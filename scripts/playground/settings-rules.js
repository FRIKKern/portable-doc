// The Rules table's meaning and option columns: each lint rule's short meaning (lint-meaning.js, what
// lint --rules prints, so a new rule shows with no change here) and the portable-doc.json lint keys its
// row edits, each shown as its box shows it and written back against the settings' profile, where the
// CLI's strict reader then checks it. Plain functions: the tests run them without a browser.
import { HEADING_CASES } from '../../packages/cli/lint-case.js';
import { DATE_FORMATS } from '../../packages/cli/lint-dates.js';
import { LINT_RULES } from '../../packages/cli/lint-meaning.js';
import { DASHES, QUOTES } from '../../packages/cli/lint-typography.js';
import { CONTRACTION_STYLES } from '../../packages/cli/lint-contractions.js';
import { profileOf, settingsText } from './settings-profile.js';
import { HEADING_FORMS } from '../../packages/cli/lint-heading-form.js';

/**
 * Each rule's options: its lint key and how the table edits it: `number` a number (a whole one but for lint.maxShare), `choice` one of
 * `choices` ('' leaves it unset), `switch` true or false as one of its `choices`, `list` words split at commas and line breaks, `dictionary` a pasted word
 * list, `text` the words as typed (lint.idStyle: kebab, snake or a regular expression), one word per line, written as one of lint.dictionaries' lists. lint.terms, a word map, and lint.bannedWords, a list of entries, are edited in the text.
 */
export const RULE_OPTIONS = {
  'long-paragraph': [{ key: 'maxWords', kind: 'number' }],
  'long-sentence': [{ key: 'maxSentenceWords', kind: 'number' }],
  'heading-case': [{ key: 'headingCase', kind: 'choice', choices: HEADING_CASES }],
  spelling: [{ key: 'dictionaries', kind: 'dictionary' }, { key: 'words', kind: 'list' }],
  'tag-unknown': [{ key: 'tags', kind: 'list' }],
  'link-domain': [{ key: 'domains', kind: 'list' }],
  'heading-long': [{ key: 'headingMaxWords', kind: 'number' }],
  'link-local': [{ key: 'allowHosts', kind: 'list' }],
  'table-wide': [{ key: 'maxColumns', kind: 'number' }, { key: 'maxCellWords', kind: 'number' }],
  'image-heavy': [{ key: 'maxKB', kind: 'number' }],
  'date-format': [{ key: 'dateFormat', kind: 'choice', choices: Object.keys(DATE_FORMATS) }],
  'emphasis-overuse': [{ key: 'maxShare', kind: 'number' }],
  'id-style': [{ key: 'idStyle', kind: 'text' }],
  typography: [{ key: 'quotes', kind: 'choice', choices: QUOTES }, { key: 'dash', kind: 'choice', choices: Object.keys(DASHES) }],
  'section-empty': [{ key: 'sectionEmpty', kind: 'switch', choices: ['true', 'false'] }],
  'code-long': [{ key: 'codeLong', kind: 'switch', choices: ['true', 'false'] }, { key: 'maxLines', kind: 'number' }],
  'callout-overuse': [{ key: 'calloutOveruse', kind: 'switch', choices: ['true', 'false'] }, { key: 'maxCalloutsPerSection', kind: 'number' }, { key: 'maxCalloutShare', kind: 'number' }],
  'chart-caption': [{ key: 'chartCaption', kind: 'switch', choices: ['true', 'false'] }],
  'list-sequence': [{ key: 'listSequence', kind: 'switch', choices: ['true', 'false'] }],
  'footnote-overuse': [{ key: 'footnoteOveruse', kind: 'switch', choices: ['true', 'false'] }, { key: 'maxNotesPerHundredWords', kind: 'number' }, { key: 'maxNoteWords', kind: 'number' }],
  'heading-repeats-title': [{ key: 'headingRepeatsTitle', kind: 'switch', choices: ['true', 'false'] }],
  'future-tense': [{ key: 'futureTense', kind: 'switch', choices: ['true', 'false'] }],
  'latin-abbreviations': [{ key: 'latinAbbreviations', kind: 'switch', choices: ['true', 'false'] }, { key: 'latinKeep', kind: 'list' }],
  'list-lead-in': [{ key: 'listLeadIn', kind: 'switch', choices: ['true', 'false'] }],
  'video-captions': [{ key: 'videoCaptions', kind: 'switch', choices: ['true', 'false'] }],
  contractions: [{ key: 'contractions', kind: 'choice', choices: CONTRACTION_STYLES }],
  'alt-redundant': [{ key: 'altRedundant', kind: 'switch', choices: ['true', 'false'] }, { key: 'altRedundantAdd', kind: 'list' }, { key: 'altRedundantRemove', kind: 'list' }],
  'link-target-mismatch': [{ key: 'linkTargetMismatch', kind: 'switch', choices: ['true', 'false'] }],
  'image-format': [{ key: 'imageFormat', kind: 'switch', choices: ['true', 'false'] }, { key: 'maxGifKB', kind: 'number' }],
  'heading-form': [{ key: 'headingForm', kind: 'choice', choices: HEADING_FORMS }],
  'equation-description': [{ key: 'equationDescription', kind: 'switch', choices: ['true', 'false'] }],
  'time-relative': [{ key: 'timeRelative', kind: 'switch', choices: ['true', 'false'] }, { key: 'timeRelativeAdd', kind: 'list' }, { key: 'timeRelativeRemove', kind: 'list' }],
};

const KIND = Object.fromEntries(Object.values(RULE_OPTIONS).flat().map((option) => [option.key, option.kind]));
const words = (raw) => raw.split(/[,\n]/).map((word) => word.trim()).filter(Boolean);

/** What `rule` flags, as lint --rules says it; '' for a rule with no meaning written. */
export const meaningOf = (rule) => LINT_RULES[rule]?.[0] ?? '';

// An option's value as its box shows it: a list joined with commas, a dictionary's words one per line.
function shownValue(kind, value) {
  if (value === undefined) return '';
  if (kind === 'list') return value.join(', ');
  if (kind === 'dictionary') return value.flat().join('\n');
  return `${value}`;
}

/** `rule`'s option boxes under parsed `config` (null: the defaults): [{ key, kind, choices?, value }], value as its box shows it. */
export function optionsOf(config, rule) {
  const lint = config?.lint ?? {};
  return (RULE_OPTIONS[rule] ?? []).map((option) => ({ ...option, value: shownValue(option.kind, lint[option.key]) }));
}

// A box's `raw` text as the value written under its key; undefined unsets the key. A number that is not one
// is written as typed, so the reader names lint.<key> in its message.
function written(kind, raw) {
  const text = raw.trim();
  if (text === '') return undefined;
  if (kind === 'number') return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : text;
  if (kind === 'switch') return text === 'true' ? true : text === 'false' ? false : text;
  if (kind === 'list') return words(text);
  if (kind === 'dictionary') return [words(text)];
  return text;
}

/** Valid settings `text` with lint.`key` set from its box's `raw` text ('' unsets it, so the profile's value applies), written against its profile. */
export function withRuleOption(text, key, raw) {
  const data = /\S/.test(text) ? JSON.parse(text) : {};
  const lint = { ...(data.lint ?? {}) };
  const value = written(KIND[key], raw);
  if (value === undefined || (Array.isArray(value) && !value.flat().length)) delete lint[key];
  else lint[key] = value;
  return settingsText({ ...data, lint }, profileOf(text));
}
