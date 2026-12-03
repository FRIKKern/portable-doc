// The docs site's Lint rules page: one section per lint rule (packages/cli/lint-core.js RULES), with
// its id as the anchor, what it flags and its fix from check --sarif's rule metadata, a small doc
// that fails it with what lint prints for it, the doc fixed, and whether lint --fix repairs it.
// The lint lines and the --fix note are computed here at build time, never pasted; an example that
// does not fail with exactly its rule, or a fix that does not pass, makes the build throw.
import fs from 'node:fs';
import path from 'node:path';
import { LINT_EXAMPLES as EXAMPLES, LINT_RULES } from '../../packages/cli/check-sarif.js';
import { RULES, lint } from '../../packages/cli/lint-core.js';
import { fixDoc } from '../../packages/cli/lint-fix-core.js';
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
const json = (blocks) => JSON.stringify({ blocks }, null, 2);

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
  for (const f of fixDoc(fixing, new Set(), options.terms, options.headingCase).fixes) fixes.push(f);
  const repairs = !lint(fixing, shown, options).some((p) => p.rule === rule);
  return {
    rule,
    lines: problems.map((p) => `doc.json: ${p.rule} at ${shown(p.path)}: ${p.message}`),
    fixes: fixes.map((f) => `doc.json: fixed ${f.rule} at ${shown(f.path)}: ${shown(f.message)}`),
    repairs,
  };
}

/** The Lint rules page's body: a section per rule of `rules`, in lint's order. */
export function lintRulesBody(rules = RULES) {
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
    return `<section class="rule" id="${id}"><h2><a href="#${id}"><code>${id}</code></a></h2><p>${escapeHtml(meaning)}.</p><p>Fix: ${escapeHtml(help)}</p>`
      + `<h3>Fails</h3>${config}<pre class="source"><code>${escapeHtml(json(example.fails))}</code></pre><p><code>${escapeHtml(command)}</code> prints:</p><pre class="source"><code>${escapeHtml(worked.lines.join('\n'))}</code></pre>`
      + `<h3>Fixed</h3><pre class="source"><code>${escapeHtml(json(example.fixed))}</code></pre>${fix}</section>`;
  }).join('');
  return `<h1>Lint rules</h1><p class="lede">What <code>portable-doc lint</code>, <code>check</code> and the MCP lint tool flag in a doc the schema accepts. Each rule has its own anchor, so a message can link straight to it: <code>lint-rules.html#table-head</code>. The lint lines below come from running lint on each example when this page is built.</p><nav class="contents" aria-label="Rules"><ul>${contents}</ul></nav>${sections}`;
}

/** Writes lint-rules.html into `staging`; its build manifest entry. */
export function writeLintRules(staging, page, stamp) {
  fs.writeFileSync(path.join(staging, 'lint-rules.html'), page('Lint rules', stamp, lintRulesBody()));
  return { page: 'lint-rules.html', rules: [...RULES] };
}
