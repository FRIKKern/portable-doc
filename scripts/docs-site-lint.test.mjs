import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { LINT_RULES } from '../packages/cli/check-sarif.js';
import { RULES, lint } from '../packages/cli/lint-core.js';
import { EXAMPLES, lintRulesBody, workedExample } from './lib/docs-lint-rules.mjs';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lint-rules-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the Lint rules page has an anchored section for every rule in RULES, with its SARIF meaning', () => {
  assert.ok(RULES.length > 0);
  assert.deepEqual(Object.keys(EXAMPLES).sort(), [...RULES].sort(), 'an example for each rule, and none for a rule lint lacks');
  const body = lintRulesBody();
  for (const rule of RULES) {
    assert.match(body, new RegExp(`<section class="rule" id="${rule}"><h2><a href="#${rule}">`), `${rule}: no section`);
    assert.ok(body.includes(`${LINT_RULES[rule][0].replaceAll('"', '&quot;')}.`), `${rule}: not the SARIF meaning`);
  }
});

test('each failing example gives exactly its rule from lint, and each fixed example gives none', () => {
  for (const rule of RULES) {
    const { fails, fixed, options = {} } = EXAMPLES[rule];
    assert.deepEqual([...new Set(lint(structuredClone(fails), String, options).map((p) => p.rule))], [rule], `${rule}: failing example`);
    assert.deepEqual(lint(structuredClone(fixed), String, options), [], `${rule}: fixed example`);
  }
});

test('the page prints what lint prints, and says lint --fix repairs a rule exactly when check --sarif says lint --fix does', () => {
  const body = lintRulesBody();
  for (const rule of RULES) {
    const worked = workedExample(rule);
    assert.ok(worked.lines.length > 0 && worked.lines.every((line) => line.startsWith(`doc.json: ${rule} at /blocks/`)), rule);
    assert.equal(worked.repairs, LINT_RULES[rule][1].includes('lint --fix'), `${rule}: --fix note`);
    if (worked.repairs) assert.ok(worked.fixes.some((line) => line.startsWith(`doc.json: fixed ${rule} at `)), `${rule}: no fix named`);
  }
  assert.match(body, /lint --fix repairs it/);
  assert.match(body, /lint --fix leaves it to you/);
});

test('an example that does not fail with its rule makes the page throw, naming it', () => {
  assert.throws(() => workedExample('image-alt', { fails: [{ type: 'paragraph', content: [{ type: 'text', value: 'Calm water.' }] }], fixed: [] }), /image-alt: its example gives no problem/);
  assert.throws(() => lintRulesBody(['image-alt', 'no-such-rule']), /no-such-rule: no SARIF metadata/);
});

test('the docs site writes lint-rules.html, links it from the header next to Reason codes and lists it in the build manifest', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const page = fs.readFileSync(path.join(out, 'lint-rules.html'), 'utf8');
  for (const rule of RULES) assert.ok(page.includes(`id="${rule}"`), `lint-rules.html: no ${rule}`);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<a href="codes\.html">Reason codes<\/a><a href="lint-rules\.html">Lint rules<\/a>/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8')).lintRules, { page: 'lint-rules.html', rules: [...RULES] });
});
