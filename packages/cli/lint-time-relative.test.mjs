// SPDX-License-Identifier: Apache-2.0
// lint's time-relative: words that go stale (currently, new, next month) named in prose, a sentence holding an
// ISO date or a version left alone, code, quotes, link words and headings skipped, lint.timeRelativeAdd and
// lint.timeRelativeRemove changing the list (the add list only in a non-English doc), off until lint.timeRelative,
// not fixable, and the same rows from MCP lint and the playground.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { lintOf } from '../../scripts/playground/lint.js';
import { lintOptionsOf, readSettings } from '../../scripts/playground/settings.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-time-relative-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const hits = (blocks, options = {}, meta) => lint(blocks, String, { timeRelative: true, meta, ...options }).filter((p) => p.rule === 'time-relative');
const words = (blocks, options, meta) => hits(blocks, options, meta).map((p) => /^"([^"]+)"/.exec(p.message)[1]);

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

test('"This is currently in beta" is named; the same sentence with an ISO date or a version is not', () => {
  assert.deepEqual(hits([para('This is currently in beta.')]), [
    { rule: 'time-relative', path: '/blocks/0', message: '"currently" goes stale as time passes; say the date or version it holds for, such as "as of 2026-12-04" or "since version 2.4"' },
  ]);
  assert.deepEqual(hits([para('As of 2026-12-04, this is currently in beta.')]), []);
  assert.deepEqual(hits([para('Version 2.4 is out today.')]), []);
  assert.deepEqual(words([para('Version 2.4 is out. It is new.')]), ['new'], 'only the sentence with no anchor');
  assert.deepEqual(words([para('Out next  month, ', text('at the', ['strong']), ' moment.')]), ['next  month', 'at the moment'], 'phrases, across marks');
  assert.deepEqual(words([para('The renewal is newsworthy.')]), [], 'whole words only');
});

test('"the new API" is named and lint.timeRelativeRemove ["new"] silences it; lint.timeRelativeAdd names more', () => {
  assert.deepEqual(words([para('Try the new API.')]), ['new']);
  assert.deepEqual(words([para('Try the new API.')], { timeRelativeRemove: ['New'] }), []);
  assert.deepEqual(words([para('It ships right now.')], { timeRelativeAdd: ['right now'] }), ['right now']);
});

test('code, quotes, link words and headings are skipped', () => {
  assert.deepEqual(hits([para('Run ', { type: 'code', value: 'currently' }, ' or ', text('soon', ['code']), '.')]), []);
  assert.deepEqual(hits([{ type: 'code', lang: 'sh', value: 'echo currently' }]), []);
  assert.deepEqual(hits([{ type: 'blockquote', content: [para('It is coming soon.')] }]), []);
  assert.deepEqual(hits([para('She said "we ship soon" and left.')]), []);
  assert.deepEqual(hits([para('Read ', { type: 'link', href: 'https://example.com/news', children: [text('the latest news')] }, '.')]), []);
  assert.deepEqual(hits([{ type: 'heading', level: 2, content: [text('New in this release')] }]), []);
});

test('a doc whose meta.lang is not English uses only the add list', () => {
  assert.deepEqual(words([para('Det er nytt i dag, currently.')], {}, { lang: 'nb' }), []);
  assert.deepEqual(words([para('Det er nytt i dag.')], { timeRelativeAdd: ['i dag'] }, { lang: 'nb' }), ['i dag']);
  assert.deepEqual(words([para('It is currently open.')], {}, { lang: 'en-GB' }), ['currently']);
});

test('off until lint.timeRelative; lint.severity applies; not fixable; MCP lint and the playground give the same rows', async () => {
  const doc = { blocks: [para('The harbour office is currently closed on Sundays.'), para('As of 2026-12-04, the new ferry runs hourly.')] };
  assert.deepEqual(lint(doc.blocks, String).filter((p) => p.rule === 'time-relative'), []);
  assert.equal(LINT_FIXABLE.has('time-relative'), false);
  const dir = path.join(tmp, 'on');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  assert.deepEqual(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout), []);
  const config = { lint: { timeRelative: true, timeRelativeAdd: ['hourly'], severity: { 'time-relative': 'error' } } };
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const on = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(on.status, 1, on.stderr);
  const rows = JSON.parse(on.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path, p.severity]), [['time-relative', '/blocks/0', 'error']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { timeRelative: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.timeRelative" must be true or false/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { timeRelative: true, timeRelativeRemove: 'new' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.timeRelativeRemove" must be a list of words or phrases/);

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message, severity: p.severity });
  const mcp = (await callTool({}, 'lint', { doc, config })).structuredContent.problems;
  assert.deepEqual(mcp.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
  const playground = lintOf(doc, 1000, lintOptionsOf(readSettings(JSON.stringify(config)).config)).list;
  assert.deepEqual(playground.map(strip), rows.map(strip));
});
