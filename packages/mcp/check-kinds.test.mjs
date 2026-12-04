// SPDX-License-Identifier: Apache-2.0
// MCP check takes kinds, as portable-doc.json's kinds key (or config's kinds): a doc of a kind, by its
// meta.kind or by name against the kind's match globs, gets a structure row for each required section it
// misses, has out of order or has under minWords, the rows portable-doc check --json gives. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const SENTENCE = 'Boats leave the quiet harbour at noon when tides rise.';
// A level 2 heading and a paragraph of ten words a sentence.
const section = (heading, sentences = 3) => [
  { type: 'heading', level: 2, content: [{ type: 'text', value: heading }] },
  { type: 'paragraph', content: [{ type: 'text', value: Array.from({ length: sentences }, () => SENTENCE).join(' ') }] },
];
const doc = (kind, ...parts) => ({ title: 'Harbour moorings', ...(kind ? { meta: { kind } } : {}), blocks: parts.flat() });

const KINDS = { rfc: { sections: [{ heading: 'Problem' }, { heading: 'Proposal' }] } };
const RFC = { match: 'rfcs/**', sections: [{ heading: 'Problem' }, { heading: 'Proposal', minWords: 50 }] };

const call = async (args) => (await callTool({}, 'check', args)).structuredContent;
const structure = (reply) => reply.problems.filter((p) => p.check === 'structure');
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('a doc whose meta.kind is rfc and lacks Problem gets the missing-section row, naming the kind and the heading', async () => {
  const reply = await call({ doc: doc('rfc', section('Proposal')), kinds: KINDS });
  assert.equal(reply.ok, false);
  assert.equal(reply.counts.structure, 1);
  assert.deepEqual(structure(reply), [{ check: 'structure', rule: 'missing-section', path: '', message: 'the rfc kind needs a "Problem" section, and the doc has none', severity: 'error' }]);
  // A doc with both sections in order is clean; without kinds there is no structure check at all.
  assert.deepEqual(structure(await call({ doc: doc('rfc', section('Problem'), section('Proposal')), kinds: KINDS })), []);
  assert.equal(Object.hasOwn((await call({ doc: doc('rfc', section('Proposal')) })).counts, 'structure'), false);
});

test('sections out of order are reported at the heading that comes too early', async () => {
  const rows = structure(await call({ doc: doc('rfc', section('Proposal'), section('Problem')), kinds: KINDS }));
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['section-order', '/blocks/0']]);
  assert.match(rows[0].message, /the rfc kind puts "Proposal" after "Problem"/);
});

test('config\'s kinds are used when kinds is absent, and name is matched against the match globs', async () => {
  const config = { kinds: { rfc: RFC } };
  const thin = doc(undefined, section('Problem'), section('Proposal', 2));
  const rows = structure(await call({ doc: thin, config, name: 'rfcs/0001.json' }));
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['short-section', '/blocks/2']]);
  // A name the globs do not take is no kind; kinds given beside config wins.
  assert.deepEqual(structure(await call({ doc: thin, config, name: 'notes/0001.json' })), []);
  assert.deepEqual(structure(await call({ doc: thin, config, kinds: KINDS, name: 'rfcs/0001.json' })), []);
  // only_checks cannot name structure, so it leaves it out and says so.
  assert.equal((await call({ doc: thin, config, name: 'rfcs/0001.json', only_checks: ['validate'] })).skipped.structure, 'left out by only_checks');
});

test('a bad kinds value is InvalidParams naming the entry', async () => {
  const one = doc('rfc', section('Problem'));
  await assert.rejects(callTool({}, 'check', { doc: one, kinds: { rfc: { sections: [{ heading: 'Problem', minWord: 5 }] } } }), invalid(/^kinds: unknown key "kinds\.rfc\.sections\[0\]\.minWord".*Did you mean minWords\?$/));
  await assert.rejects(callTool({}, 'check', { doc: one, kinds: { rfc: { sections: [] } } }), invalid(/"kinds\.rfc\.sections" must be a list of sections/));
  await assert.rejects(callTool({}, 'check', { doc: one, kinds: [] }), invalid(/"kinds" must be an object/));
  await assert.rejects(callTool({}, 'check', { doc: one, config: { kinds: { rfc: { sections: [{ title: 'Problem' }] } } } }), invalid(/kinds\.rfc\.sections\[0\]/));
});

test('the structure rows equal portable-doc check --json on the same doc and portable-doc.json', async () => {
  const config = { kinds: { rfc: RFC, runbook: { sections: [{ heading: 'Steps' }, { heading: 'Rollback' }] } } };
  const docs = {
    'rfcs/order.json': doc(undefined, section('Proposal', 6), section('Problem')),
    'rfcs/thin.json': doc(undefined, section('Problem'), section('Proposal', 2)),
    'ops/memo.json': doc('runbok', section('Steps')),
    'ops/restart.json': doc('runbook', section('Steps')),
  };
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-check-kinds-')));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
    for (const [name, value] of Object.entries(docs)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
    }
    for (const [name, value] of Object.entries(docs)) {
      let stdout = '';
      const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
      const back = process.cwd();
      process.chdir(dir);
      try {
        await main(['check', name, '--json'], io);
      } finally {
        process.chdir(back);
      }
      const cli = JSON.parse(stdout).filter((p) => p.check === 'structure').map(({ file, ...p }) => p);
      assert.ok(cli.length, `${name} has a structure row`);
      const reply = await call({ doc: value, config, name });
      assert.deepEqual(structure(reply).map(({ severity, ...p }) => p), cli, name);
      assert.equal(reply.counts.structure, cli.length);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
