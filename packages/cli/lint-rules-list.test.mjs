// lint --rules and lint --explain <rule>: what each rule flags, its fix and a worked example, all
// from check --sarif's one rule metadata table (LINT_RULES and LINT_EXAMPLES).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINT_EXAMPLES, LINT_RULES } from './check-sarif.js';
import { explainRule, ruleInfo } from './commands/lint.js';
import { main } from './index.js';
import { RULES, lint } from './lint-core.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('every rule in RULES has metadata, an example that fails with exactly that rule, and a fixed form that passes', () => {
  assert.deepEqual(Object.keys(LINT_RULES).sort(), [...RULES].sort());
  assert.deepEqual(Object.keys(LINT_EXAMPLES).sort(), [...RULES].sort());
  for (const rule of RULES) {
    const { fails, fixed, options = {} } = LINT_EXAMPLES[rule];
    assert.deepEqual([...new Set(lint(structuredClone(fails), String, options).map((p) => p.rule))], [rule], `${rule}: failing example`);
    assert.deepEqual(lint(structuredClone(fixed), String, options), [], `${rule}: fixed example`);
    const e = explainRule(rule);
    assert.ok(e.lines.length > 0 && e.lines.every((l) => l.startsWith(`doc.json: ${rule} at /blocks/`)), `${rule}: ${e.lines}`);
  }
});

test('lint --rules lists every rule in RULES, one line each, with its meaning, fix flag and whether it is off by default', async () => {
  const r = await call(['lint', '--rules']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, RULES.length);
  RULES.forEach((rule, i) => {
    assert.ok(lines[i].startsWith(`${rule} `), lines[i]);
    assert.ok(lines[i].includes(LINT_RULES[rule][0]), `${rule}: no meaning`);
    assert.equal(lines[i].includes('lint --fix repairs it'), LINT_RULES[rule][1].includes('lint --fix'), `${rule}: fix flag`);
  });
  assert.match(lines[RULES.indexOf('heading-jump')], /lint --fix repairs it/);
  assert.doesNotMatch(lines[RULES.indexOf('table-head')], /lint --fix/);
  assert.match(lines[RULES.indexOf('heading-case')], /off until portable-doc\.json sets lint\.headingCase/);
  assert.doesNotMatch(lines[RULES.indexOf('image-alt')], /off until/);

  const j = await call(['lint', '--rules', '--json']);
  assert.equal(j.status, 0, j.stderr);
  const rows = JSON.parse(j.stdout);
  assert.deepEqual(rows.map((row) => row.rule), RULES);
  assert.deepEqual(rows.find((row) => row.rule === 'repeated-word'), ruleInfo('repeated-word'));
  assert.equal(rows.find((row) => row.rule === 'repeated-word').fix, true);
  assert.equal(rows.find((row) => row.rule === 'image-alt').fix, false);
  assert.equal(rows.find((row) => row.rule === 'heading-case').offUntil, 'lint.headingCase');
  assert.equal(rows.find((row) => row.rule === 'image-alt').offUntil, null);
});

test('lint --explain table-head prints its meaning, help, a failing doc with what lint prints and the doc fixed', async () => {
  const r = await call(['lint', '--explain', 'table-head']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith(`table-head: ${LINT_RULES['table-head'][0]}.\nFix: ${LINT_RULES['table-head'][1]}\n`), r.stdout);
  assert.match(r.stdout, /lint --fix leaves it to you/);
  assert.match(r.stdout, /\nFails:\n/);
  assert.match(r.stdout, /portable-doc lint doc\.json prints:\ndoc\.json: table-head at \/blocks\/0: the table has 3 rows and no head row/);
  assert.match(r.stdout, /\nFixed:\n/);
  assert.match(r.stdout, /"head": \[/);

  const j = await call(['lint', '--explain', 'table-head', '--json']);
  assert.equal(j.status, 0, j.stderr);
  const e = JSON.parse(j.stdout);
  assert.equal(e.rule, 'table-head');
  assert.equal(e.help, LINT_RULES['table-head'][1]);
  assert.deepEqual(e.fails.blocks, LINT_EXAMPLES['table-head'].fails);
  assert.deepEqual(e.fixed.blocks, LINT_EXAMPLES['table-head'].fixed);
  assert.equal(e.lines.length, 1);
});

test('lint --explain heading-case shows the portable-doc.json that turns it on', async () => {
  const r = await call(['lint', '--explain', 'heading-case']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Off until portable-doc\.json sets lint\.headingCase\./);
  assert.match(r.stdout, /With this portable-doc\.json:\n\{\n {2}"lint": \{\n {4}"headingCase": "sentence"/);
  assert.match(r.stdout, /lint --fix repairs it\./);
});

test('lint --explain tabel-head is a usage error naming table-head; --rules takes no doc nor --explain', async () => {
  const r = await call(['lint', '--explain', 'tabel-head']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /unknown rule "?tabel-head"? for --explain; did you mean table-head\?/);
  const far = await call(['lint', '--explain', 'zzzzzzzz']);
  assert.equal(far.status, 2);
  assert.match(far.stderr, /the rules: heading-jump, image-alt/);
  assert.equal((await call(['lint', '--rules', 'doc.json'])).status, 2);
  assert.equal((await call(['lint', '--rules', '--fix'])).status, 2);
  assert.match((await call(['lint', '--rules', '--explain', 'terms'])).stderr, /give --rules or --explain, not both/);
});
