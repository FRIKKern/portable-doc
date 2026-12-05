// SPDX-License-Identifier: Apache-2.0
// lint's section-empty: a heading with nothing under it before the next heading of its level or higher, named
// once at the topmost of a run of empty sections, off until lint.sectionEmpty, on under the strict profile,
// a meta.kind index doc left alone, not fixed by lint --fix, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-section-empty-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [text(words)] });
const para = (words) => ({ type: 'paragraph', content: words === '' ? [] : [text(words)] });
const said = 'The tide tables list high and low water for each day.';
const on = (blocks, meta) => lint(blocks, String, { sectionEmpty: true, meta }).filter((p) => p.rule === 'section-empty');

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

test('"## A" then "## B" names A; "## A" with only an empty paragraph names A; the last heading with nothing after it is named too', () => {
  const next = on([h(2, 'Troubleshooting'), h(2, 'FAQ'), para(said)]);
  assert.deepEqual(next, [{ rule: 'section-empty', path: '/blocks/0', message: 'the h2 heading "Troubleshooting" has nothing under it before the next heading; write the section or remove the heading' }]);
  assert.deepEqual(on([h(2, 'A'), para(''), h(2, 'B'), para(said)]).map((p) => p.path), ['/blocks/0']);
  assert.deepEqual(on([h(2, 'A'), para(said), h(2, 'B')]).map((p) => p.path), ['/blocks/2']);
  assert.deepEqual(on([h(2, 'A'), h(1, 'B'), para(said)]).map((p) => p.path), ['/blocks/0'], 'a higher level ends it too');
});

test('"## A" then "### A1" with words is fine; A whose subsections are all empty is named once, at A', () => {
  assert.deepEqual(on([h(2, 'A'), h(3, 'A1'), para(said), h(2, 'B'), para(said)]), []);
  const empty = on([h(2, 'A'), h(3, 'A1'), h(3, 'A2'), para(''), h(4, 'A2a'), h(2, 'B'), para(said)]);
  assert.deepEqual(empty, [{ rule: 'section-empty', path: '/blocks/0', message: 'the h2 heading "A" has nothing under it before the next heading, nor do the 3 subheadings under it; write the section or remove the heading' }]);
  // One empty subsection beside one with words: only the empty one.
  assert.deepEqual(on([h(2, 'A'), h(3, 'A1'), h(3, 'A2'), para(said)]).map((p) => p.path), ['/blocks/1']);
});

test('a section stays in its own list, and a meta.kind index doc is left alone', () => {
  const callout = (...body) => ({ type: 'callout', tone: 'note', slots: { body } });
  assert.deepEqual(on([h(2, 'A'), callout(h(3, 'Inside'), para(said))]), [], 'a callout is content');
  assert.deepEqual(on([h(2, 'A'), callout(h(3, 'Inside')), para(said)]).map((p) => p.path), ['/blocks/1/slots/body/0']);
  assert.deepEqual(on([h(2, 'Guides'), h(2, 'Reference')], { kind: 'index' }), []);
  assert.deepEqual(on([h(2, 'Guides'), h(2, 'Reference')], { kind: 'guide' }).length, 2);
});

test('off until lint.sectionEmpty; the strict profile turns it on; lint --fix leaves it; MCP lint gives the same rows', async () => {
  const doc = { blocks: [h(1, 'Harbour guide'), para(said), h(2, 'Troubleshooting'), h(2, 'Questions'), para(said)] };
  assert.deepEqual(lint(doc.blocks, String).filter((p) => p.rule === 'section-empty'), []);
  assert.equal(LINT_FIXABLE.has('section-empty'), false);
  const dir = path.join(tmp, 'strict');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict' }));
  const strict = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(strict.status, 1, strict.stderr);
  const rows = JSON.parse(strict.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['section-empty', '/blocks/2']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict', lint: { severity: { 'section-empty': 'error' } } }));
  assert.equal(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)[0].severity, 'error', 'lint.severity applies');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { sectionEmpty: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.sectionEmpty" must be true or false/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict' }));
  assert.equal((await call(['lint', '--fix', 'doc.json'], dir)).status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), doc, 'lint --fix removes no section');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaProfile = (await callTool({}, 'lint', { doc, profile: 'strict' })).structuredContent.problems;
  assert.deepEqual(viaProfile.map(strip), rows.map(strip));
  const viaConfig = (await callTool({}, 'lint', { doc, config: { lint: { sectionEmpty: true } } })).structuredContent.problems;
  assert.deepEqual(viaConfig.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});
