// list-consistency: a list of three or more one-paragraph items mixing full stops and none at the end, or
// capital and lower-case first letters; lint --fix makes the fewer match the more. Off until lint.severity or --only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const RULE = 'list-consistency';
const text = (value) => ({ type: 'text', value });
const list = (...items) => ({ type: 'list', items: items.map((i) => (typeof i === 'string' ? [text(i)] : i)) });
const mine = (problems) => problems.filter((p) => p.rule === RULE).map(({ path: at, message }) => ({ path: at, message }));
const words = (b) => b.items.map((i) => (Array.isArray(i) ? i : i.content ?? [text(i.text)]).map((n) => n.value ?? n.children.map((c) => c.value).join('')).join(''));

const STOPS = 'the list\'s items end in a full stop but item 3; end it with one too';
const CAPS = 'the list\'s items start with a capital letter but item 1; capitalise it';
const doc = () => ({ title: 'Setup', blocks: [list('Install the tool.', 'Configure it.', 'Run tests'), list('install', 'Configure', 'Run')] });

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

/** A temp git root holding doc.json, and `config` as portable-doc.json when given. */
function folder(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'list-consistency-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

test('two items ending in "." and one not are named, and so is "install" among capitals; fix adds the full stop and the capital', () => {
  const { blocks } = doc();
  assert.deepEqual(mine(lint(blocks)), [{ path: '/blocks/0', message: STOPS }, { path: '/blocks/1', message: CAPS }]);
  const { fixes } = fixDoc(blocks);
  assert.deepEqual(fixes.filter((f) => f.rule === RULE).map((f) => [f.path, f.message]), [['/blocks/0', 'Run tests -> Run tests.'], ['/blocks/1', 'install -> Install']]);
  assert.deepEqual(words(blocks[0]), ['Install the tool.', 'Configure it.', 'Run tests.']);
  assert.deepEqual(words(blocks[1]), ['Install', 'Configure', 'Run']);
  assert.deepEqual(mine(lint(blocks)), []);
  assert.deepEqual(fixDoc(blocks).fixes, []);
});

test('most items with no full stop lose the odd one; a lower-case majority is named but not recased', () => {
  const blocks = [list('Check the tides', 'Pack a jacket.', 'Tell someone'), list('check the tides', 'pack a jacket', 'Tell someone')];
  assert.deepEqual(mine(lint(blocks)).map((p) => p.message), ['the list\'s items end with no full stop but item 2; take its full stop off', 'the list\'s items start with a lower-case letter but item 3; write it lower-case unless a name starts it']);
  fixDoc(blocks);
  assert.deepEqual(words(blocks[0]), ['Check the tides', 'Pack a jacket', 'Tell someone']);
  assert.deepEqual(words(blocks[1]), ['check the tides', 'pack a jacket', 'Tell someone']);
});

test('an item ending in ? ! : or code, or starting with code, a number or a term, is left alone; a full stop goes after a link', () => {
  const asks = list('Is the tide in?', 'Pack a jacket.', 'Tell someone');
  const code = list([text('Run '), { type: 'code', value: 'npm test' }], [{ type: 'code', value: 'npm' }, text(' installs it.')], '3 ropes.', 'Pack a jacket.', 'Tell someone.');
  const link = list([text('Read the '), { type: 'link', href: '#tides', children: [text('tide tables')] }], 'Pack a jacket.', 'Tell someone.');
  const blocks = [asks, code, link, list('npm install', 'Configure it', 'Run it')];
  assert.deepEqual(mine(lint(blocks, String, { terms: { NPM: 'npm' } })).map((p) => p.path), ['/blocks/0', '/blocks/2']);
  assert.deepEqual(mine(lint(blocks)).map((p) => p.path), ['/blocks/0', '/blocks/2', '/blocks/3']);
  fixDoc(blocks, new Set(), { NPM: 'npm' });
  assert.deepEqual(words(asks), ['Is the tide in?', 'Pack a jacket.', 'Tell someone.']);
  assert.deepEqual(link.items[0].at(-1), text('.'));
  assert.deepEqual(link.items[0][1].children, [text('tide tables')]);
  assert.deepEqual(mine(lint(blocks, String, { terms: { NPM: 'npm' } })), []);
});

test('a list of two items, one with a list under an item, and a list in a table are skipped; a checklist is not', () => {
  const nested = { type: 'list', items: [[text('Pack.')], [text('Sail.')], { content: [text('Moor')], children: [list('a', 'b')] }] };
  const table = { type: 'table', rows: [[{ type: 'list', items: [[text('a.')], [text('b')], [text('c')]] }]] };
  assert.deepEqual(mine(lint([list('Pack a jacket.', 'Tell someone'), nested, table])), []);
  const checklist = { type: 'list', task: true, items: [{ checked: true, text: 'Pack.' }, { checked: false, text: 'Sail.' }, { checked: false, text: 'Moor' }] };
  assert.deepEqual(mine(lint([checklist])).map((p) => p.path), ['/blocks/0']);
});

test('off by default: lint, --fix and MCP lint leave it out until lint.severity or --only turns it on, and MCP lint matches lint', async () => {
  const off = folder();
  const on = folder({ lint: { severity: { [RULE]: 'warning' } } });
  try {
    assert.ok(!(await call(off, ['lint', 'doc.json', '--json'])).stdout.includes(RULE));
    assert.equal((await callTool({}, 'lint', { doc: doc() })).structuredContent.problems.filter((p) => p.rule === RULE).length, 0);
    const only = await call(off, ['lint', 'doc.json', '--json', '--only', RULE]);
    assert.equal(only.status, 1, only.stderr);
    assert.deepEqual(JSON.parse(only.stdout), [{ rule: RULE, path: '/blocks/0', message: STOPS }, { rule: RULE, path: '/blocks/1', message: CAPS }]);
    const set = await call(on, ['lint', 'doc.json', '--json']);
    const cli = mine(JSON.parse(set.stdout));
    assert.deepEqual(cli, [{ path: '/blocks/0', message: STOPS }, { path: '/blocks/1', message: CAPS }]);
    const mcp = (await callTool({}, 'lint', { doc: doc(), config: { lint: { severity: { [RULE]: 'warning' } } } })).structuredContent.problems;
    assert.deepEqual(mine(mcp), cli);
    assert.equal(mcp.find((p) => p.rule === RULE).severity, 'warning');
    const unfixed = await call(off, ['lint', 'doc.json', '--fix']);
    assert.deepEqual(JSON.parse(unfixed.stdout).blocks, doc().blocks);
    const fixed = await call(on, ['lint', 'doc.json', '--fix']);
    assert.deepEqual(JSON.parse(fixed.stdout).blocks.map(words), [['Install the tool.', 'Configure it.', 'Run tests.'], ['Install', 'Configure', 'Run']]);
    assert.match(fixed.stderr, /doc\.json: fixed list-consistency at \/blocks\/0: Run tests -> Run tests\.\n/);
  } finally {
    fs.rmSync(off, { recursive: true, force: true });
    fs.rmSync(on, { recursive: true, force: true });
  }
});
