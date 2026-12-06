// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --style-guide`: the team's writing rules as a doc, built from portable-doc.json's lint
// section and each rule's meaning, options and example (check-sarif.js), so the written guide never drifts
// from what lint enforces. The doc holds no date, so --check can compare it with the one written before.

import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { LINT_EXAMPLES, LINT_OPTIONS } from './check-sarif.js';
import { offRules } from './config-parse.js';
import { MAX_SENTENCE_WORDS, MAX_WORDS, RULES } from './lint-core.js';
import { ruleInfo } from './lint-explain.js';
import { writeFileGiven } from './inside-folder.js';
import { UsageError, jsonText, readUtf8, writeWords } from './shared.js';
import { shown } from './words.js';

/** The guide's sections, in order; a rule not named by the first five is structure. */
export const CATEGORIES = ['headings', 'links', 'images', 'wording', 'structure', 'accessibility'];
const WORDING = new Set(['long-paragraph', 'long-sentence', 'repeated-word', 'spelling', 'terms', 'typography', 'date-format', 'future-tense', 'latin-abbreviations', 'contractions', 'emphasis-overuse', 'literal-markdown']);
const ACCESSIBILITY = new Set(['table-head', 'table-wide', 'hidden-characters']);

/** The section rule `rule` goes in. */
export function categoryOf(rule) {
  if (WORDING.has(rule)) return 'wording';
  if (ACCESSIBILITY.has(rule)) return 'accessibility';
  if (/^(heading-|section-|duplicate-anchor$|linked-heading-id$|id-style$)/.test(rule)) return 'headings';
  if (/^(link-|bare-url$|insecure-link$)/.test(rule)) return 'links';
  if (/^(image-|alt-|video-|chart-)/.test(rule)) return 'images';
  return 'structure';
}

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const heading = (level, value) => ({ type: 'heading', level, content: [text(value)] });
const cell = (value) => [text(value)];
const capital = (word) => word[0].toUpperCase() + word.slice(1);
const valueText = (v) => (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));

// What an option says as configured: the two word limits in words, the rest as their key and value.
function optionLine({ key, meaning, default: fallback }, lint) {
  const set = lint[key];
  if (key === 'maxSentenceWords') return `Sentences of at most ${set ?? MAX_SENTENCE_WORDS} words.`;
  if (key === 'maxWords') return `Paragraphs of at most ${set ?? MAX_WORDS} words.`;
  return `${meaning} lint.${key}: ${set === undefined ? `${fallback} (the default)` : valueText(set)}.`;
}

/** Why `rule` is off under `lint`, or null when it is on. */
function offWhy(rule, lint, skip) {
  if (lint.severity?.[rule] === 'off') return 'lint.severity sets it off';
  if (skip.has(rule)) return lint.only ? 'not in lint.only' : 'in lint.ignore';
  const needs = ruleInfo(rule).offUntil;
  const set = needs ? lint[needs.slice('lint.'.length)] : true;
  return set === undefined || set === false ? `off until portable-doc.json sets ${needs}` : null;
}

// A rule whose rows carry their own severity when lint.severity does not set it (lint-banned-words.js).
const OWN_SEVERITY = { 'banned-words': 'error' };

/** The rule's own section: what it flags, its fix, severity, options, the team's words, and an example failing and passing. */
function ruleBlocks(rule, lint) {
  const info = ruleInfo(rule);
  const ex = LINT_EXAMPLES[rule];
  const blocks = [heading(3, rule), para(`${info.short}.`), para(info.help), para(`Severity: ${lint.severity?.[rule] ?? OWN_SEVERITY[rule] ?? 'warning'}.`)];
  for (const option of LINT_OPTIONS[rule] ?? []) if (!(rule === 'terms' && option.key === 'terms')) blocks.push(para(optionLine(option, lint)));
  if (rule === 'terms' && lint.terms && typeof lint.terms === 'object') {
    blocks.push(para('The team writes:'), { type: 'table', head: [cell('Instead of'), cell('Write')], rows: Object.entries(lint.terms).map(([from, to]) => [cell(from), cell(String(to))]) });
  }
  const example = (label, b) => [para(label), { type: 'code', lang: 'markdown', value: toMarkdown({ blocks: structuredClone(b) }).trimEnd() }];
  return [...blocks, ...example('Fails:', ex.fails), ...example('Passes:', ex.fixed)];
}

/**
 * The style guide doc for `config` (readConfig's, or null): a section per category with each rule on, a
 * last section listing the rules off and why (lint.severity off, lint.ignore, lint.only, a key unset).
 */
export function styleGuide(config) {
  const lint = config?.lint ?? {};
  const out = offRules(new Set(lint.only ? RULES.filter((r) => !lint.only.includes(r)) : lint.ignore ?? []), lint.severity);
  const off = RULES.map((rule) => ({ rule, why: offWhy(rule, lint, out) })).filter((r) => r.why);
  const on = RULES.filter((rule) => !off.some((r) => r.rule === rule));
  let blocks = [para(`Written by portable-doc lint --style-guide from portable-doc.json: ${on.length} rules on, ${off.length} off. Change the config, then run it again; lint --style-guide --check fails until you do.`)];
  for (const category of CATEGORIES) {
    const rules = on.filter((rule) => categoryOf(rule) === category);
    if (rules.length) blocks = blocks.concat([heading(2, capital(category))], rules.flatMap((rule) => ruleBlocks(rule, lint)));
  }
  if (off.length) blocks.push(heading(2, 'Rules off'), { type: 'list', items: off.map((r) => ({ content: [text(`${r.rule}: ${r.why}`)] })) });
  return { title: 'Writing style', meta: { generated: true }, blocks };
}

// The -o file's text, or null when there is none yet.
function written(file) {
  try {
    return readUtf8(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Whether two JSON texts hold the same value, whatever their spacing; text that is not JSON is not the guide.
function sameJson(a, b) {
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
}

const ASKS = ['styleGuide', 'output', 'check', 'configFile', 'configProfile'];

/**
 * lint --style-guide: print the guide, write it with -o, or with --check exit 1 when the -o file is not the
 * guide portable-doc.json makes now (missing, or the config changed since), 0 when it is.
 */
export function styleGuideRun(opts, files, config, io) {
  const other = Object.keys(opts).find((k) => !ASKS.includes(k));
  if (files.length || other) throw new UsageError('--style-guide takes no file and no flag but -o, --check, --config and --config-profile');
  if (opts.check && (opts.output === undefined || opts.output === '-')) throw new UsageError('--check compares the guide with the file -o names, so give -o <file>');
  const text = jsonText(styleGuide(config));
  if (opts.output === undefined || opts.output === '-') return io.stdout(text), 0;
  const name = shown(path.relative('.', opts.output) || opts.output);
  try {
    if (opts.check) {
      const now = written(opts.output);
      if (now !== null && sameJson(now, text)) return io.stdout(`${name} is current with portable-doc.json\n`), 0;
      io.stderr(`${name} ${now === null ? 'is not written yet' : 'is out of date with portable-doc.json'}; run portable-doc lint --style-guide -o ${name}\n`);
      return 1;
    }
    writeFileGiven(opts.output, text);
  } catch (error) {
    io.stderr(`portable-doc lint: ${name}: ${writeWords(error)}\n`);
    return 2;
  }
  return 0;
}
