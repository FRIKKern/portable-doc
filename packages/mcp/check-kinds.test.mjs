// SPDX-License-Identifier: Apache-2.0
// MCP check takes kinds (as portable-doc.json's kinds, else config's): a doc of a kind, by meta.kind or by
// name against the kind's match globs, gets check's structure rows, the same rows portable-doc check gives
// for that doc as a file. A wrong kinds entry is InvalidParams naming it. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-kinds-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const SENTENCE = 'Boats leave the quiet harbour at noon when tides rise.';
// A level 2 heading and a paragraph of ten words a sentence.
const section = (heading, sentences) => [
  { type: 'heading', level: 2, content: [{ type: 'text', value: heading }] },
  { type: 'paragraph', content: [{ type: 'text', value: Array.from({ length: sentences }, () => SENTENCE).join(' ') }] },
];
const doc = (...parts) => ({ title: 'Harbour moorings', blocks: parts.flat() });
const rfc = (...parts) => ({ ...doc(...parts), meta: { kind: 'rfc' } });

const KINDS = { rfc: { sections: [{ heading: 'Problem' }, { heading: 'Proposal' }] } };
const RFC = { match: 'rfcs/**', sections: [{ heading: 'Problem' }, { heading: 'Proposal', minWords: 50 }] };

const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const rows = (reply) => reply.problems.filter((p) => p.check === 'structure');
const key = (p) => `${p.rule} ${p.path}`;
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

/** portable-doc check --json's structure rows for `value` saved as `name` in a folder whose portable-doc.json is `config`. */
async function cliRows(name, value, config) {
  const dir = fs.mkdtempSync(path.join(tmp, 'repo-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    await main(['check', name, '--json'], io);
  } finally {
    process.chdir(back);
  }
  return JSON.parse(stdout).filter((p) => p.check === 'structure').map(({ file, ...p }) => p);
}

test('a doc whose meta.kind is rfc and that lacks Problem gets missing-section, naming the kind and the heading', async () => {
  const reply = await call({ doc: rfc(section('Proposal', 3)), kinds: KINDS });
  assert.equal(reply.ok, false);
  assert.equal(reply.counts.structure, 1);
  assert.deepEqual(rows(reply).map(key), ['missing-section ']);
  assert.match(rows(reply)[0].message, /the rfc kind needs a "Problem" section/);
  assert.equal(rows(reply)[0].severity, 'error');
  const clean = await call({ doc: rfc(section('Problem', 3), section('Proposal', 3)), kinds: KINDS });
  assert.equal(clean.counts.structure, 0);
  assert.equal(Object.hasOwn((await call({ doc: rfc(section('Problem', 3)) })).counts, 'structure'), false, 'without kinds the check does not run');
});

test('sections out of order are reported at the heading the kind puts later', async () => {
  const reply = await call({ doc: rfc(section('Proposal', 3), section('Problem', 3)), kinds: KINDS });
  assert.deepEqual(rows(reply).map(key), ['section-order /blocks/0']);
  assert.match(rows(reply)[0].message, /the rfc kind puts "Proposal" after "Problem"/);
});

test('without meta.kind, name is matched against the kind\'s match globs', async () => {
  const thin = doc(section('Problem', 3), section('Proposal', 2));
  const reply = await call({ doc: thin, kinds: { rfc: RFC }, name: 'rfcs/0001.json' });
  assert.deepEqual(rows(reply).map(key), ['short-section /blocks/2']);
  assert.equal((await call({ doc: thin, kinds: { rfc: RFC }, name: 'notes/0001.json' })).counts.structure, 0);
  assert.equal((await call({ doc: thin, kinds: { rfc: RFC } })).counts.structure, 0, 'no name, no meta.kind: no kind');
});

test("config's kinds are used when kinds is absent, and kinds given beside it wins", async () => {
  const value = rfc(section('Proposal', 3));
  assert.deepEqual(rows(await call({ doc: value, config: { kinds: KINDS } })).map(key), ['missing-section ']);
  const own = { rfc: { sections: [{ heading: 'Proposal' }] } };
  assert.equal((await call({ doc: value, config: { kinds: KINDS }, kinds: own })).counts.structure, 0);
});

test('a bad kinds value is InvalidParams naming the entry', async () => {
  await assert.rejects(call({ doc: doc(), kinds: { rfc: { sections: [] } } }), invalid(/kinds\.rfc\.sections/));
  await assert.rejects(call({ doc: doc(), kinds: { rfc: { sections: [{ heading: 'Problem', minWord: 5 }] } } }), invalid(/kinds\.rfc\.sections\[0\]\.minWord.*Did you mean minWords/));
  await assert.rejects(call({ doc: doc(), kinds: 'rfc' }), invalid(/"kinds" must be an object/));
  await assert.rejects(call({ doc: doc(), config: { kinds: { rfc: {} } } }), invalid(/kinds\.rfc\.sections/));
});

test('the rows equal portable-doc check --json on the same doc and config', async () => {
  const config = { kinds: { rfc: RFC } };
  const cases = [
    ['rfcs/missing.json', doc(section('Proposal', 6))],
    ['rfcs/order.json', doc(section('Proposal', 6), section('Problem', 6))],
    ['rfcs/thin.json', doc(section('Problem', 6), section('Proposal', 2))],
    ['notes/memo.json', { ...doc(section('Steps', 3)), meta: { kind: 'rfcs' } }],
  ];
  for (const [name, value] of cases) {
    const mcp = rows(await call({ doc: value, config, name })).map(({ check, severity, ...p }) => ({ check, ...p }));
    assert.ok(mcp.length, `${name} has structure rows`);
    assert.deepEqual(mcp, await cliRows(name, value, config), name);
  }
});
