// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --style-guide`: the team's writing rules as a doc, built from portable-doc.json's lint
// section and each rule's meaning and example (lint-meaning.js, check-sarif.js), so the guide never drifts.

import fs from 'node:fs';
import { toMarkdown } from '@portable-doc/text';
import { LINT_EXAMPLES, LINT_RULES } from './check-sarif.js';
import { HEADING_MAX_WORDS, MAX_SENTENCE_WORDS, MAX_WORDS, RULES } from './lint-core.js';
import { ruleInfo } from './lint-explain.js';
import { jsonText, writeWords } from './shared.js';
import { shown } from './words.js';

/** Each rule's group, in the guide's order; a rule in none goes under Other. */
const GROUPS = {
  Headings: 'heading-jump heading-empty heading-case heading-punctuation heading-long heading-repeats-title duplicate-anchor linked-heading-id section-empty',
  Links: 'link-words bare-url link-vague insecure-link link-domain link-self link-local link-empty link-target-mismatch',
  Images: 'image-alt alt-filename alt-repeated alt-long alt-redundant image-heavy image-format',
  Wording: 'long-paragraph long-sentence repeated-word spelling terms date-format typography future-tense latin-abbreviations contractions emphasis-overuse literal-markdown',
  Structure: 'empty-paragraph footnote-unused footnote-missing tag-unknown code-language callout-empty list-single-item table-wide id-style code-long callout-overuse list-sequence list-lead-in footnote-overuse api-endpoint-params',
  Accessibility: 'table-head link-ambiguous chart-caption video-captions',
};
const groupOf = (rule) => Object.keys(GROUPS).find((g) => GROUPS[g].split(' ').includes(rule)) ?? 'Other';

// A setting a reader takes in at a glance, in words; any other is shown as portable-doc.json holds it.
const SAID = { maxWords: (n) => `Paragraphs of at most ${n} words.`, maxSentenceWords: (n) => `Sentences of at most ${n} words.`, headingMaxWords: (n) => `Headings of at most ${n} words.` };
const DEFAULTS = { maxWords: MAX_WORDS, maxSentenceWords: MAX_SENTENCE_WORDS, headingMaxWords: HEADING_MAX_WORDS };
const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The settings rule's meaning names (lint.maxLines, --max-words) as [key, value]: the config's value, else lint's default. */
function settingsOf(rule, lint) {
  const words = LINT_RULES[rule].join(' ');
  const keys = [...new Set([...Object.keys(DEFAULTS), ...Object.keys(lint)])].filter((k) => k !== 'terms' && k !== 'severity');
  return keys.filter((k) => new RegExp(`(?:lint\\.${k}|--${kebab(k)})(?![\\w-])`).test(words)).map((k) => [k, lint[k] ?? DEFAULTS[k]]).filter(([, v]) => v !== undefined);
}

/** Whether lint runs `rule` under this lint section: not skipped, and its setting given when it is off until one is. */
function isOn(rule, lint, skip) {
  if (skip.has(rule)) return false;
  const key = ruleInfo(rule).offUntil?.slice('lint.'.length);
  return key === undefined || (lint[key] !== undefined && lint[key] !== false);
}

const heading = (level, text) => ({ type: 'heading', level, text });
const para = (text) => ({ type: 'paragraph', text });
const example = (blocks) => ({ type: 'code', lang: 'markdown', value: toMarkdown(structuredClone(blocks)).trim() });

/** One rule's blocks: its name, meaning and fix, severity and settings, the team's terms as a table, then an example failing and passing. */
function ruleBlocks(rule, lint) {
  const [short, help] = LINT_RULES[rule];
  const settings = settingsOf(rule, lint).map(([k, v]) => (SAID[k] ? SAID[k](v) : `lint.${k}: ${JSON.stringify(v)}.`));
  const out = [heading(3, rule), para(`${short}. ${help}`), para([`Severity: ${lint.severity?.[rule] ?? 'warning'}.`, ...settings].join(' '))];
  if (rule === 'terms') out.push({ type: 'table', head: ['Instead of', 'Write'], rows: Object.entries(lint.terms ?? {}).map(([from, to]) => [from, to]) });
  const ex = LINT_EXAMPLES[rule];
  out.push(para('Not this:'), example(ex.fails), para('But this:'), example(ex.fixed));
  return out;
}

/**
 * The style guide for portable-doc.json's `lint` section (readConfig's), `skip` the rules lint.ignore, lint.only
 * and lint.severity's off ones leave out: a section per group of rules lint runs, then the rules it does not.
 * meta.generated is true: lint --style-guide writes it, and --check holds the written file to it.
 */
export function styleGuide(lint = {}, skip = new Set()) {
  const blocks = [para("The team's writing rules, as portable-doc.json's lint section sets them. portable-doc lint --style-guide writes this doc, so change portable-doc.json and write it again rather than edit it.")];
  for (const group of [...Object.keys(GROUPS), 'Other']) {
    const rules = RULES.filter((r) => groupOf(r) === group && isOn(r, lint, skip));
    if (rules.length) blocks.push(heading(2, group));
    for (const r of rules) for (const b of ruleBlocks(r, lint)) blocks.push(b);
  }
  const off = RULES.filter((r) => !isOn(r, lint, skip));
  if (off.length) blocks.push(heading(2, 'Rules not in use'), para('lint leaves these out: off in lint.severity or lint.ignore, outside lint.only, or waiting for the setting they need.'), { type: 'list', ordered: false, items: off.map((r) => `${r}: ${LINT_RULES[r][0]}`) });
  return { title: 'Writing style', meta: { generated: true }, blocks };
}

function readOrNull(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// The written guide is current when it parses to the same doc, however it is laid out.
function sameJson(text, doc) {
  try {
    return JSON.stringify(JSON.parse(text)) === JSON.stringify(doc);
  } catch {
    return false;
  }
}

/** --style-guide: print the guide, or write it to `output`; with `check`, write nothing and exit 1 when the file is missing or differs. */
export function styleGuideRun(doc, output, check, io) {
  if (output === undefined || output === '-') return io.stdout(jsonText(doc)), 0;
  if (check) {
    const text = readOrNull(output);
    if (text !== null && sameJson(text, doc)) return 0;
    io.stderr(`${shown(output)}: ${text === null ? 'missing' : 'out of date with portable-doc.json'}; run portable-doc lint --style-guide -o ${shown(output)}\n`);
    return 1;
  }
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    io.stderr(`portable-doc lint: ${shown(output)}: ${writeWords(error)}\n`);
    return 2;
  }
  return 0;
}
