import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINT_ALL_OPTIONS, LINT_OPTIONS } from '../packages/cli/check-sarif.js';
import { LINT_KEYS, parseConfig } from '../packages/cli/config-parse.js';
import { RULES } from '../packages/cli/lint-core.js';
import { ruleInfo } from '../packages/cli/lint-explain.js';
import { checkOptions, lintRulesBody, ruleSnippet } from './lib/docs-lint-rules.mjs';

const unescape = (html) => html.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const body = lintRulesBody();

/** Each rule's section of the page, by rule. */
const sections = new Map(body.split('<section class="rule" id="').slice(1).map((s) => [s.slice(0, s.indexOf('"')), s.slice(0, s.indexOf('</section>'))]));
/** The `lint.<key>` names in the first options table of `html`. */
const tableKeys = (html) => {
  const table = /<table class="fields">([\s\S]*?)<\/table>/.exec(html);
  return table ? [...table[1].matchAll(/<tr><td><code>lint\.([A-Za-z]+)<\/code>/g)].map((m) => m[1]) : [];
};
/** The portable-doc.json snippet a rule's section prints, parsed. */
const snippetOf = (html) => JSON.parse(unescape(/<pre class="source snippet"><code>([^<]*)<\/code><\/pre>/.exec(html)[1]));

test('every key the config reader takes under lint is on the page under its rule or in the keys for every rule, and the reverse', () => {
  assert.deepEqual([...sections.keys()], RULES);
  const onPage = new Map();
  for (const [rule, html] of sections) for (const key of tableKeys(html)) onPage.set(key, rule);
  const everyRule = tableKeys(/<section id="options">([\s\S]*?)<\/section>/.exec(body)[1]);
  assert.deepEqual(everyRule, LINT_ALL_OPTIONS.map((o) => o.key));
  for (const key of LINT_KEYS) assert.ok(onPage.has(key) || everyRule.includes(key), `lint.${key}: on no rule of the page`);
  for (const key of [...onPage.keys(), ...everyRule]) assert.ok(LINT_KEYS.includes(key), `lint.${key}: on the page, but the config reader does not take it`);
  for (const [rule, options] of Object.entries(LINT_OPTIONS)) assert.deepEqual(tableKeys(sections.get(rule)), options.map((o) => o.key), `${rule}: its options table`);
});

test('each rule has a snippet the config reader accepts, setting the rule to error and each of its options', () => {
  for (const [rule, html] of sections) {
    const own = LINT_OPTIONS[rule] ?? [];
    assert.equal(html.includes('<table class="fields">'), own.length > 0, `${rule}: an options table exactly when it has options`);
    const snippet = snippetOf(html);
    assert.deepEqual(snippet, ruleSnippet(rule));
    assert.doesNotThrow(() => parseConfig(snippet, 'portable-doc.json', () => ({})), rule);
    assert.equal(snippet.lint.severity[rule], 'error', rule);
    for (const o of own) assert.deepEqual(snippet.lint[o.key], o.example, `${rule}: lint.${o.key}`);
  }
  assert.equal(snippetOf(sections.get('heading-case')).lint.headingCase, 'sentence');
});

test('a rule that is off by default says so, and its snippet sets the key that turns it on', () => {
  const off = RULES.filter((rule) => ruleInfo(rule).offUntil);
  assert.ok(off.includes('heading-case') && off.includes('spelling'));
  for (const rule of RULES) {
    const key = ruleInfo(rule).offUntil;
    assert.equal(sections.get(rule).includes('<strong>Off by default</strong>'), !!key, rule);
    if (key) assert.ok(key.slice('lint.'.length) in snippetOf(sections.get(rule)).lint, `${rule}: its snippet does not set ${key}`);
  }
});

test('an option the reader takes that no rule lists, one it does not take, or a snippet it refuses fails the build', () => {
  assert.doesNotThrow(() => checkOptions());
  assert.throws(() => checkOptions([...LINT_KEYS, 'maxHeadings']), /lint\.maxHeadings: portable-doc\.json takes it, but no rule lists it/);
  assert.throws(() => checkOptions(LINT_KEYS.filter((key) => key !== 'tags')), /lint\.tags: LINT_OPTIONS lists it, but portable-doc\.json does not take it/);
  assert.throws(() => ruleSnippet('heading-case', [{ key: 'headingCase', example: 'shouting' }]), /heading-case: its portable-doc\.json snippet is refused: .*lint\.headingCase/);
  assert.throws(() => ruleSnippet('long-paragraph', [{ key: 'maxWordz', example: 120 }]), /long-paragraph: .*unknown key "lint\.maxWordz"/);
});
