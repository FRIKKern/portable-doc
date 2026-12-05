// SPDX-License-Identifier: Apache-2.0
// lint's equation-description: a display equation with no alt, no caption and no sentence next to it saying what
// it is, off until lint.equationDescription, not fixed by lint --fix, lint.severity applying, and the same rows from MCP lint.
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
const MESSAGE = 'the display equation has no sentence next to it saying what it is, and no alt or caption, so text, email and screen-reader readers get its symbols and not its meaning; write a sentence before it, such as "The energy is given by:", or after it, such as "where m is the mass"';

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
  assert.deepEqual(on([para('The load sits on the beam.'), eq(), para('Check it before each lift.')]), [{ rule: 'equation-description', path: '/blocks/1', message: MESSAGE }]);
  assert.equal(on([eq()]).length, 1, 'a doc of one equation');
  assert.equal(on([para('Here it is: the beam. It holds.'), eq()]).length, 1, 'a colon away from the sentence touching it');
  assert.equal(on([{ type: 'callout', tone: 'note', slots: { body: [para('Mind the load.'), eq()] } }]).length, 1, 'nested too');
});

test('a sentence before it ending in a colon, or next to it naming the equation, formula or where, explains it', () => {
  assert.deepEqual(on([para('The energy is given by:'), eq(), para('Check it before each lift.')]), []);
  assert.deepEqual(on([para('The load sits on the beam. Its energy follows the formula below.'), eq()]), []);
  assert.deepEqual(on([para('The load sits on the beam.'), eq(), para('In this equation, m is the mass.')]), []);
  assert.deepEqual(on([para('The load sits on the beam.'), eq(), para('Where m is the mass and c the speed of light.')]), []);
  assert.equal(on([{ type: 'heading', level: 2, content: [text('Energy:')] }, eq()]).length, 1, 'a heading is no sentence');
});

test('alt or a caption, its own or its figure\'s, describes it; inline maths is left alone', () => {
  assert.deepEqual(on([para('The load sits on the beam.'), eq({ caption: 'Energy of the load' })]), []);
  assert.deepEqual(on([para('The load sits on the beam.'), eq({ alt: 'E equals m c squared' })]), []);
  assert.deepEqual(on([para('The load sits on the beam.'), { type: 'figure', caption: 'Energy of the load', child: eq() }]), []);
  assert.deepEqual(on([para('The load sits on the beam.'), eq({ display: false }), eq({ display: undefined })]), []);
  assert.deepEqual(on([{ type: 'paragraph', content: [text('The load holds '), { type: 'math', value: 'E = mc^2' }, text('.')] }]), []);
});

test('off until lint.equationDescription; lint --fix leaves it; lint.severity applies; MCP lint gives the same rows', async () => {
  const doc = { blocks: [para('The load sits on the beam.'), eq(), para('Check it before each lift.')] };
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
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), doc, 'lint --fix writes no sentence');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaConfig = (await callTool({}, 'lint', { doc, config: { lint: { equationDescription: true } } })).structuredContent.problems;
  assert.deepEqual(viaConfig.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});
