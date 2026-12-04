// link-target-mismatch: a link whose words name another heading than the one it points at, as "see
// Installation" linking #configuration, in one doc or across a folder; off until lint.severity or --only turns it on.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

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

const text = (value) => [{ type: 'text', value }];
const heading = (words) => ({ type: 'heading', level: 2, content: text(words) });
const link = (href, words) => ({ type: 'paragraph', content: [{ type: 'link', href, children: text(words) }] });
const RULE = 'link-target-mismatch';
const mine = (problems) => problems.filter((p) => p.rule === RULE).map(({ path: at, message }) => ({ path: at, message }));

const one = [heading('Installation'), link('#configuration', 'see Installation'), heading('Configuration')];
const ONE = 'the link to #configuration reads "see Installation", which names the heading "Installation" at /blocks/0, but points at the heading "Configuration" at /blocks/2; point it at #installation or change its words';
// guide.json has Setup and Upgrade; readme.json links to Setup with Upgrade's words.
const guide = { title: 'Guide', blocks: [heading('Setup'), heading('Upgrade')] };
const readme = { title: 'Readme', blocks: [link('./guide.json#setup', 'see the "Upgrade" section')] };
const CROSS = 'the link to ./guide.json#setup reads "see the "Upgrade" section", which names the heading "Upgrade" at /blocks/1 in ./guide.json, but points at the heading "Setup" at /blocks/0; point it at ./guide.json#upgrade or change its words';
const ON = { lint: { severity: { [RULE]: 'warning' } } };

/** A temp git root holding docs/guide.json and docs/readme.json, and `config` as portable-doc.json when given. */
function folder(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-mismatch-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'guide.json'), JSON.stringify(guide));
  fs.writeFileSync(path.join(dir, 'docs', 'readme.json'), JSON.stringify(readme));
  fs.writeFileSync(path.join(dir, 'docs', 'one.json'), JSON.stringify({ title: 'One', blocks: one }));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

test('"see Installation" linking #configuration in a doc with both headings names both; "Configuration" does not', () => {
  assert.deepEqual(mine(lint(structuredClone(one))), [{ path: '/blocks/1', message: ONE }]);
  const right = [heading('Installation'), link('#configuration', 'the Configuration chapter'), heading('Configuration')];
  assert.deepEqual(mine(lint(right)), []);
  // Words naming no heading, or a #name no heading has, are left alone.
  assert.deepEqual(mine(lint([heading('Installation'), link('#configuration', 'the settings'), heading('Configuration'), link('#nowhere', 'Installation')])), []);
});

test('"click here" to the wrong heading is link-vague\'s, not this rule\'s', () => {
  const vague = [heading('Here'), link('#configuration', 'click here'), heading('Configuration'), link('#configuration', 'here')];
  const found = lint(vague);
  assert.deepEqual(mine(found), []);
  assert.deepEqual(found.filter((p) => p.rule === 'link-vague').map((p) => p.path), ['/blocks/1', '/blocks/3']);
});

test('off by default: lint, --only and lint.severity', async () => {
  const off = folder();
  const on = folder(ON);
  try {
    const plain = await call(off, ['lint', 'docs', '--json']);
    assert.ok(!plain.stdout.includes(RULE), plain.stdout);
    const only = await call(off, ['lint', 'docs/one.json', '--json', '--only', RULE]);
    assert.equal(only.status, 1, only.stdout + only.stderr);
    assert.deepEqual(JSON.parse(only.stdout), [{ rule: RULE, path: '/blocks/1', message: ONE }]);
    const set = await call(on, ['lint', 'docs/one.json', '--json']);
    assert.deepEqual(mine(JSON.parse(set.stdout)), [{ path: '/blocks/1', message: ONE }]);
    assert.ok(JSON.parse(set.stdout).find((p) => p.rule === RULE).severity === 'warning');
    assert.deepEqual((await callTool({}, 'lint', { doc: { blocks: one } })).structuredContent.problems.filter((p) => p.rule === RULE), []);
  } finally {
    fs.rmSync(off, { recursive: true, force: true });
    fs.rmSync(on, { recursive: true, force: true });
  }
});

test('a cross-doc link ./guide.json#setup with the words of guide\'s other heading is named when linting the folder', async () => {
  const dir = folder();
  try {
    const r = await call(dir, ['lint', 'docs', '--json', '--only', RULE]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const found = JSON.parse(r.stdout).flatMap((d) => d.problems.map((p) => ({ file: path.basename(d.file), ...p })));
    assert.deepEqual(found, [{ file: 'one.json', rule: RULE, path: '/blocks/1', message: ONE }, { file: 'readme.json', rule: RULE, path: '/blocks/0', message: CROSS }]);
    // Alone, readme.json does not have guide.json at hand.
    const alone = await call(dir, ['lint', 'docs/readme.json', '--json', '--only', RULE]);
    assert.equal(alone.status, 0, alone.stdout + alone.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP lint with a list matches the folder lint; with one doc, or without the rule turned on, nothing', async () => {
  const docs = [{ name: 'docs/readme.json', doc: readme }, { name: 'docs/guide.json', doc: guide }];
  const reply = (await callTool({}, 'lint', { docs, config: ON })).structuredContent;
  assert.deepEqual(reply.docs.map((d) => [d.name, mine(d.problems)]), [['docs/guide.json', []], ['docs/readme.json', [{ path: '/blocks/0', message: CROSS }]]]);
  assert.equal(reply.docs[1].problems.find((p) => p.rule === RULE).uri, `portable-doc://rules/${RULE}`);
  const only = (await callTool({}, 'lint', { docs, only: [RULE] })).structuredContent;
  assert.deepEqual(only.summary, { by_rule: { [RULE]: 1 }, docs_with_problems: 1 });
  const alone = (await callTool({}, 'lint', { doc: readme, config: ON })).structuredContent;
  assert.deepEqual(mine(alone.problems), []);
  const off = (await callTool({}, 'lint', { docs })).structuredContent;
  assert.deepEqual(off.summary.by_rule[RULE], undefined);
});
