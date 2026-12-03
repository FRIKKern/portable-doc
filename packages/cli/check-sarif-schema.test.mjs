// SPDX-License-Identifier: Apache-2.0
// check --sarif's log meets the SARIF 2.1.0 schema GitHub code scanning reads, so an upload is never
// refused: the log for a folder with every kind of problem validates against the vendored parts of
// the schema (test/sarif-2.1.0-subset.schema.json, through @portable-doc/validate's compile), has
// no property the schema closes out, and each result's ruleIndex points at the rule its ruleId names.
// Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { compile } from '@portable-doc/validate';
import { main } from './index.js';

const schema = JSON.parse(fs.readFileSync(new URL('test/sarif-2.1.0-subset.schema.json', import.meta.url), 'utf8'));
// compile checks a list of values against the schema's root, so the log goes in as a list of one.
const checkLog = compile(schema);

const resolve = (node) => (node.$ref ? resolve(node.$ref.slice(2).split('/').reduce((n, key) => n[key], schema)) : node);
const TYPE = { string: (v) => typeof v === 'string' };

/** Each property `value` has that a schema object closes out (x-additionalProperties), as "pointer: message". */
function closedOut(value, node, at, out) {
  const n = resolve(node);
  if (Array.isArray(value) && n.items) value.forEach((v, i) => closedOut(v, n.items, `${at}/${i}`, out));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return out;
  const extra = n['x-additionalProperties'];
  for (const [key, v] of Object.entries(value)) {
    if (n.properties && Object.hasOwn(n.properties, key)) closedOut(v, n.properties[key], `${at}/${key}`, out);
    else if (extra === false) out.push(`${at}/${key}: not a property the schema allows here`);
    else if (extra?.type && !TYPE[extra.type](v)) out.push(`${at}/${key}: expected ${extra.type}`);
  }
  return out;
}

/** What is wrong with a SARIF log, as "pointer: message"; none when it meets the schema. */
function schemaProblems(log) {
  const result = checkLog([log]);
  const found = result.ok ? [] : result.errors.map((e) => `${e.path.replace(/^\/0/, '')}: ${e.message}`);
  return [...found, ...closedOut(log, schema, '', [])];
}

/** Each result whose ruleIndex is missing, out of the rules or at a rule of another id, as "pointer: message". */
function indexProblems(log) {
  const out = [];
  log.runs.forEach((run, r) => {
    const rules = run.tool.driver.rules ?? [];
    (run.results ?? []).forEach((x, i) => {
      const rule = rules[x.ruleIndex];
      if (!Number.isInteger(x.ruleIndex) || rule?.id !== x.ruleId) out.push(`/runs/${r}/results/${i}/ruleIndex: ${x.ruleIndex} is not the rule ${x.ruleId} (${rules.length} rules)`);
    });
  });
  return out;
}

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-sarif-schema-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.chdir(tmp);
// The .git stops the config search here, so this portable-doc.json's budget is the one read.
fs.mkdirSync('.git');
fs.writeFileSync('portable-doc.json', JSON.stringify({ budget: { docWords: 12 } }));

const text = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const write = (name, doc) => fs.writeFileSync(path.join('docs', name), typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2));
fs.mkdirSync('docs');
write('invalid.json', { blocks: [{ type: 'nope' }] });
write('lint.json', {
  blocks: [
    { type: 'heading', level: 2, content: [text('Tides')] },
    { type: 'heading', level: 4, content: [text('Spring tides')] },
    { type: 'image', src: 'https://example.com/harbour.png' },
    para(text('Check the the tide table before you sail.')),
  ],
});
write('dead-link.json', { blocks: [para(text('See the '), { type: 'link', href: 'gone.json', children: [text('tide tables')] }, text('.'))] });
write('long.json', { blocks: [para(text('Boats leave the quiet harbour at noon when tides rise. Boats come back in before dark.'))] });
write('broken.json', '{\n  "blocks": [\n    { "type": "paragraph" ,, }\n  ]\n}\n');

async function sarif() {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['check', '--sarif', 'docs'], io);
  // 2, not 1: a file that is not JSON is exit 2, and it is still a result in the log.
  assert.equal(status, 2, r.stderr);
  assert.equal(r.stderr, '');
  return JSON.parse(r.stdout);
}

test('the log for a folder with every kind of problem meets the SARIF 2.1.0 schema, each ruleIndex at its ruleId', async () => {
  const log = await sarif();
  const results = log.runs[0].results;
  const ids = new Set(results.map((x) => x.ruleId));
  for (const id of ['validate/unknown_block_type', 'lint/heading-jump', 'lint/image-alt', 'lint/repeated-word', 'links/missing', 'budget/doc-words', 'read/json']) {
    assert.ok(ids.has(id), `${id} in ${[...ids].join(', ')}`);
  }
  assert.deepEqual([...new Set(results.map((x) => x.level))].sort(), ['error', 'warning']);
  assert.ok(results.some((x) => x.ruleId === 'read/json' && x.locations[0].physicalLocation.region), 'the bad JSON has its line and column');
  assert.deepEqual(schemaProblems(log), []);
  assert.deepEqual(indexProblems(log), []);
});

test('a log without a driver name, with a column 0 or with a ruleIndex past the rules fails, naming the path', async () => {
  const log = await sarif();
  assert.deepEqual(schemaProblems(log), []);

  const nameless = structuredClone(log);
  delete nameless.runs[0].tool.driver.name;
  assert.deepEqual(schemaProblems(nameless), ['/runs/0/tool/driver/name: name is required']);

  const zero = structuredClone(log);
  const at = zero.runs[0].results.findIndex((x) => x.locations[0].physicalLocation.region);
  zero.runs[0].results[at].locations[0].physicalLocation.region.startColumn = 0;
  const problems = schemaProblems(zero);
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], new RegExp(`^/runs/0/results/${at}/locations/0/physicalLocation/region/startColumn: `));

  const extra = structuredClone(log);
  extra.runs[0].tool.driver.homepage = 'https://example.com';
  assert.deepEqual(schemaProblems(extra), ['/runs/0/tool/driver/homepage: not a property the schema allows here']);

  const past = structuredClone(log);
  const rules = past.runs[0].tool.driver.rules.length;
  past.runs[0].results[0].ruleIndex = rules;
  assert.deepEqual(indexProblems(past), [`/runs/0/results/0/ruleIndex: ${rules} is not the rule ${past.runs[0].results[0].ruleId} (${rules} rules)`]);
});
