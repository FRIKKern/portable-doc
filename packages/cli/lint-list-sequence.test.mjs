// SPDX-License-Identifier: Apache-2.0
// lint's list-sequence: a bullet list of three or more items that reads as steps in order ("First, ...", "Then, ...",
// or in a tutorial or how-to every item a step verb), off until lint.listSequence; --fix makes it a numbered list,
// items, nesting and marks kept, a leading "First, " off; checklists left alone; the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const ON = { lint: { listSequence: true } };
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const bullets = (...items) => ({ type: 'list', items: items.map((i) => (typeof i === 'string' ? [text(i)] : i)) });
const steps = () => bullets('First, install the app', 'Then, configure the port', 'Finally, run it');
const ours = (problems) => problems.filter((p) => p.rule === 'list-sequence');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's `lint --json` (or `lint --fix`) on the doc, with `config` as its portable-doc.json, in a temp git root. */
async function cli(doc, config, args = ['--json']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'list-sequence-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify(doc));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return r;
}
const problemsOf = async (doc, config) => ours(JSON.parse((await cli(doc, config)).stdout));
const mcp = async (doc, config) => ours((await callTool({}, 'lint', { doc, ...(config ? { config } : {}) })).structuredContent.problems);

test('a bullet list "First, install", "Then, configure", "Finally, run" is flagged, and --fix makes it a numbered list "Install", "Configure", "Run"', async () => {
  const problems = await problemsOf({ blocks: [steps()] }, ON);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^the bullet list reads as steps in order \("First", "Then", "Finally"\), .*make it a numbered list or a steps block/);
  assert.ok(LINT_FIXABLE.has('list-sequence'));
  const fixed = await cli({ blocks: [steps()] }, ON, ['--fix', '--only', 'list-sequence']);
  assert.match(fixed.stderr, /fixed list-sequence at \/blocks\/0: bullet list -> numbered list/);
  assert.deepEqual(JSON.parse(fixed.stdout).blocks, [{ type: 'list', ordered: true, items: [[text('Install the app')], [text('Configure the port')], [text('Run it')]] }]);
});

test('the fix keeps marks, nesting, ids and a word that is not set off; a second fix finds nothing', () => {
  const nested = bullets('Third step');
  const blocks = [{ id: 'setup', type: 'bulletList', items: [{ content: [text('First, '), text('install', ['strong']), text(' it')] }, { text: 'next: open it', children: [nested] }, 'Then run it'] }];
  const { fixes } = fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { listSequence: true });
  assert.deepEqual(fixes, [{ rule: 'list-sequence', path: '/blocks/0', message: 'bullet list -> numbered list' }]);
  assert.deepEqual(blocks, [{ id: 'setup', type: 'numbered_list', items: [{ content: [text('Install', ['strong']), text(' it')] }, { text: 'open it', children: [nested] }, 'Then run it'] }]);
  assert.deepEqual(fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { listSequence: true }).fixes, []);
  assert.deepEqual(fixDoc([steps()], new Set(), undefined, undefined, false, undefined, {}).fixes, [], 'no fix while the rule is off');
});

test('a list of facts, a two-item list, a numbered list and one order word are not flagged; a checklist is exempt', async () => {
  const blocks = [
    bullets('Bergen has the most rain', 'Oslo is the capital', 'Alta lies north of the circle'),
    bullets('First, install', 'Then, run'),
    { type: 'list', ordered: true, items: steps().items },
    bullets('First, the good news', 'The tide is low', 'The wind is down'),
    { type: 'list', task: true, items: steps().items },
    { type: 'list', items: [{ checked: false, text: 'First, install' }, { checked: false, text: 'Then, configure' }, { checked: true, text: 'Finally, run' }] },
  ];
  assert.deepEqual(await problemsOf({ blocks }, ON), []);
});

test('in a tutorial or how-to, a list whose every item opens on a step verb is flagged; elsewhere it is not', () => {
  const verbs = [bullets('Install the app', 'Open the settings', 'Run the check')];
  assert.deepEqual(ours(lint(verbs, String, { listSequence: true, meta: { kind: 'how-to' } })).map((p) => p.path), ['/blocks/0']);
  assert.match(ours(lint(verbs, String, { listSequence: true, meta: { kind: 'Tutorial' } }))[0].message, /\(each item an instruction\)/);
  assert.deepEqual(ours(lint(verbs, String, { listSequence: true, meta: { kind: 'reference' } })), []);
  assert.deepEqual(ours(lint([bullets('Install the app', 'Bergen has rain', 'Run the check')], String, { listSequence: true, meta: { kind: 'how-to' } })), []);
});

test('off by default and with lint.listSequence false; lint.severity off silences it; a wrong value is refused', async () => {
  const doc = { blocks: [steps()] };
  assert.deepEqual(await problemsOf(doc), []);
  assert.deepEqual(await problemsOf(doc, { lint: { listSequence: false } }), []);
  assert.deepEqual(await problemsOf(doc, { lint: { listSequence: true, severity: { 'list-sequence': 'off' } } }), []);
  assert.deepEqual(ours(lint(doc.blocks)), []);
  assert.deepEqual(await mcp(doc), []);
  const e = await callTool({}, 'lint', { doc, config: { lint: { listSequence: 'yes' } } }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.listSequence" must be true or false/);
});

test('MCP lint gives the CLI\'s rows, and its fix the CLI\'s numbered list', async () => {
  const doc = { meta: { kind: 'tutorial' }, blocks: [steps(), bullets('Open the app', 'Save the file', 'Close it')] };
  const fromCli = await problemsOf(doc, ON);
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.deepEqual((await mcp(doc, ON)).map(row), fromCli.map(row));
  const fixed = (await callTool({}, 'lint', { doc, config: ON, fix: true, only: ['list-sequence'] })).structuredContent;
  assert.deepEqual(fixed.doc.blocks, JSON.parse((await cli(doc, ON, ['--fix', '--only', 'list-sequence'])).stdout).blocks);
  assert.equal(fixed.doc.blocks[1].ordered, true);
});
