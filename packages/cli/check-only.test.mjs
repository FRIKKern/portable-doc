// SPDX-License-Identifier: Apache-2.0
// check --only and --rule narrow a run to the checks and rules named, in every output form, and MCP
// check's only_checks and rule give the same rows. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, env: {} };
  r.status = await main(args, io);
  return r;
}

const text = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];
const link = (href) => [{ type: 'link', href }];
// A heading jump (h1 then h3), an image with no alt, a link to a file that is not there and an #anchor that names nothing.
const doc = {
  title: 'Harbour notes',
  blocks: [
    { type: 'heading', level: 1, content: text('Harbour notes') },
    { type: 'heading', level: 3, content: text('Moorings') },
    { type: 'paragraph', content: [...text('Read the '), ...text('mooring rules', link('./gone.json')), ...text(' and the '), ...text('fees', link('#fees')), ...text('.')] },
    { type: 'image', src: 'https://example.com/dock.png' },
  ],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-only-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify(doc));
const run = (...args) => call(['check', dir, '--no-config', ...args]);
const rows = (r) => JSON.parse(r.stdout);

test('check with no narrowing finds the lint and the links problems', async () => {
  const r = await run('--json');
  assert.equal(r.status, 1, r.stderr);
  const got = rows(r).map((p) => `${p.check} ${p.rule}`);
  for (const want of ['lint heading-jump', 'lint image-alt', 'links missing']) assert.ok(got.includes(want), `${want} in ${got.join(', ')}`);
});

test('check --only links reports and fails on the dead links only, and runs no other check', async () => {
  const r = await run('--only', 'links');
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.ok(lines.length >= 2);
  for (const l of lines.slice(0, -1)) assert.match(l, /: links missing at /);
  assert.equal(lines.at(-1), `links: ${lines.length - 1} problems`);
  assert.doesNotMatch(r.stdout, /lint|validate/);

  const clean = await run('--only', 'validate');
  assert.equal(clean.status, 0, clean.stdout);
  assert.equal(clean.stdout, 'validate: 0 problems\n');
});

test('check --rule heading-jump reports only jumps, in every output form', async () => {
  const plain = await run('--rule', 'heading-jump');
  assert.equal(plain.status, 1, plain.stderr);
  assert.match(plain.stdout, /^[^\n]*notes\.json: lint heading-jump at \/blocks\/1: [^\n]+\nlint: 1 problem\n$/);

  const json = rows(await run('--json', '--rule', 'heading-jump'));
  assert.deepEqual(json.map((p) => `${p.check} ${p.rule} ${p.path}`), ['lint heading-jump /blocks/1']);

  const compact = await run('--format', 'compact', '--rule', 'heading-jump');
  assert.equal(compact.status, 1);
  assert.deepEqual(compact.stdout.trimEnd().split('\n').map((l) => / (lint\/[a-z-]+):/.exec(l)?.[1]), ['lint/heading-jump']);

  const github = await run('--github', '--rule', 'heading-jump');
  assert.equal(github.status, 1);
  assert.match(github.stdout, /title=lint heading-jump::/);
  assert.doesNotMatch(github.stdout, /image-alt|links missing/);
  assert.match(github.stdout, /::notice title=check::lint: 1 problem\n$/);

  const sarif = JSON.parse((await run('--sarif', '--rule', 'heading-jump')).stdout);
  assert.deepEqual(sarif.runs[0].results.map((x) => x.ruleId), ['lint/heading-jump']);

  // dead-link names links' missing rows; two rules from two checks run those two checks only.
  const both = rows(await run('--json', '--rule', 'heading-jump,dead-link'));
  assert.deepEqual([...new Set(both.map((p) => `${p.check} ${p.rule}`))], ['lint heading-jump', 'links missing']);

  // A rule with nothing to report passes.
  const none = await run('--rule', 'table-head');
  assert.equal(none.status, 0, none.stdout);
  assert.equal(none.stdout, 'lint: 0 problems\n');
});

test('check --rule with --cache keeps every rule in the cache, so a later full run still finds them', async () => {
  const file = path.join(dir, 'cache.json');
  const narrowed = await run('--json', '--cache', '--cache-file', file, '--rule', 'heading-jump');
  assert.deepEqual(rows(narrowed).map((p) => p.rule), ['heading-jump']);
  const full = rows(await run('--json', '--cache', '--cache-file', file));
  assert.ok(full.some((p) => p.rule === 'image-alt'), full.map((p) => p.rule).join(', '));
});

test('check --only with --skip, an unknown name, or a rule whose check does not run is a usage error', async () => {
  const cases = [
    [['--only', 'lint', '--skip', 'links'], /--only and --skip cannot be used together/],
    [['--rule', 'headin-jump'], /unknown rule "?headin-jump"? in --rule\. Did you mean heading-jump\?/],
    [['--only', 'linkz'], /unknown check "?linkz"? in --only; the checks: validate, lint, links, budget, structure, image-size, vars, master, approval, stubs\. Did you mean links\?/],
    [['--only', 'links', '--rule', 'heading-jump'], /--rule heading-jump is a lint rule, and lint does not run/],
    [['--rule', 'doc-words'], /--rule doc-words is a budget rule, and budget does not run: portable-doc\.json sets no budget/],
    [['--only', 'budget'], /--only budget runs nothing/],
    [['--only', 'links', '--ignore', 'bare-url'], /cannot go with --only without lint/],
    [['--rule', 'heading-jump', '--write-baseline', path.join(dir, 'base.txt')], /cannot go with --rule/],
  ];
  for (const [args, message] of cases) {
    const r = await run(...args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}`);
    assert.match(r.stderr, message, args.join(' '));
  }
  assert.equal(fs.existsSync(path.join(dir, 'base.txt')), false);
});

test('MCP check with only_checks and rule gives the rows check --only and --rule give', async () => {
  // MCP check judges a doc's own links only, so the CLI side reads a doc whose one dead link is an #anchor.
  const own = { ...doc, blocks: doc.blocks.map((b) => (b.type === 'paragraph' ? { type: 'paragraph', content: [...text('See the '), ...text('fees', link('#fees')), ...text('.')] } : b)) };
  const solo = fs.mkdtempSync(path.join(os.tmpdir(), 'check-only-mcp-'));
  try {
    fs.writeFileSync(path.join(solo, 'own.json'), JSON.stringify(own));
    for (const [only, rule] of [[['lint', 'links'], ['heading-jump', 'dead-link']], [['lint'], ['heading-jump']], [['links'], undefined], [undefined, ['image-alt']]]) {
      const flags = [...(only ? ['--only', only.join(',')] : []), ...(rule ? ['--rule', rule.join(',')] : [])];
      const cli = await call(['check', solo, '--no-config', '--json', ...flags]);
      assert.equal(cli.status, 1, cli.stderr);
      const reply = (await callTool({}, 'check', { doc: own, ...(only ? { only_checks: only } : {}), ...(rule ? { rule } : {}) })).structuredContent;
      // MCP gives each row its severity, which check --json leaves out without lint.severity.
      assert.deepEqual(reply.problems.map(({ severity, ...p }) => p), JSON.parse(cli.stdout).map(({ file, ...p }) => p), flags.join(' '));
      assert.equal(reply.ok, false);
    }
    const asked = (await callTool({}, 'check', { doc: own, rule: ['heading-jump'] })).structuredContent;
    assert.deepEqual(asked.counts, { lint: 1 });
    assert.equal(asked.skipped.validate, 'reports none of the rules rule names');
    for (const [args, message] of [
      [{ only_checks: ['lint'], skip: ['links'] }, /give skip or only_checks, not both/],
      [{ rule: ['headin-jump'] }, /unknown rule "headin-jump" in rule;.*Did you mean heading-jump\?/],
      [{ only_checks: ['linkz'] }, /unknown check "linkz" in only_checks;.*Did you mean links\?/],
      [{ only_checks: ['links'], rule: ['heading-jump'] }, /rule heading-jump is a lint rule, and lint does not run/],
    ]) await assert.rejects(callTool({}, 'check', { doc: own, ...args }), message, JSON.stringify(args));
  } finally {
    fs.rmSync(solo, { recursive: true, force: true });
  }
});
