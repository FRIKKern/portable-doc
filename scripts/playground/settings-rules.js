// The Settings' Rules table: one row per lint rule, in lint's order, with what it flags (lint-meaning.js,
// the table lint --rules reads, so a new rule shows with no change here), its severity and its options.
// Each change is written back into the settings text as portable-doc.json, which readSettings then checks
// with the CLI's strict reader. Plain functions: the tests run them without a browser.
import { SEVERITIES } from '../../packages/cli/config-parse.js';
import { HEADING_CASES } from '../../packages/cli/lint-case.js';
import { RULES } from '../../packages/cli/lint-core.js';
import { LINT_RULES } from '../../packages/cli/lint-meaning.js';
import { SETTINGS_CAP_BYTES } from './settings.js';
import { overCap } from './share.js';

export { SEVERITIES };

/**
 * Each rule's options: the portable-doc.json lint key and how the table edits it: `number` a whole
 * number, `choice` one of `choices` ('' leaves it unset), `list` words split at commas and line breaks,
 * `dictionary` a pasted word list, written as one of lint.dictionaries' lists.
 */
export const RULE_OPTIONS = {
  'long-paragraph': [{ key: 'maxWords', kind: 'number' }],
  'long-sentence': [{ key: 'maxSentenceWords', kind: 'number' }],
  'heading-case': [{ key: 'headingCase', kind: 'choice', choices: HEADING_CASES }],
  spelling: [{ key: 'dictionaries', kind: 'dictionary' }, { key: 'words', kind: 'list' }],
  'tag-unknown': [{ key: 'tags', kind: 'list' }],
  'link-domain': [{ key: 'domains', kind: 'list' }],
};

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const words = (raw) => raw.split(/[,\n]/).map((w) => w.trim()).filter(Boolean);

// The text's data and its lint object, as they are, even when the reader refuses them; null when the
// text is not a JSON object (or is past the settings cap), so the table has nothing to edit.
function dataOf(text) {
  if (!/\S/.test(text)) return { data: {}, lint: {} };
  if (overCap(text, SETTINGS_CAP_BYTES)) return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const lint = isMap(data) ? (data.lint ?? {}) : null;
  return isMap(lint) ? { data, lint } : null;
}

// An option's value as its box shows it.
function shownValue(option, value) {
  if (value === undefined) return '';
  if (option.kind === 'list') return Array.isArray(value) ? value.join(', ') : '';
  if (option.kind === 'dictionary') return Array.isArray(value) ? value.flatMap((d) => (Array.isArray(d) ? d : [])).join('\n') : '';
  return `${value}`;
}

// What a rule's severity is under `lint`: off when ignore or only leaves it out, else what lint.severity sets, else warning.
function severityOf(lint, rule) {
  const left = Array.isArray(lint.only) ? !lint.only.includes(rule) : Array.isArray(lint.ignore) && lint.ignore.includes(rule);
  if (left) return 'off';
  const set = isMap(lint.severity) ? lint.severity[rule] : undefined;
  return SEVERITIES.includes(set) ? set : 'warning';
}

/**
 * The table for settings `text`: [{ rule, meaning, severity, options: [{ key, kind, choices?, value }] }], one row
 * per rule in lint's order, value as its box shows it; null when the text is not a JSON object to edit.
 */
export function rulesTable(text) {
  const read = dataOf(text);
  if (!read) return null;
  return RULES.map((rule) => ({
    rule,
    meaning: LINT_RULES[rule]?.[0] ?? rule,
    severity: severityOf(read.lint, rule),
    options: (RULE_OPTIONS[rule] ?? []).map((option) => ({ ...option, value: shownValue(option, read.lint[option.key]) })),
  }));
}

// `text` with `change` made to a copy of its lint object, laid out as portable-doc.json; an empty lint
// is left out, and settings left empty are ''. Text the table cannot edit comes back as it is.
function edited(text, change) {
  const read = dataOf(text);
  if (!read) return text;
  const lint = { ...read.lint };
  change(lint);
  const data = { ...read.data, lint };
  if (!Object.keys(lint).length) delete data.lint;
  return Object.keys(data).length ? JSON.stringify(data, null, 2) : '';
}

/**
 * Settings `text` with `rule` at `level` (error, warning or off): written to lint.severity (warning, the
 * default, by leaving the rule out), the rule taken out of lint.ignore, and added to lint.only when that
 * leaves it out and the level is not off.
 */
export function withRuleSeverity(text, rule, level) {
  return edited(text, (lint) => {
    if (Array.isArray(lint.ignore)) {
      lint.ignore = lint.ignore.filter((r) => r !== rule);
      if (!lint.ignore.length) delete lint.ignore;
    }
    if (level !== 'off' && Array.isArray(lint.only) && !lint.only.includes(rule)) lint.only = lint.only.concat(rule);
    const severity = isMap(lint.severity) ? { ...lint.severity } : {};
    if (level === 'warning') delete severity[rule];
    else severity[rule] = level;
    if (Object.keys(severity).length) lint.severity = severity;
    else delete lint.severity;
  });
}

/**
 * Settings `text` with the option `key` (a RULE_OPTIONS key) set from its box's `raw` text: blank unsets it;
 * a number box's digits become a number, anything else stays text so the reader names what is wrong.
 */
export function withRuleOption(text, key, raw) {
  const option = Object.values(RULE_OPTIONS).flat().find((o) => o.key === key);
  if (!option) return text;
  return edited(text, (lint) => {
    const trimmed = raw.trim();
    let value;
    if (option.kind === 'list') value = words(raw).length ? words(raw) : undefined;
    else if (option.kind === 'dictionary') value = words(raw).length ? [words(raw)] : undefined;
    else if (option.kind === 'number') value = trimmed === '' ? undefined : /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
    else value = trimmed === '' ? undefined : trimmed;
    if (value === undefined) delete lint[key];
    else lint[key] = value;
  });
}
