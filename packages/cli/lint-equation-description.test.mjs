// SPDX-License-Identifier: Apache-2.0
// lint's equation-description: a display equation with no alt, caption or paragraph beside it saying what it is,
// off until lint.equationDescription, not fixed by lint --fix, lint.severity applying, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-equation-description-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const on = (blocks) => lint(blocks, String, { equationDescription: true }).filter((p) => p.rule === 'equation-description');
const text = (value) => ({ type: 'text', value });
const para = (words) => ({ type: 'paragraph', content: [text(words)] });
const eq = (fields) => ({ type: 'equation', tex: 'E = mc^2', display: true, ...fields });
const MESSAGE = 'the display equation has no words around it saying what it is, so text, email and screen-reader readers get symbols with no meaning; introduce it in the paragraph before ("The energy is given by:"), explain its terms in a paragraph after ("where m is the mass"), or give it a caption';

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

test('a display equation between two unrelated paragraphs gives equation-description', () => {
  assert.deepEqual(on([para('Mass and energy are linked.'), eq(), para('Nuclear plants rely on it.')]), [{ rule: 'equation-description', path: '/blocks/1', message: MESSAGE }]);
  assert.deepEqual(on([eq()]), [{ rule: 'equation-description', path: '/blocks/0', message: MESSAGE }], 'alone in the doc');
});

test('a lead-in ending in a colon, or a sentence touching it saying equation, formula or where, describes it', () => {
  assert.deepEqual(on([para('The energy is given by:'), eq(), para('Nuclear plants rely on it.')]), []);
  assert.deepEqual(on([para('Mass is energy. This equation says how much.'), eq()]), [], 'the last sentence before it');
  assert.deepEqual(on([eq(), para('Here m is the mass and c the speed of light, where c is constant.')]), [], 'the first sentence after it');
  assert.deepEqual(on([eq(), para('The formula is old. It still holds.')]), []);
  assert.equal(on([para('The formula is old. Mass and energy are linked.'), eq()]).length, 1, 'only the sentence touching it counts');
  assert.equal(on([eq(), para('Mass and energy are linked. The formula is old.')]).length, 1);
  assert.equal(on([{ type: 'heading', level: 2, content: [text('The equation')] }, eq()]).length, 1, 'a heading is no paragraph');
});

test('a caption, an alt or a captioned figure describes it; a run of equations shares its lead-in; inline maths is left alone', () => {
  assert.deepEqual(on([eq({ caption: 'Mass-energy equivalence' })]), []);
  assert.deepEqual(on([eq({ alt: 'E equals m c squared' })]), []);
  assert.deepEqual(on([{ type: 'figure', caption: 'Mass-energy equivalence', child: eq() }]), []);
  assert.deepEqual(on([para('The two laws are:'), eq(), eq({ tex: 'F = ma' }), para('Both hold at low speed.')]), []);
  assert.deepEqual(on([para('Mass and energy are linked.'), eq({ display: false }), eq({ display: undefined })]), [], 'inline equation blocks');
  assert.deepEqual(on([para('Mass and energy are linked.'), { type: 'paragraph', content: [text('So '), { type: 'inlineMath', value: 'E = mc^2' }, text(' holds.')] }]), []);
});

test('off until lint.equationDescription; lint --fix leaves it; lint.severity applies; MCP lint gives the same rows', async () => {
  const doc = { blocks: [para('Mass and energy are linked.'), eq(), para('Nuclear plants rely on it.')] };
  assert.deepEqual(lint(structuredClone(doc.blocks), String).filter((p) => p.rule === 'equation-description'), []);
  assert.equal(LINT_FIXABLE.has('equation-description'), false);
  const dir = path.join(tmp, 'doc');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { equationDescription: true } }));
  const set = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(set.status, 1, set.stderr);
  const rows = JSON.parse(set.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['equation-description', '/blocks/1']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { equationDescription: true, severity: { 'equation-description': 'error' } } }));
  assert.equal(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)[0].severity, 'error', 'lint.severity applies');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { equationDescription: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.equationDescription" must be true or false/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { equationDescription: true } }));
  assert.equal((await call(['lint', '--fix', 'doc.json'], dir)).status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), doc, 'lint --fix writes no words');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaConfig = (await callTool({}, 'lint', { doc, config: { lint: { equationDescription: true } } })).structuredContent.problems;
  assert.deepEqual(viaConfig.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});
