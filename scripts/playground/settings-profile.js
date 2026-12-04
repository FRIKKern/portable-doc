// The Settings pane's profile: the strict or relaxed profile init --profile writes (the same table as
// portable-doc.json's extends), each lint rule's severity against it, and the settings text written as
// { "extends": "<profile>", ... only what differs }. Plain functions: the tests run them without a browser.
import { PROFILES } from '../../packages/cli/config-extends.js';
import { OFF_BY_DEFAULT, RULES } from '../../packages/cli/lint-core.js';
import { lintOptionsOf } from './settings.js';

/** The profiles the picker offers, besides none. */
export const PROFILE_NAMES = Object.keys(PROFILES);

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (data) => Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'extends'));
const dataOf = (text) => (/\S/.test(text) ? JSON.parse(text) : {});

/** The built-in profile settings `text` extends; '' when it extends none, or is blank or not JSON. */
export function profileOf(text) {
  try {
    const data = dataOf(text);
    return isMap(data) && Object.hasOwn(PROFILES, data.extends) ? data.extends : '';
  } catch {
    return '';
  }
}

/** The keys of `config` whose value differs from `base`'s: objects compared key by key, a list or value whole; an object left empty is dropped. */
export function differences(config, base = {}) {
  const out = {};
  for (const [key, value] of Object.entries(config)) {
    if (isMap(value)) {
      const inner = differences(value, isMap(base[key]) ? base[key] : {});
      if (Object.keys(inner).length) out[key] = inner;
    } else if (JSON.stringify(value) !== JSON.stringify(base[key])) out[key] = value;
  }
  return out;
}

/** `data`'s own keys (a portable-doc.json; its extends left out) as settings text extending `profile` ('' none) with only what differs from it; '' when nothing is left. */
export function settingsText(data, profile) {
  const mine = differences(own(data), profile ? PROFILES[profile].config : {});
  if (!profile && !Object.keys(mine).length) return '';
  return JSON.stringify(profile ? { extends: profile, ...mine } : mine, null, 2);
}

/** The picker's choice: valid settings `text` started again from `profile` ('' none), keeping its own keys that differ from it. */
export const withProfile = (text, profile) => settingsText(dataOf(text), profile);

/** The portable-doc.json the Save button writes for valid settings `text`: its profile as extends, then only the differences. */
export const exported = (text) => settingsText(dataOf(text), profileOf(text)) || '{}';

// A lint rule's severity under a parsed config (null: the defaults): off when ignore, only or severity leaves it out.
const levels = (config) => {
  const { skip } = lintOptionsOf(config);
  const severity = config?.lint?.severity ?? {};
  return (rule) => (skip.has(rule) ? 'off' : severity[rule] ?? 'warning');
};

/** The Rules table: [{ rule, severity, profile, changed }], each rule's severity under parsed `config` and under `profile` ('' the defaults). */
export function ruleRows(config, profile) {
  const mine = levels(config);
  const theirs = levels(profile ? PROFILES[profile].config : null);
  return RULES.map((rule) => ({ rule, severity: mine(rule), profile: theirs(rule), changed: mine(rule) !== theirs(rule) }));
}

/** Valid settings `text` with `rule` at `level` (lint.severity, and out of lint.ignore unless off), written against its profile; a rule off by default keeps its warning. */
export function withRuleLevel(text, rule, level) {
  const data = dataOf(text);
  const profile = profileOf(text);
  const lint = { ...(data.lint ?? {}), severity: { ...(data.lint?.severity ?? {}), [rule]: level } };
  if (level === 'warning' && !OFF_BY_DEFAULT.has(rule) && !(profile && PROFILES[profile].config.lint?.severity?.[rule])) delete lint.severity[rule];
  if (lint.ignore && level !== 'off') lint.ignore = lint.ignore.filter((name) => name !== rule);
  return settingsText({ ...data, lint }, profile);
}
