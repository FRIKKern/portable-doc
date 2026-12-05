// SPDX-License-Identifier: Apache-2.0
// lint's link-target-mismatch: a #name or doc.json#name link whose words name another heading of the doc it
// reaches than the one it points at; off until lint.linkTargetMismatch, not fixable, over a folder and from MCP
// lint with docs too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const ON = { lint: { linkTargetMismatch: true } };
const text = (value) => ({ type: 'text', value });
const heading = (words, id) => ({ type: 'heading', level: 2, ...(id ? { id } : {}), content: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const ours = (problems) => problems.filter((p) => p.rule === 'link-target-mismatch');
const row = ({ rule, path, message }) => ({ rule, path, message });

// A doc with both headings, its one link's words and address given.
const doc = (words, href) => [para('Before you sail, see ', link(href, words), '.'), heading('Installation', 'installation'), para('Install the tide app.'), heading('Configuration', 'configuration'), para('Choose your harbour.')];
const mine = (blocks, options = { linkTargetMismatch: true }) => ours(lint(blocks, String, options));

/** The CLI's `lint --json` output for `files` ({ name: blocks }) in a temp git root with `config` as its portable-doc.json, `args` the paths to lint. */
async function cli(files, config, args) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'link-mismatch-'));
  fs.mkdirSync(path.join(root, '.git'));
  for (const [name, blocks] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), JSON.stringify({ blocks }));
  }
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', ...args, '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return JSON.parse(r.stdout);
}

test('"see Installation" linking #configuration is named with both headings; not fixable', async () => {
  const [p, ...more] = ours(await cli({ 'doc.json': doc('see Installation', '#configuration') }, ON, ['doc.json']));
  assert.deepEqual(more, []);
  assert.equal(p.path, '/blocks/0');
  assert.equal(p.message, 'the link to #configuration reads "see Installation", the heading "Installation", but goes to the heading "Configuration"; point it at #installation or give it words for "Configuration"');
  assert.equal(LINT_FIXABLE.has('link-target-mismatch'), false);
  // the, section, chapter and quotes are left out of the words; any case.
  assert.equal(mine(doc('the “installation” section', '#configuration')).length, 1);
});

test('words for the heading the link reaches, its id, or no heading at all are left alone', () => {
  assert.deepEqual(mine(doc('Configuration', '#configuration')), []);
  assert.deepEqual(mine(doc('see the Configuration section', '#configuration')), []);
  assert.deepEqual(mine(doc('configuration', '#configuration')), []);
  assert.deepEqual(mine(doc('the harbour settings', '#configuration')), []);
  // A #name no heading has is links --check's.
  assert.deepEqual(mine(doc('Installation', '#nowhere')), []);
});

test('"click here" is left to link-vague', () => {
  const problems = lint(doc('click here', '#configuration'), String, { linkTargetMismatch: true });
  assert.deepEqual(ours(problems), []);
  assert.ok(problems.some((p) => p.rule === 'link-vague'));
});

test('off by default and with lint.linkTargetMismatch false; lint.severity off silences it', async () => {
  const blocks = doc('Installation', '#configuration');
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual(ours(await cli({ 'doc.json': blocks }, undefined, ['doc.json'])), []);
  assert.deepEqual(ours(await cli({ 'doc.json': blocks }, { lint: { linkTargetMismatch: false } }, ['doc.json'])), []);
  assert.deepEqual(ours(await cli({ 'doc.json': blocks }, { lint: { linkTargetMismatch: true, severity: { 'link-target-mismatch': 'off' } } }, ['doc.json'])), []);
  const e = await callTool({}, 'lint', { doc: { blocks }, config: { lint: { linkTargetMismatch: 'yes' } } }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.linkTargetMismatch" must be true or false/);
});

// guide.json has Setup and Upgrade; start.json links ./guide.json#setup with words naming Upgrade.
const GUIDE = [heading('Setup', 'setup'), para('Set the boat up.'), heading('Upgrade', 'upgrade'), para('Fit the new engine.')];
const START = [para('When the new engine comes, read ', link('./guide.json#setup', 'Upgrade'), '.'), para('Or read ', link('./guide.json#setup', 'Setup'), ' first.')];
const CROSS = 'the link to ./guide.json#setup reads "Upgrade", the heading "Upgrade", but goes to the heading "Setup"; point it at #upgrade or give it words for "Setup"';

test('a cross-doc link ./guide.json#setup naming guide\'s other heading is named when linting the folder, not start.json alone', async () => {
  const rows = await cli({ 'docs/guide.json': GUIDE, 'docs/start.json': START }, ON, ['docs']);
  const start = rows.find((d) => d.file.endsWith('start.json'));
  assert.deepEqual(ours(start.problems).map(row), [{ rule: 'link-target-mismatch', path: '/blocks/0', message: CROSS }]);
  assert.deepEqual(ours(rows.find((d) => d.file.endsWith('guide.json')).problems), []);
  assert.deepEqual(ours(await cli({ 'docs/guide.json': GUIDE, 'docs/start.json': START }, ON, ['docs/start.json'])), []);
});

test('MCP lint with docs matches the folder; with one doc the cross-doc link is left', async () => {
  const docs = [{ name: 'guide.json', doc: { blocks: GUIDE } }, { name: 'start.json', doc: { blocks: START } }];
  const { docs: rows } = (await callTool({}, 'lint', { docs, config: ON })).structuredContent;
  assert.deepEqual(ours(rows.find((d) => d.name === 'start.json').problems).map(row), [{ rule: 'link-target-mismatch', path: '/blocks/0', message: CROSS }]);
  assert.deepEqual(ours((await callTool({}, 'lint', { doc: { blocks: START }, config: ON })).structuredContent.problems), []);
  const blocks = doc('Installation', '#configuration');
  assert.deepEqual(ours((await callTool({}, 'lint', { doc: { blocks }, config: ON })).structuredContent.problems).map(row), mine(blocks).map(row));
});
