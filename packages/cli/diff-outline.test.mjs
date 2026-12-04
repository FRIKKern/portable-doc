import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-outline-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (name, doc) => {
  const file = path.join(tmp, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const h = (text, level = 2, id) => ({ type: 'heading', level, text, ...(id ? { id } : {}) });
const p = (text) => ({ type: 'paragraph', text });
// Usage moved up, Setup retitled Configure (no ids: paired by its text), Old notes removed, Upgrade added.
const before = { title: 'Guide', blocks: [h('Guide', 1), p('Welcome to the guide.'), h('Install'), p('Run the installer and wait.'), h('Setup'), p('Set the port and the host name.'), h('Old notes'), p('These notes are gone now.'), h('Usage'), p('Start it with one command.'), h('FAQ'), p('Ask us anything.'), h('Support'), p('Write to the team.')] };
const edited = { title: 'Guide', blocks: [h('Guide', 1), p('Welcome to the guide.'), h('Usage'), p('Start it with one command, then wait.'), h('Install'), p('Run the installer and wait.'), h('Configure'), p('Set the port and the host name.'), h('FAQ'), p('Ask us anything.'), h('Upgrade'), p('Run the new version first.'), h('Support'), p('Write to the team.')] };
const [a, b] = [write('a.json', before), write('b.json', edited)];

test('diff --outline marks each section added, removed, moved or retitled, with its words before and after', async () => {
  const r = await call(['diff', a, b, '--outline']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(r.stdout.split('\n').slice(1), [
    '  1 Guide  41 → 42 words',
    '>   1.1 Usage (was 1.4)  6 → 8 words',
    '    1.2 Install  6 words',
    '~   1.3 Configure (was "Setup")  8 words',
    '-   Old notes (was 1.3)  7 words',
    '    1.4 FAQ  4 words',
    '+   1.5 Upgrade  6 words',
    '    1.6 Support  5 words',
    '',
  ]);
  assert.match(r.stdout, /: 1 added, 1 removed, 1 moved, 1 retitled, 4 unchanged\n/);
  const same = await call(['diff', a, a, '--outline']);
  assert.equal(same.status, 0);
  assert.match(same.stdout, /: 7 unchanged\n {2}1 Guide {2}41 words\n/);
  const colored = await call(['diff', a, b, '--outline', '--color', 'always']);
  assert.match(colored.stdout, /\u001b\[2m {2}1 Guide/);
  assert.match(colored.stdout, /\u001b\[32m\+ {3}1\.5 Upgrade/);
});

test('a heading id beats its text: two sections that swapped titles are retitled, not moved', async () => {
  const x = write('ids-a.json', [h('Alpha', 2, 'a'), p('One two three.'), h('Beta', 2, 'b'), p('Four five six.')]);
  const y = write('ids-b.json', [h('Beta', 2, 'a'), p('One two three.'), h('Alpha', 2, 'b'), p('Four five six.')]);
  const r = await call(['diff', x, y, '--outline', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => [row.status, row.from.heading, row.to.heading]), [['retitled', 'Alpha', 'Beta'], ['retitled', 'Beta', 'Alpha']]);
});

test('--json gives { path, status, from, to, words } per section; --markdown a nested list', async () => {
  const rows = JSON.parse((await call(['diff', a, b, '--outline', '--json'])).stdout);
  assert.deepEqual(rows[1], { path: '/blocks/2', status: 'moved', from: { path: '/blocks/8', number: '1.4', heading: 'Usage' }, to: { path: '/blocks/2', number: '1.1', heading: 'Usage' }, words: { before: 6, after: 8 } });
  assert.deepEqual(rows[4], { path: '/blocks/6', status: 'removed', from: { path: '/blocks/6', number: '1.3', heading: 'Old notes' }, to: null, words: { before: 7, after: null } });
  assert.deepEqual(rows.find((row) => row.status === 'added').words, { before: null, after: 6 });
  const md = await call(['diff', a, b, '--outline', '--markdown']);
  assert.equal(md.status, 1);
  const lines = md.stdout.split('\n');
  assert.equal(lines[1], '');
  assert.equal(lines[2], '- 1 Guide (41 → 42 words)');
  assert.equal(lines[3], '  - **moved** 1\\.1 Usage (was 1\\.4) (6 → 8 words)');
  assert.ok(lines.includes('  - **added** 1\\.5 Upgrade (6 words)'), md.stdout);
  for (const flag of ['--stat', '--text', '--html']) assert.equal((await call(['diff', a, b, '--outline', flag])).status, 2, flag);
});

test('two folders print each changed doc with its outline under it, and --json adds the rows', async () => {
  write('old/g.json', before);
  write('new/g.json', edited);
  const [olds, news] = [path.join(tmp, 'old'), path.join(tmp, 'new')];
  const r = await call(['diff', olds, news, '--outline']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^~ g\.json {2}.*\n {6}1 Guide {2}41 → 42 words\n/);
  assert.match(r.stdout, /\n {4}>   1\.1 Usage \(was 1\.4\)/);
  const json = JSON.parse((await call(['diff', olds, news, '--outline', '--json'])).stdout);
  assert.deepEqual(json.changed[0].outline, JSON.parse((await call(['diff', a, b, '--outline', '--json'])).stdout));
});

test('MCP diff view outline gives the same rows as diff --outline --json', async () => {
  const out = (await callTool({}, 'diff', { a: before, b: edited, view: 'outline' })).structuredContent;
  assert.equal(out.same, false);
  assert.deepEqual(out.outline, JSON.parse((await call(['diff', a, b, '--outline', '--json'])).stdout));
  assert.equal((await callTool({}, 'diff', { a: before, b: before, view: 'outline' })).structuredContent.same, true);
});
