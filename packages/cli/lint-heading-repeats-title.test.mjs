// SPDX-License-Identifier: Apache-2.0
// lint's heading-repeats-title: a first heading that only repeats meta.title (case and punctuation aside), off until
// lint.headingRepeatsTitle, on under the strict profile; lint --fix removes it unless a link in the folder reaches it
// or another heading of its level follows, and says why it left one; MCP lint gives the same rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-heading-title-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const h = (level, words, id) => ({ type: 'heading', level, content: [text(words)], ...(id ? { id } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const said = 'Run the installer and follow the steps on the screen.';
const titled = (title, blocks) => ({ meta: { title }, blocks });
const rule = (problems) => problems.filter((p) => p.rule === 'heading-repeats-title');
const on = (doc) => rule(lint(structuredClone(doc.blocks), String, { headingRepeatsTitle: true, meta: doc.meta }));

async function call(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const folder = (name, files) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  for (const [file, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
  return dir;
};
const readDoc = (dir, file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));

test('a doc titled "Install guide" starting with the heading "Install Guide." is named; another first heading, a later one or no title is not', () => {
  const doc = titled('Install guide', [h(1, 'Install Guide.'), para(said), h(2, 'Steps'), para(said)]);
  assert.deepEqual(on(doc), [{ rule: 'heading-repeats-title', path: '/blocks/0', message: 'the first heading "Install Guide." only repeats the doc title "Install guide", so pages show it twice at the top; remove the heading' }]);
  assert.equal(on(titled(' install-guide! ', [h(2, 'Install  guide'), para(said)])).length, 0, 'a hyphen joins words, so they differ');
  assert.equal(on(titled('Install guide:', [h(2, '  install GUIDE '), para(said)])).length, 1);
  assert.deepEqual(on(titled('Install guide', [h(1, 'Before you start'), para(said)])), []);
  assert.deepEqual(on(titled('Install guide', [para(said), h(1, 'Install guide')])), [], 'only the first block');
  assert.deepEqual(on({ blocks: [h(1, 'Install guide'), para(said)] }), [], 'no title');
  assert.deepEqual(on(titled('', [h(1, ''), para(said)])), [], 'an empty title');
  assert.deepEqual(rule(lint(structuredClone(doc.blocks), String, { meta: doc.meta })), [], 'off until lint.headingRepeatsTitle');
});

test('the strict profile turns it on and lint --fix removes the heading; lint.severity applies; a wrong value is refused', async () => {
  const doc = titled('Install guide', [h(1, 'Install Guide.'), para(said), h(2, 'Steps'), para(said)]);
  const dir = folder('strict', { 'doc.json': doc });
  assert.deepEqual(rule(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)), []);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict', lint: { severity: { 'heading-repeats-title': 'error' } } }));
  const strict = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(rule(JSON.parse(strict.stdout)).map((p) => [p.path, p.severity]), [['/blocks/0', 'error']], strict.stderr);
  const fixed = await call(['lint', '--fix', '--write', 'doc.json'], dir);
  assert.match(fixed.stderr, /doc\.json: fixed heading-repeats-title at \/blocks\/0: Install Guide\. -> removed\n/);
  assert.deepEqual(readDoc(dir, 'doc.json').blocks, [para(said), h(2, 'Steps'), para(said)]);
  assert.deepEqual(rule(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)), [], 'a second run finds none');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { headingRepeatsTitle: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.headingRepeatsTitle" must be true or false/);
});

test('lint --fix keeps a heading with an id another doc links to, and one with a heading of its level after it, saying why', async () => {
  const config = { lint: { headingRepeatsTitle: true } };
  const linked = titled('Install guide', [h(1, 'Install guide', 'install'), para(said)]);
  const peer = titled('Install guide', [h(1, 'Install guide'), para(said), h(1, 'Uninstall'), para(said)]);
  const other = { blocks: [para('Read ', { type: 'link', href: './linked.json#install', children: [text('the install guide')] }, ' first.')] };
  const dir = folder('kept', { 'portable-doc.json': config, 'linked.json': linked, 'peer.json': peer, 'other.json': other });
  const r = await call(['lint', '--fix', '--write', '.'], dir);
  assert.match(r.stderr, /linked\.json: left heading-repeats-title at \/blocks\/0: a link reaches its anchor #install; move it and remove the heading by hand\n/);
  assert.match(r.stderr, /peer\.json: left heading-repeats-title at \/blocks\/0: the h1 heading "Uninstall" follows at its level, so removing it would change the outline\n/);
  assert.deepEqual(readDoc(dir, 'linked.json'), linked);
  assert.deepEqual(readDoc(dir, 'peer.json'), peer);
  assert.deepEqual(rule(JSON.parse((await call(['lint', '--json', 'linked.json'], dir)).stdout)).map((p) => p.path), ['/blocks/0'], 'still reported');
});

test('MCP lint gives the same rows under the strict profile and the config key, and its fix removes the heading', async () => {
  const doc = titled('Install guide', [h(2, 'Install guide'), para(said)]);
  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const dir = folder('mcp', { 'doc.json': doc, 'portable-doc.json': { extends: 'strict' } });
  const cli = rule(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)).map(strip);
  assert.equal(cli.length, 1);
  assert.deepEqual(rule((await callTool({}, 'lint', { doc, profile: 'strict' })).structuredContent.problems).map(strip), cli);
  assert.deepEqual(rule((await callTool({}, 'lint', { doc, config: { lint: { headingRepeatsTitle: true } } })).structuredContent.problems).map(strip), cli);
  assert.deepEqual(rule((await callTool({}, 'lint', { doc })).structuredContent.problems), []);
  const fix = (await callTool({}, 'lint', { doc, profile: 'strict', fix: true })).structuredContent;
  assert.deepEqual(fix.doc.blocks, [para(said)]);
  assert.deepEqual(fix.fixed.filter((f) => f.rule === 'heading-repeats-title'), [{ rule: 'heading-repeats-title', path: '/blocks/0', before: 'Install guide', after: 'removed' }]);
});
