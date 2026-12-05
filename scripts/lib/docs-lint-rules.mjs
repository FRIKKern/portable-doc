// The docs site's Lint rules page: one section per lint rule (packages/cli/lint-core.js RULES), with
// its id as the anchor, what it flags and its fix from check --sarif's rule metadata, a small doc
// that fails it with what lint prints for it, the doc fixed, and whether lint --fix repairs it.
// The lint lines and the --fix note are computed here at build time, never pasted; an example that
// does not fail with exactly its rule, or a fix that does not pass, makes the build throw. Each rule's
// options (LINT_OPTIONS) get a table and a portable-doc.json snippet that the config reader must accept,
// and a key the reader takes under "lint" that no rule lists, or the reverse, makes the build throw too.
import fs from 'node:fs';
import path from 'node:path';
import { LINT_ALL_OPTIONS, LINT_EXAMPLES as EXAMPLES, LINT_OPTIONS, LINT_RULES } from '../../packages/cli/check-sarif.js';
import { LINT_KEYS, parseConfig } from '../../packages/cli/config-parse.js';
import { RULES, lint } from '../../packages/cli/lint-core.js';
import { ruleInfo } from '../../packages/cli/lint-explain.js';
import { fixDoc } from '../../packages/cli/lint-fix-core.js';
import { fixTitleHeading } from '../../packages/cli/lint-heading-title.js';
import { altRedundantOptions } from '../../packages/cli/lint-alt-redundant.js';
import { fixIdStyle } from '../../packages/cli/lint-id-style.js';
import { fixTags } from '../../packages/cli/lint-tags.js';
import { shown } from '../../packages/cli/words.js';

/** Each rule's example, kept with check --sarif's rule metadata so lint --explain prints the same ones. */
export { EXAMPLES };

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const clone = (value) => JSON.parse(JSON.stringify(value));
// An example's doc: its blocks, under its title when it has one (heading-repeats-title).
const json = (blocks, title) => JSON.stringify(title === undefined ? { blocks } : { title, blocks }, null, 2);

/**
 * One rule's example worked through: { rule, lines (what lint prints for the failing doc), fixes
 * (what lint --fix names on stderr), repairs (lint --fix leaves no problem of the rule) }. Throws when
 * the failing doc gives anything but its rule, or the fixed doc gives any problem.
 */
export function workedExample(rule, example = EXAMPLES[rule]) {
  if (!example) throw new Error(`lint rule ${rule}: no example on the Lint rules page`);
  const options = example.options ?? {};
  const problems = lint(clone(example.fails), shown, options);
  const got = [...new Set(problems.map((p) => p.rule))];
  if (got.length !== 1 || got[0] !== rule) throw new Error(`lint rule ${rule}: its example gives ${got.join(', ') || 'no problem'}`);
  const left = lint(clone(example.fixed), shown, options);
  if (left.length) throw new Error(`lint rule ${rule}: its fixed example still gives ${left.map((p) => p.rule).join(', ')}`);
  const fixing = clone(example.fails);
  // Tags first, as lint --fix renames them.
  const fixes = fixTags({ blocks: fixing }, options.tags);
  for (const f of fixIdStyle(fixing, options.idStyle).fixes) fixes.push(f);
  for (const f of fixDoc(fixing, new Set(), options.terms, options.headingCase, false, undefined, { format: options.dateFormat, quotes: options.quotes, dash: options.dash, futureTense: options.futureTense, latinAbbreviations: options.latinAbbreviations, latinKeep: options.latinKeep, listSequence: options.listSequence, contractions: options.contractions, ...altRedundantOptions(options) }).fixes) fixes.push(f);
  for (const f of fixTitleHeading(fixing, { on: options.headingRepeatsTitle, title: options.title }).fixes) fixes.push(f);
  const repairs = !lint(fixing, shown, options).some((p) => p.rule === rule);
  return {
    rule,
    lines: problems.map((p) => `doc.json: ${p.rule} at ${shown(p.path)}: ${p.message}`),
    fixes: fixes.map((f) => `doc.json: fixed ${f.rule} at ${shown(f.path)}: ${shown(f.message)}`),
    repairs,
  };
}

/**
 * Throws when a key of `lintKeys` (what the config reader takes under "lint") is in no rule's `options`
 * and not in LINT_ALL_OPTIONS, or when one listed there is not a key the reader takes.
 */
export function checkOptions(lintKeys = LINT_KEYS, options = LINT_OPTIONS) {
  const listed = [...LINT_ALL_OPTIONS, ...Object.values(options).flat()].map((o) => o.key);
  const unlisted = lintKeys.find((key) => !listed.includes(key));
  if (unlisted !== undefined) throw new Error(`lint.${unlisted}: portable-doc.json takes it, but no rule lists it in LINT_OPTIONS (packages/cli/check-sarif.js)`);
  const stale = listed.find((key) => !lintKeys.includes(key));
  if (stale !== undefined) throw new Error(`lint.${stale}: LINT_OPTIONS lists it, but portable-doc.json does not take it`);
}

const noTermsFile = (file) => {
  throw new Error(`no terms file ${file} at build time`);
};

/**
 * Rule `rule`'s portable-doc.json snippet: each of `options` set to its example and the rule at error.
 * Throws, naming the rule, when the CLI's config reader refuses it.
 */
export function ruleSnippet(rule, options = LINT_OPTIONS[rule] ?? []) {
  const lintKeys = {};
  for (const o of options) lintKeys[o.key] = o.example;
  const config = { lint: { ...lintKeys, severity: { [rule]: 'error' } } };
  try {
    parseConfig(config, 'portable-doc.json', noTermsFile);
  } catch (error) {
    throw new Error(`lint rule ${rule}: its portable-doc.json snippet is refused: ${error.message}`);
  }
  return config;
}

const optionRows = (options, prefix = 'lint.') => `<table class="fields"><thead><tr><th>Key</th><th>Type</th><th>Default</th><th>Meaning</th></tr></thead><tbody>${options.map((o) => `<tr><td><code>${escapeHtml(prefix + o.key)}</code></td><td>${escapeHtml(o.type)}</td><td>${escapeHtml(o.default)}</td><td>${escapeHtml(o.meaning)}</td></tr>`).join('')}</tbody></table>`;

/** Rule `rule`'s Options part: its own keys' table, whether it is off by default, and the snippet that turns it on at error. */
function optionsHtml(rule) {
  const own = LINT_OPTIONS[rule] ?? [];
  const off = ruleInfo(rule).offUntil;
  const table = own.length ? optionRows(own) : '<p>No keys of its own; the <a href="#options">keys for every rule</a> apply.</p>';
  const lede = off
    ? `<p><strong>Off by default</strong>: it flags nothing until <code>portable-doc.json</code> sets <code>${escapeHtml(off)}</code>. This turns it on, at error:</p>`
    : '<p>On by default, at warning. This <code>portable-doc.json</code> makes it an error:</p>';
  return `<h3>Options</h3>${table}${lede}<pre class="source snippet"><code>${escapeHtml(JSON.stringify(ruleSnippet(rule), null, 2))}</code></pre>`;
}

/** The Lint rules page's body: a section per rule of `rules`, in lint's order. */
export function lintRulesBody(rules = RULES) {
  checkOptions();
  const contents = rules.map((rule) => `<li><a href="#${escapeHtml(rule)}"><code>${escapeHtml(rule)}</code></a></li>`).join('');
  const sections = rules.map((rule) => {
    const [meaning, help] = LINT_RULES[rule] ?? [];
    if (!meaning) throw new Error(`lint rule ${rule}: no SARIF metadata in packages/cli/check-sarif.js`);
    const example = EXAMPLES[rule];
    const worked = workedExample(rule, example);
    const command = `portable-doc lint doc.json${example.flags ? ` ${example.flags}` : ''}`;
    const config = example.config ? `<p>With this <code>portable-doc.json</code>:</p><pre class="source"><code>${escapeHtml(JSON.stringify(example.config, null, 2))}</code></pre>` : '';
    const fix = worked.repairs
      ? `<p><strong>lint --fix repairs it</strong>; <code>${escapeHtml(command)} --fix</code> names the fix on stderr:</p><pre class="source"><code>${escapeHtml(worked.fixes.join('\n'))}</code></pre>`
      : '<p><strong>lint --fix leaves it to you</strong>: the words are yours to choose.</p>';
    const id = escapeHtml(rule);
    return `<section class="rule" id="${id}"><h2><a href="#${id}"><code>${id}</code></a></h2><p>${escapeHtml(meaning)}.</p><p>Fix: ${escapeHtml(help)}</p>${optionsHtml(rule)}`
      + `<h3>Fails</h3>${config}<pre class="source"><code>${escapeHtml(json(example.fails, example.title))}</code></pre><p><code>${escapeHtml(command)}</code> prints:</p><pre class="source"><code>${escapeHtml(worked.lines.join('\n'))}</code></pre>`
      + `<h3>Fixed</h3><pre class="source"><code>${escapeHtml(json(example.fixed, example.title))}</code></pre>${fix}</section>`;
  }).join('');
  return `<h1>Lint rules</h1><p class="lede">What <code>portable-doc lint</code>, <code>check</code> and the MCP lint tool flag in a doc the schema accepts. Each rule has its own anchor, so a message can link straight to it: <code>lint-rules.html#table-head</code>. The lint lines below come from running lint on each example when this page is built, and each <code>portable-doc.json</code> snippet passes the config reader.</p><p class="lede"><a href="writing-style.html">Writing style</a>: the rules on here and their options as set, as the guide <code>portable-doc lint --style-guide</code> writes from <code>portable-doc.json</code>.</p><nav class="contents" aria-label="Rules"><ul>${contents}</ul></nav>`
    + `<section id="options"><h2><a href="#options">Keys for every rule</a></h2><p>Under <code>"lint"</code> in <code>portable-doc.json</code>, beside each rule's own keys below:</p>${optionRows(LINT_ALL_OPTIONS)}</section>${sections}`;
}

/** Writes lint-rules.html into `staging`; its build manifest entry. */
export function writeLintRules(staging, page, stamp) {
  fs.writeFileSync(path.join(staging, 'lint-rules.html'), page('Lint rules', stamp, lintRulesBody()));
  return { page: 'lint-rules.html', rules: [...RULES] };
}
