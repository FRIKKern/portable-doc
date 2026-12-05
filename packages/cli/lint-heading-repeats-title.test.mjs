// SPDX-License-Identifier: Apache-2.0
// lint's heading-repeats-title: a doc whose first block is a heading that only repeats its title, case,
// punctuation and spaces aside, off until lint.headingRepeatsTitle, on under the strict profile; lint --fix
// removes the heading unless a link in its folder reaches it or another heading sits at its level, and MCP
// lint gives the same rows and fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixTitleHeading, titleOf } from './lint-heading-title.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-heading-repeats-title-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const h = (level, words, id) => ({ type: 'heading', level, ...(id ? { id } : {}), content: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const said = 'Download the tool and run it once.';
const title = 'Install guide';
const on = (blocks, t = title) => lint(blocks, String, { headingRepeatsTitle: true, title: t }).filter((p) => p.rule === 'heading-repeats-title');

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

test('a first heading "Install Guide." under the title "Install guide" is named; another heading, a paragraph first or no title is not', () => {
  assert.deepEqual(on([h(1, 'Install Guide.'), para(said)]), [
    { rule: 'heading-repeats-title', path: '/blocks/0', message: 'the first heading "Install Guide." only repeats the doc\'s title "Install guide", so pages show it twice; remove the heading' },
  ]);
  assert.equal(on([h(2, '  install   guide! ')]).length, 1, 'any level, case, punctuation and spaces aside');
  assert.deepEqual(on([h(1, 'Install steps'), para(said)]), [], 'other words');
  assert.deepEqual(on([para(said), h(1, 'Install guide')]), [], 'only the first block');
  assert.deepEqual(on([h(1, 'Install guide')], null), [], 'a doc with no title');
  assert.deepEqual(lint([h(1, 'Install guide')], String, { title }), [], 'off until lint.headingRepeatsTitle');
  assert.equal(titleOf({ title: ' Install guide ', blocks: [] }), title);
  assert.equal(titleOf({ meta: { title }, blocks: [] }), title);
  assert.equal(titleOf([h(1, 'Install guide')]), undefined);
  assert.ok(LINT_FIXABLE.has('heading-repeats-title'));
});

test('the fix removes the heading, and keeps one a link reaches or with another heading at its level, saying why', () => {
  const blocks = [h(1, 'Install Guide.'), para(said), h(2, 'Steps'), para(said)];
  assert.deepEqual(fixTitleHeading(blocks, { on: true, title }), { fixes: [{ rule: 'heading-repeats-title', path: '/blocks/0', message: 'removed' }], left: [] });
  assert.deepEqual(blocks, [para(said), h(2, 'Steps'), para(said)]);
  const linked = [h(1, 'Install guide'), para('See ', { type: 'link', href: '#install-guide', children: [text('the top')] }, '.')];
  assert.deepEqual(fixTitleHeading(linked, { on: true, title }).left, [{ rule: 'heading-repeats-title', path: '/blocks/0', message: 'kept, as a link reaches its anchor #install-guide' }]);
  assert.equal(linked.length, 2);
  const peers = [h(1, 'Install guide'), para(said), h(1, 'Uninstall'), para(said)];
  assert.deepEqual(fixTitleHeading(peers, { on: true, title }).left, [{ rule: 'heading-repeats-title', path: '/blocks/0', message: 'kept, as the h1 at /blocks/2 would lose the section above it' }]);
  assert.equal(peers.length, 4);
  assert.deepEqual(fixTitleHeading([h(1, 'Install guide')], { title }), { fixes: [], left: [] }, 'off: nothing');
});

test('lint --fix removes it; a heading whose id another doc in the folder links to is named and kept; strict turns it on; MCP lint matches', async () => {
  const dir = path.join(tmp, 'folder');
  fs.mkdirSync(dir);
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  const plain = { title, blocks: [h(1, 'Install Guide.'), para(said), h(2, 'Steps'), para(said)] };
  const pinned = { title: 'Upgrade guide', blocks: [h(1, 'Upgrade guide', 'upgrade'), para(said)] };
  write('install.json', plain);
  write('upgrade.json', pinned);
  write('index.json', { title: 'Guides', blocks: [para('Read ', { type: 'link', href: './upgrade.json#upgrade', children: [text('the upgrade steps')] }, '.')] });
  const rules = (out) => JSON.parse(out).filter((p) => p.rule === 'heading-repeats-title').map((p) => p.path);
  assert.deepEqual(rules((await call(['lint', '--json', 'install.json'], dir)).stdout), [], 'off by default');

  write('portable-doc.json', { extends: 'strict' });
  const strict = await call(['lint', '--json', 'install.json'], dir);
  const rows = JSON.parse(strict.stdout).filter((p) => p.rule === 'heading-repeats-title');
  assert.deepEqual(rows.map((p) => p.path), ['/blocks/0'], strict.stderr);
  write('portable-doc.json', { lint: { headingRepeatsTitle: true, severity: { 'heading-repeats-title': 'error' } } });
  const rated = JSON.parse((await call(['lint', '--json', 'install.json'], dir)).stdout).filter((p) => p.rule === 'heading-repeats-title');
  assert.deepEqual(rated.map((p) => p.severity), ['error'], 'lint.severity applies');
  write('portable-doc.json', { lint: { headingRepeatsTitle: 'yes' } });
  assert.match((await call(['lint', 'install.json'], dir)).stderr, /"lint\.headingRepeatsTitle" must be true or false/);

  write('portable-doc.json', { lint: { headingRepeatsTitle: true } });
  const kept = await call(['lint', '--fix', '--write', 'upgrade.json'], dir);
  assert.match(kept.stderr, /upgrade\.json: left heading-repeats-title at \/blocks\/0: kept, as a link reaches its anchor #upgrade/);
  assert.match(kept.stdout, /heading-repeats-title at \/blocks\/0/, 'still named');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'upgrade.json'), 'utf8')), pinned);
  const fixed = await call(['lint', '--fix', '--write', 'install.json'], dir);
  assert.match(fixed.stderr, /install\.json: fixed heading-repeats-title at \/blocks\/0: removed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'install.json'), 'utf8')).blocks, plain.blocks.slice(1));

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const mcpRows = (args) => callTool({}, 'lint', { doc: plain, ...args }).then((r) => r.structuredContent.problems.filter((p) => p.rule === 'heading-repeats-title').map(strip));
  assert.deepEqual(await mcpRows({ profile: 'strict' }), rows.map(strip));
  assert.deepEqual(await mcpRows({ config: { lint: { headingRepeatsTitle: true } } }), rows.map(strip));
  assert.deepEqual(await mcpRows({}), []);
  const viaFix = (await callTool({}, 'lint', { doc: plain, config: { lint: { headingRepeatsTitle: true } }, fix: true })).structuredContent;
  assert.deepEqual(viaFix.doc.blocks, plain.blocks.slice(1));
  assert.deepEqual(viaFix.fixed.filter((f) => f.rule === 'heading-repeats-title'), [{ rule: 'heading-repeats-title', path: '/blocks/0', before: 'heading repeating the title', after: null }]);
});
