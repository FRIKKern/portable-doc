// SPDX-License-Identifier: Apache-2.0
// lint --rules and lint --explain <rule>: every rule in RULES has its meaning, fix and a checked
// example in check --sarif's one rule table, and lint prints them without the docs site.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINT_EXAMPLES, LINT_RULES } from './check-sarif.js';
import { main } from './index.js';
import { RULES, lint } from './lint-core.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const FIXED_BY_FIX = ['heading-jump', 'image-alt', 'empty-paragraph', 'linked-heading-id', 'repeated-word', 'heading-case', 'tag-unknown', 'heading-punctuation', 'list-single-item', 'date-format', 'literal-markdown', 'code-language', 'typography', 'terms', 'link-vague', 'id-style', 'list-sequence', 'heading-repeats-title', 'future-tense', 'latin-abbreviations', 'api-endpoint-params', 'link-empty', 'contractions', 'alt-redundant', 'hidden-characters'];

test('every rule in RULES has a meaning, a fix, an example that fails with exactly that rule and a fixed form that passes', () => {
  assert.deepEqual(Object.keys(LINT_RULES).sort(), [...RULES].sort());
  assert.deepEqual(Object.keys(LINT_EXAMPLES).sort(), [...RULES].sort());
  for (const rule of RULES) {
    const [short, help] = LINT_RULES[rule];
    assert.ok(short && help, `${rule}: no meaning or fix`);
    const { fails, fixed, options = {} } = LINT_EXAMPLES[rule];
    assert.deepEqual([...new Set(lint(structuredClone(fails), String, options).map((p) => p.rule))], [rule], `${rule}: failing example`);
    assert.deepEqual(lint(structuredClone(fixed), String, options), [], `${rule}: fixed example`);
  }
});

test('lint --rules lists every rule in RULES, in order, with --fix on just the rules lint --fix repairs', async () => {
  const r = await call(['lint', '--rules']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n').slice(0, RULES.length);
  assert.deepEqual(lines.map((l) => l.split(/\s+/)[0]), RULES);
  for (const [n, rule] of RULES.entries()) {
    assert.equal(/^\S+\s+--fix\s/.test(lines[n]), FIXED_BY_FIX.includes(rule), `${rule}: --fix column`);
    assert.ok(lines[n].includes(LINT_RULES[rule][0]), `${rule}: no meaning`);
  }
  assert.match(lines[RULES.indexOf('heading-case')], /\(off until portable-doc\.json sets lint\.headingCase\)$/);
  assert.doesNotMatch(lines[RULES.indexOf('table-head')], /off until/);
  assert.match(lines[RULES.indexOf('section-empty')], /^section-empty\s{3,}A heading has nothing under it .*\(off until portable-doc\.json sets lint\.sectionEmpty\)$/);
  assert.match(lines[RULES.indexOf('code-long')], /^code-long\s{3,}With portable-doc\.json lint\.codeLong true, a code or terminal block .*\(off until portable-doc\.json sets lint\.codeLong\)$/);
  assert.match(lines[RULES.indexOf('callout-overuse')], /^callout-overuse\s{3,}With portable-doc\.json lint\.calloutOveruse true, a section holds more than .*\(off until portable-doc\.json sets lint\.calloutOveruse\)$/);
  assert.match(lines[RULES.indexOf('future-tense')], /^future-tense\s+--fix\s+With portable-doc\.json lint\.futureTense true, "will" before a verb .*\(off until portable-doc\.json sets lint\.futureTense\)$/);
  assert.match(lines[RULES.indexOf('link-target-mismatch')], /^link-target-mismatch\s{3,}With portable-doc\.json lint\.linkTargetMismatch true, an internal link .*\(off until portable-doc\.json sets lint\.linkTargetMismatch\)$/);
  assert.match(lines[RULES.indexOf('heading-form')], /^heading-form\s{3,}With portable-doc\.json lint\.headingForm set, a heading opens .*\(off until portable-doc\.json sets lint\.headingForm\)$/);
  assert.match(lines[RULES.indexOf('banned-words')], /^banned-words\s{3,}With portable-doc\.json lint\.bannedWords set, a word or phrase the team must never publish, .*\(off until portable-doc\.json sets lint\.bannedWords\)$/);
  assert.match(lines[RULES.indexOf('equation-description')], /^equation-description\s{3,}With portable-doc\.json lint\.equationDescription true, a display equation .*\(off until portable-doc\.json sets lint\.equationDescription\)$/);
  assert.match(lines[RULES.indexOf('time-relative')], /^time-relative\s{3,}With portable-doc\.json lint\.timeRelative true, a word that goes stale .*\(off until portable-doc\.json sets lint\.timeRelative\)$/);
  assert.match(lines[RULES.indexOf('chart-caption')], /^chart-caption\s{3,}A chart, bar-chart or diagram has no caption .*\(off until portable-doc\.json sets lint\.chartCaption\)$/);
  assert.match(lines[RULES.indexOf('list-sequence')], /^list-sequence\s+--fix\s+With portable-doc\.json lint\.listSequence true, a bullet list .*\(off until portable-doc\.json sets lint\.listSequence\)$/);
  assert.match(lines[RULES.indexOf('footnote-overuse')], /^footnote-overuse\s{3,}With portable-doc\.json lint\.footnoteOveruse true, a section .*\(off until portable-doc\.json sets lint\.footnoteOveruse\)$/);
  assert.match(lines[RULES.indexOf('heading-repeats-title')], /^heading-repeats-title\s+--fix\s+With portable-doc\.json lint\.headingRepeatsTitle true .*\(off until portable-doc\.json sets lint\.headingRepeatsTitle\)$/);
  assert.match(lines[RULES.indexOf('latin-abbreviations')], /^latin-abbreviations\s+--fix\s+With portable-doc\.json lint\.latinAbbreviations true, .*\(off until portable-doc\.json sets lint\.latinAbbreviations\)$/);
  assert.match(lines[RULES.indexOf('image-format')], /^image-format\s{3,}With portable-doc\.json lint\.imageFormat true, an image is BMP, TIFF, HEIC or HEIF .*\(off until portable-doc\.json sets lint\.imageFormat\)$/);
  assert.match(lines[RULES.indexOf('list-lead-in')], /^list-lead-in\s{3,}With portable-doc\.json lint\.listLeadIn true, a list, checklist or table .*\(off until portable-doc\.json sets lint\.listLeadIn\)$/);
  assert.match(lines[RULES.indexOf('video-captions')], /^video-captions\s{3,}A video has no captions track .*\(off until portable-doc\.json sets lint\.videoCaptions\)$/);
  assert.match(lines[RULES.indexOf('contractions')], /^contractions\s+--fix\s+With portable-doc\.json lint\.contractions set, a contraction .*\(off until portable-doc\.json sets lint\.contractions\)$/);
  assert.match(lines[RULES.indexOf('alt-redundant')], /^alt-redundant\s+--fix\s+With portable-doc\.json lint\.altRedundant true .*\(off until portable-doc\.json sets lint\.altRedundant\)$/);
  assert.match(lines[RULES.indexOf('emphasis-overuse')], /^emphasis-overuse\s+A paragraph .*\(off until portable-doc\.json sets lint\.maxShare\)$/);
  for (const rule of ['alt-repeated', 'link-self', 'heading-long', 'link-local', 'table-wide', 'image-heavy']) assert.doesNotMatch(lines[RULES.indexOf(rule)], /^\S+\s+--fix\s|off until/, `${rule}: not fixable, always on`);
  const json = JSON.parse((await call(['lint', '--rules', '--json'])).stdout);
  assert.deepEqual(json.map((j) => j.rule), RULES);
  assert.deepEqual(json.filter((j) => j.fix).map((j) => j.rule).sort(), [...FIXED_BY_FIX].sort());
  assert.deepEqual(json.find((j) => j.rule === 'table-head'), { rule: 'table-head', short: LINT_RULES['table-head'][0], help: LINT_RULES['table-head'][1], fix: false, offUntil: null });
});

test('lint --explain table-head prints its meaning, its fix, a failing doc with what lint prints for it, and the doc fixed', async () => {
  const r = await call(['lint', '--explain', 'table-head']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith(`table-head: ${LINT_RULES['table-head'][0]}.\nFix: ${LINT_RULES['table-head'][1]}\nlint --fix leaves it to you`), r.stdout);
  assert.match(r.stdout, /\nFails:\n\{\n {2}"blocks": \[/);
  assert.match(r.stdout, /\nportable-doc lint doc\.json prints:\ndoc\.json: table-head at \/blocks\/0: the table has 3 rows and no head row/);
  assert.match(r.stdout, /\nFixed:\n\{\n {2}"blocks": \[\n {4}\{\n {6}"type": "table",\n {6}"head": \[/);
  const json = JSON.parse((await call(['lint', '--explain=table-head', '--json'])).stdout);
  assert.equal(json.rule, 'table-head');
  assert.deepEqual(json.example.fixed, { blocks: LINT_EXAMPLES['table-head'].fixed });
  assert.deepEqual(json.example.problems.map((p) => p.rule), ['table-head']);
  const off = await call(['lint', '--explain', 'heading-case']);
  assert.match(off.stdout, /lint --fix repairs it\.\nOff until portable-doc\.json sets lint\.headingCase\.\n\nFails, with this portable-doc\.json:\n\{\n {2}"lint": \{\n {4}"headingCase": "sentence"/);
});

test('lint --explain tabel-head is a usage error naming table-head; --rules and --explain take no file or other flag', async () => {
  const typo = await call(['lint', '--explain', 'tabel-head']);
  assert.equal(typo.status, 2);
  assert.equal(typo.stdout, '');
  assert.match(typo.stderr, /unknown rule tabel-head in --explain; did you mean table-head\?/);
  assert.match((await call(['lint', '--explain', 'nothing-like-it'])).stderr, /the rules: heading-jump, image-alt, /);
  for (const args of [['--rules', 'notes.json'], ['--rules', '--explain', 'terms'], ['--explain', 'terms', '--fix'], ['--rules', '--no-config']]) {
    assert.equal((await call(['lint', ...args])).status, 2, args.join(' '));
  }
});
