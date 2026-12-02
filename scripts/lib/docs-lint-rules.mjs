// The docs site's Lint rules page: one section per lint rule (packages/cli/lint-core.js RULES), with
// its id as the anchor, what it flags and its fix from check --sarif's rule metadata, a small doc
// that fails it with what lint prints for it, the doc fixed, and whether lint --fix repairs it.
// The lint lines and the --fix note are computed here at build time, never pasted; an example that
// does not fail with exactly its rule, or a fix that does not pass, makes the build throw.
import fs from 'node:fs';
import path from 'node:path';
import { LINT_RULES } from '../../packages/cli/check-sarif.js';
import { RULES, lint } from '../../packages/cli/lint-core.js';
import { fixDoc } from '../../packages/cli/lint-fix-core.js';
import { shown } from '../../packages/cli/words.js';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const text = (value) => ({ type: 'text', value });
const heading = (level, words) => ({ type: 'heading', level, content: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href, words) => ({ type: 'link', href, children: words === '' ? [] : [text(words)] });
const tides = 'https://example.com/tides';
const longAlt = 'Six fishing boats moored side by side in the harbour at dawn, their nets drying on the rails, gulls on the posts, the ferry leaving behind them and the hills under low cloud';

/**
 * Each rule's example: `fails` and `fixed` are blocks; `options` are lint's (maxWords as --max-words,
 * maxSentenceWords as --max-sentence-words, terms and headingCase as portable-doc.json lint.terms and
 * lint.headingCase); `flags` and
 * `config` say how to give those options on the command line.
 */
export const EXAMPLES = {
  'heading-jump': { fails: [heading(2, 'Tides'), heading(4, 'Spring tides')], fixed: [heading(2, 'Tides'), heading(3, 'Spring tides')] },
  'image-alt': { fails: [{ type: 'image', src: 'harbour.jpg' }], fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' }] },
  'link-words': { fails: [para(link(tides, ''))], fixed: [para(link(tides, 'Tide tables'))] },
  'empty-paragraph': { fails: [para('Tides turn twice a day.'), para()], fixed: [para('Tides turn twice a day.')] },
  'duplicate-anchor': { fails: [heading(2, 'Install'), heading(2, 'Install')], fixed: [heading(2, 'Install'), heading(2, 'Install on Windows')] },
  'bare-url': { fails: [para(link(tides, tides))], fixed: [para(link(tides, 'Tide tables'))] },
  'long-paragraph': {
    options: { maxWords: 20 },
    flags: '--max-words 20',
    fails: [para('The harbour opens at six. Boats leave on the morning tide. Fuel is sold at the north dock. Keep the slipway clear for the lifeboat at all times.')],
    fixed: [para('The harbour opens at six. Boats leave on the morning tide.'), para('Fuel is sold at the north dock. Keep the slipway clear for the lifeboat at all times.')],
  },
  'alt-filename': { fails: [{ type: 'image', src: 'harbour.jpg', alt: 'IMG_1234.jpg' }], fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' }] },
  'link-vague': { fails: [para('For high water, ', link(tides, 'click here'), '.')], fixed: [para('For high water, see the ', link(tides, 'tide tables'), '.')] },
  'table-head': {
    fails: [{ type: 'table', rows: [['Tide', 'Time'], ['High', '06:12'], ['Low', '12:30']] }],
    fixed: [{ type: 'table', head: ['Tide', 'Time'], rows: [['High', '06:12'], ['Low', '12:30']] }],
  },
  'long-sentence': {
    options: { maxSentenceWords: 10 },
    flags: '--max-sentence-words 10',
    fails: [para('Boats leave the harbour on the morning tide and come back in before dark.')],
    fixed: [para('Boats leave the harbour on the morning tide. They come back in before dark.')],
  },
  'repeated-word': { fails: [para('Check the the tide table before you sail.')], fixed: [para('Check the tide table before you sail.')] },
  'link-ambiguous': {
    fails: [para('Read ', link('guide.json', 'the guide'), ' first.'), para('Then ', link('tides.json', 'the guide'), '.')],
    fixed: [para('Read ', link('guide.json', 'the harbour guide'), ' first.'), para('Then ', link('tides.json', 'the tide guide'), '.')],
  },
  'heading-empty': { fails: [heading(2, 'Tides'), { type: 'heading', level: 2, content: [] }], fixed: [heading(2, 'Tides'), heading(2, 'Spring tides')] },
  'heading-case': {
    options: { headingCase: 'sentence' },
    config: { lint: { headingCase: 'sentence' } },
    fails: [heading(2, 'Check The Tide Tables')],
    fixed: [heading(2, 'Check the tide tables')],
  },
  'insecure-link': { fails: [para('See the ', link('http://example.com/tides', 'tide tables'), '.')], fixed: [para('See the ', link(tides, 'tide tables'), '.')] },
  'alt-long': {
    fails: [{ type: 'image', src: 'harbour.jpg', alt: longAlt }],
    fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn', caption: longAlt }],
  },
  terms: {
    options: { terms: { 'e-mail': 'email' } },
    config: { lint: { terms: { 'e-mail': 'email' } } },
    fails: [para('Send an e-mail to the harbour office.')],
    fixed: [para('Send an email to the harbour office.')],
  },
};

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
  const { fixes } = fixDoc(fixing, new Set(), options.terms, options.headingCase);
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
