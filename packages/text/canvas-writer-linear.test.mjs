// render --format canvas gives each card an id from its section's anchor, -2, -3 … on a repeat. Before,
// each repeat looked for its free number from -2 up, so n headings of one title took n * n steps:
// 10,000 of them took seconds. Now each title's search starts where its last one ended. The ids, and
// every other byte of the board, are the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { writer } from './writers/canvas.js';

const t = (value) => ({ type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (words) => ({ type: 'paragraph', content: [t(words)] });
const write = (doc) => writer.format.write(doc, {});

test('canvas: a repeated heading takes the next free number, past one a heading of its own already took', () => {
  const board = write({ title: 'Plan', blocks: [p('Intro.'), h(2, 'Step'), h(2, 'Step-2'), h(2, 'Step'), h(2, 'Step'), p('Then.')] });
  assert.deepEqual(board.nodes.map((n) => n.id), ['start', 'step', 'step-2', 'step-3', 'step-4']);
  assert.deepEqual(board.edges.map((e) => [e.id, e.fromNode, e.toNode]), [
    ['next-start', 'start', 'step'],
    ['next-step', 'step', 'step-2'],
    ['next-step-2', 'step-2', 'step-3'],
    ['next-step-3', 'step-3', 'step-4'],
  ]);
  assert.equal(board.nodes[4].text, '## Step\n\nThen.');
});

test('canvas: 10,000 headings of one title are numbered in linear time', () => {
  const N = 10_000;
  const blocks = [];
  for (let i = 0; i < N; i++) blocks.push(h(2, 'Step'), p('Go.'));
  const board = underBudget(250, () => write({ title: 'Plan', blocks }));
  const ids = ['step'];
  for (let n = 2; n <= N; n++) ids.push(`step-${n}`);
  assert.deepEqual(board.nodes.map((n) => n.id), ids);
  assert.deepEqual(board.edges.map((e) => e.id), ids.slice(0, -1).map((id) => `next-${id}`));
  assert.deepEqual(board.nodes.at(-1), { id: `step-${N}`, type: 'text', text: '## Step\n\nGo.', x: ((N - 1) % 3) * 460, y: Math.floor((N - 1) / 3) * 420, width: 400, height: 200 });
});
