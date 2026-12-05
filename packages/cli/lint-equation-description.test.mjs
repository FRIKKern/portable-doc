// SPDX-License-Identifier: Apache-2.0
// lint's equation-description: with portable-doc.json lint.equationDescription true, a display equation with no alt,
// no caption (its own or its figure's) and no paragraph beside it saying what it is, is named; inline math is left
// alone; off by default; portable-doc.json severities apply; MCP lint agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { equationDescriptionProblems } from './lint-equation-description.js';

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const eq = (tex, more = {}) => ({ type: 'equation', tex, display: true, ...more });
const doc = () => ({
  blocks: [
    para('The harbour opened in 1902.'),
    eq('E = m c^2'),
    para('Boats moor at the east quay.'),
    para('The energy is given by:'),
    eq('E = h \\nu'),
    para('Ferries leave on the hour.'),
    { type: 'figure', caption: 'The tidal range at the quay', child: eq('R = H - L') },
    para('Fishing boats land at dawn.'),
    eq('a^2 + b^2 = c^2'),
    para('where c is the long side.'),
    { type: 'paragraph', content: [text('The ratio '), { type: 'equation', tex: 'x / y' }, text(' stays small.')] },
    { type: 'equation', tex: 'x = 1' },
  ],
});
const on = { lint: { equationDescription: true } };
const only = ['--only', 'equation-description'];
const MESSAGE = 'the display equation has no alt or caption and no paragraph beside it says what it is, so text and screen-reader readers get symbols with no meaning; introduce it ("The energy is given by:"), explain it after ("where E is the energy"), or give it alt';

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'equation-description-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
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

/** The paths equation-description names in `blocks`, the rule on. */
const named = (blocks) => lint(blocks, String, { equationDescription: true }).filter((p) => p.rule === 'equation-description').map((p) => p.path);

test('with lint.equationDescription, an equation between two unrelated paragraphs is named; an introduced, captioned or explained one is not', async () => {
  const r = await cli(on, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ rule: 'equation-description', path: '/blocks/1', message: MESSAGE }]);
});

test('a colon, or equation, formula or where in the sentence touching it, describes it; elsewhere in the paragraph does not', () => {
  const between = (before, after) => named([para(before), eq('x = 1'), para(after)]);
  assert.deepEqual(between('The tide rises.', 'Boats wait.'), ['/blocks/1']);
  assert.deepEqual(between('The volume is:', 'Boats wait.'), []);
  assert.deepEqual(between('We use this formula for the volume.', 'Boats wait.'), []);
  assert.deepEqual(between('The next equation is old. The tide rises.', 'Boats wait.'), ['/blocks/1'], 'only the last sentence before it');
  assert.deepEqual(between('The tide rises.', 'Here x is the depth. This equation is old.'), ['/blocks/1'], 'only the first sentence after it');
  assert.deepEqual(between('The tide rises.', 'Equations like this one hold at sea level.'), []);
  assert.deepEqual(named([eq('x = 1')]), ['/blocks/0'], 'nothing beside it');
  assert.deepEqual(named([{ type: 'heading', level: 2, content: [text('The formula')] }, eq('x = 1')]), ['/blocks/1'], 'a heading is not a paragraph');
});

test('its own alt or caption, or a figure caption, describes it; a figure without one is read by its neighbours', () => {
  assert.deepEqual(named([eq('x = 1', { alt: 'x equals one' })]), []);
  assert.deepEqual(named([eq('x = 1', { caption: 'The depth' })]), []);
  assert.deepEqual(named([{ type: 'figure', caption: 'The depth', child: eq('x = 1') }]), []);
  assert.deepEqual(named([{ type: 'figure', child: eq('x = 1') }]), ['/blocks/0/child']);
  assert.deepEqual(named([para('The depth is:'), { type: 'figure', child: eq('x = 1') }]), []);
});

test('inline math is exempt: an equation that is not display true, in a paragraph or on its own', () => {
  assert.deepEqual(named([para('The tide rises.'), { type: 'equation', tex: 'x = 1' }, para('Boats wait.')]), []);
  assert.deepEqual(named([{ type: 'paragraph', content: [text('The ratio '), { type: 'equation', tex: 'x / y' }, text(' stays small.')] }]), []);
});

test('off by default, and a value that is not true or false is a usage error; lint.severity applies', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(doc().blocks).filter((p) => p.rule === 'equation-description'), []);
  assert.deepEqual(equationDescriptionProblems(new Map([['/blocks/0', eq('x = 1')]]), undefined), []);
  const bad = await cli({ lint: { equationDescription: 'yes' } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.equationDescription" must be true or false/);
  const severity = await cli({ lint: { equationDescription: true, severity: { 'equation-description': 'error' } } }, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(JSON.parse(severity.stdout)[0].severity, 'error');
});

test('MCP lint with lint.equationDescription in its config gives what the CLI gives, and nothing without it', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: on, only: ['equation-description'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(on, ['lint', 'doc.json', '--json', ...only])).stdout));
  assert.deepEqual((await callTool({}, 'lint', { doc: doc(), only: ['equation-description'] })).structuredContent.problems, []);
});
