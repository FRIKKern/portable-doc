// SPDX-License-Identifier: Apache-2.0
// tag-unknown: with portable-doc.json's lint.tags, a tag in meta.tags or a #tag node outside the list is
// named with the closest allowed tag (a nested tag counts under its listed parent); lint --fix renames a
// clear one as tags --rename does; without lint.tags the rule is off; MCP lint with that config agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { closestTag, fixTags } from './lint-tags.js';

const text = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const doc = () => ({
  meta: { tags: ['Ops', 'billling'] },
  blocks: [{ type: 'paragraph', content: [text('Page '), tag('ops/oncall'), text(' first.')] }],
});
const policy = { lint: { tags: ['ops', 'billing'] } };

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tag-policy-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '', dir };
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

test('with lint.tags, Ops and billling are named with ops and billing, and the nested #ops/oncall is allowed', async () => {
  const r = await cli(policy, ['lint', 'doc.json', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['tag-unknown', '/meta/tags/0'], ['tag-unknown', '/meta/tags/1']]);
  assert.match(problems[0].message, /^the tag Ops is not in lint\.tags; the closest allowed tag is ops:/);
  assert.match(problems[1].message, /^the tag billling is not in lint\.tags; the closest allowed tag is billing:/);
});

test('lint --fix renames both to the allowed tags and leaves the nested tag; lint is then clean', async () => {
  const r = await cli(policy, ['lint', 'doc.json', '--fix', '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /doc\.json: fixed tag-unknown at \/meta\/tags: Ops -> ops\n/);
  assert.match(r.stderr, /doc\.json: fixed tag-unknown at \/meta\/tags: billling -> billing\n/);
  const fixed = JSON.parse(fs.readFileSync(path.join(r.dir, 'doc.json'), 'utf8'));
  assert.deepEqual(fixed.meta.tags, ['ops', 'billing']);
  assert.deepEqual(fixed.blocks, doc().blocks);
});

test('without lint.tags the rule reports nothing, and an empty lint.tags is a usage error', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json']);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(doc().blocks, String, { meta: doc().meta }), []);
  const empty = await cli({ lint: { tags: [] } }, ['lint', 'doc.json']);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /"lint\.tags" must be a list of the allowed tags/);
});

test('MCP lint with lint.tags in its config gives what the CLI gives, and fix renames the same tags', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: policy })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(policy, ['lint', 'doc.json', '--json'])).stdout), 'MCP adds each row its severity and its rule\'s uri');
  const reply = (await callTool({}, 'lint', { doc: doc(), config: policy, fix: true })).structuredContent;
  assert.deepEqual(reply.fixed, [
    { rule: 'tag-unknown', path: '/meta/tags', before: 'Ops', after: 'ops' },
    { rule: 'tag-unknown', path: '/meta/tags', before: 'billling', after: 'billing' },
  ]);
  assert.deepEqual(reply.problems, []);
});

test('a #tag node is named at its block and renamed with its nested tags; an unclear tag is named but not renamed', () => {
  const blocks = [{ type: 'paragraph', content: [tag('Ops/oncall'), text(' and '), tag('zzz')] }];
  const problems = lint(blocks, String, { tags: ['ops', 'billing'] });
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['tag-unknown', '/blocks/0'], ['tag-unknown', '/blocks/0']]);
  assert.match(problems[0].message, /closest allowed tag is ops\/oncall:/);
  assert.deepEqual(closestTag('Ops/oncall', ['ops', 'billing']), { from: 'Ops', into: 'ops', to: 'ops/oncall', clear: true });
  assert.equal(closestTag('zzz', ['ops', 'billing']).clear, false);
  // Two allowed tags as near: named, never guessed.
  assert.equal(closestTag('opz', ['ops', 'opt']).clear, false);
  const fixing = { blocks };
  assert.deepEqual(fixTags(fixing, ['ops', 'billing']), [{ rule: 'tag-unknown', path: '/blocks/0/content/0', message: '#Ops/oncall -> #ops/oncall' }]);
  assert.deepEqual(blocks[0].content.map((n) => n.name ?? n.value), ['ops/oncall', ' and ', 'zzz']);
  assert.deepEqual(fixTags(fixing, ['ops'], new Set(['tag-unknown'])), []);
});
