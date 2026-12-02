// SPDX-License-Identifier: Apache-2.0
// check --sarif writes every validate, lint and links problem as one SARIF 2.1.0 log: a rule per
// code and lint rule, a result per problem on its relative file, block pointer and line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pointerOffsets } from './check-sarif.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-sarif-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Pretty JSON, so each block's line is known: /blocks/0 starts on line 3 at column 5, its type on line 4 at column 15.
fs.mkdirSync('docs');
fs.writeFileSync('docs/a-type.json', JSON.stringify({ blocks: [{ type: 'nope' }] }, null, 2));
fs.writeFileSync('docs/b-alt.json', JSON.stringify({ blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] }, null, 2));
const SPOT = { '/blocks/0': { startLine: 3, startColumn: 5 }, '/blocks/0/type': { startLine: 4, startColumn: 15 } };

test('check --sarif gives a 2.1.0 log with the rules and a result per problem at its file, pointer and line', async () => {
  const r = await call(['check', '--sarif', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const log = JSON.parse(r.stdout);
  assert.equal(log.version, '2.1.0');
  assert.equal(log.runs.length, 1);
  const [run] = log.runs;
  assert.equal(run.tool.driver.name, 'portable-doc');
  const rules = run.tool.driver.rules;
  const ids = rules.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length, 'each rule once');
  for (const id of ['validate/unknown_block_type', 'lint/image-alt', 'links/missing']) assert.ok(ids.includes(id), id);
  for (const rule of rules) assert.ok(rule.shortDescription.text && rule.help.text, rule.id);
  assert.equal(rules[ids.indexOf('lint/image-alt')].defaultConfiguration.level, 'warning');

  const typed = run.results.find((x) => x.ruleId === 'validate/unknown_block_type');
  assert.ok(typed, r.stdout);
  assert.equal(typed.level, 'error');
  assert.equal(typed.ruleIndex, ids.indexOf('validate/unknown_block_type'));
  assert.equal(typed.locations[0].physicalLocation.artifactLocation.uri, 'docs/a-type.json');
  const pointer = typed.locations[0].logicalLocations[0].fullyQualifiedName;
  assert.ok(SPOT[pointer], pointer);
  assert.deepEqual(typed.locations[0].physicalLocation.region, SPOT[pointer]);

  const alt = run.results.filter((x) => x.ruleId === 'lint/image-alt');
  assert.equal(alt.length, 1);
  assert.equal(alt[0].level, 'warning');
  assert.equal(alt[0].message.text, 'the image has no alt text; say what it shows in alt');
  assert.deepEqual(alt[0].locations[0], {
    physicalLocation: { artifactLocation: { uri: 'docs/b-alt.json' }, region: SPOT['/blocks/0'] },
    logicalLocations: [{ fullyQualifiedName: '/blocks/0', kind: 'element' }],
  });
  assert.ok(run.results.every((x) => x.ruleId.startsWith('validate/') || x.ruleId === 'lint/image-alt'), r.stdout);
});

test('check --sarif -o writes the log to the file, and --skip leaves that check\'s rules out', async () => {
  const r = await call(['check', '--sarif', '--skip', 'validate', '-o', 'check.sarif', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, '');
  const log = JSON.parse(fs.readFileSync('check.sarif', 'utf8'));
  assert.ok(log.runs[0].tool.driver.rules.every((rule) => !rule.id.startsWith('validate/')));
  assert.deepEqual(log.runs[0].results.map((x) => x.ruleId), ['lint/image-alt']);
});

test('check --sarif cannot go with --json or --github, and -o needs --sarif', async () => {
  for (const args of [['--sarif', '--json'], ['--sarif', '--github'], ['-o', 'out.sarif']]) {
    const r = await call(['check', ...args, 'docs']);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
  }
});

test('pointerOffsets finds each value, escaped keys and strings with brackets too', () => {
  const text = '{"a/b": ["x]", {"c~d": 1}], "e": "}"}';
  const at = pointerOffsets(text);
  assert.equal(at.get(''), 0);
  assert.equal(text.slice(at.get('/a~1b/0'), at.get('/a~1b/0') + 4), '"x]"');
  assert.equal(text[at.get('/a~1b/1/c~0d')], '1');
  assert.equal(text.slice(at.get('/e')), '"}"}');
});
