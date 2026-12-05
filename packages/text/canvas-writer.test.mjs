// toCanvas writes a doc as an Obsidian JSON Canvas board: cards on a 3-column grid, a group per h1, edges in
// reading order and for #links, file nodes, callout colours, stable ids and a cut with a notice. Doc text
// stays text, and the canvas reader reads the board back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCanvas } from './canvas-import.js';
import { toMarkdown } from './index.js';
import { toCanvas, writer } from './writers/canvas.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });

const PLAN = {
  title: 'Plan',
  blocks: [
    h(1, 'Plan'), h(2, 'Goals'), p(t('Ship it. See '), { type: 'link', href: '#risks', children: [t('the risks')] }, t('.')),
    h(2, 'Scope'), p(t('Two parts.')), h(2, 'People'), { type: 'image', src: 'img/team.png', alt: 'The team' },
    h(1, 'Review'), h(2, 'Risks'), { type: 'callout', tone: 'warning', content: [t('Late data')] },
    h(2, 'Costs'), p(t('Low.')), h(2, 'Next'), p(t('Meet.')),
  ],
};

// Each node as [type, x, y, its label, file or first line, its colour].
const shape = (n) => [n.type, n.x, n.y, n.label ?? n.file ?? n.text.split('\n')[0], n.color ?? null];

test('two parts of three sections write two groups, six cards on a 3-column grid, a file node, reading-order edges and one "links to" edge', () => {
  const out = toCanvas(PLAN);
  const board = JSON.parse(out);
  assert.deepEqual(board.nodes.map(shape), [
    ['group', -40, -60, 'Plan', null], ['group', -40, 900, 'Review', null],
    ['text', 0, 0, '## Goals', null], ['text', 460, 0, '## Scope', null], ['text', 920, 0, '## People', null],
    ['file', 0, 420, 'img/team.png', null],
    ['text', 0, 960, '## Risks', '2'], ['text', 460, 960, '## Costs', null], ['text', 920, 960, '## Next', null],
  ]);
  assert.ok(board.nodes.filter((n) => n.type !== 'group').every((n) => n.width === 400 && n.height >= 200 && n.height <= 600));
  // Each group holds its own part's nodes, and no other part's.
  const [plan, review] = board.nodes;
  const within = (n, g) => n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height;
  assert.deepEqual(board.nodes.slice(2).map((n) => [within(n, plan), within(n, review)]), [[true, false], [true, false], [true, false], [true, false], [false, true], [false, true], [false, true]]);
  const name = new Map(board.nodes.map((n) => [n.id, shape(n)[3]]));
  assert.deepEqual(board.edges.map((e) => [name.get(e.fromNode), e.fromSide ?? null, name.get(e.toNode), e.toSide ?? null, e.label ?? null]), [
    ['## Goals', 'right', '## Scope', 'left', null],
    ['## Goals', null, '## Risks', null, 'links to'],
    ['## Scope', 'right', '## People', 'left', null],
    ['## People', 'bottom', '## Risks', 'top', null],
    ['## Risks', 'right', '## Costs', 'left', null],
    ['## Costs', 'right', '## Next', 'left', null],
  ]);
  // Ids are digits from the anchors, each once, the same bytes run after run.
  const ids = [...board.nodes, ...board.edges].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => /^\d{10}$/.test(id)));
  assert.equal(toCanvas(structuredClone(PLAN)), out);
  assert.equal(writer.format.write(PLAN), out);
  // The canvas reader reads it back: each group a heading, each card's heading under it, the edges a last list.
  const { doc } = fromCanvas(out);
  const headings = doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.content.map((n) => n.value).join('')]);
  assert.deepEqual(headings, [[1, 'Plan'], [2, 'Goals'], [2, 'Scope'], [2, 'People'], [1, 'Review'], [2, 'Risks'], [2, 'Costs'], [2, 'Next'], [1, 'Connections']]);
  assert.ok(doc.blocks.some((b) => b.type === 'image' && b.src === 'img/team.png'));
});

test('a section past 1,500 characters is cut with … and a notice; the registry writes it whole', () => {
  const long = [h(2, 'Long'), p(t('word '.repeat(400).trim()))];
  const [card] = JSON.parse(toCanvas(long)).nodes;
  assert.ok(card.text.length < 1700, `${card.text.length}`);
  assert.match(card.text, /word…\n\n\*Cut: this section runs to 2,008 characters; render it as Markdown for all of it\.\*$/);
  assert.equal(card.height, 600);
  const [whole] = JSON.parse(writer.registry[0].write(long).output).nodes;
  assert.equal(whole.text, `## Long\n\n${'word '.repeat(400).trim()}`);
  // No headings: one card; nothing to say: no card at all.
  assert.deepEqual(JSON.parse(toCanvas([p(t('Only words.'))])).nodes.map(shape), [['text', 0, 0, 'Only words.', null]]);
  assert.equal(toCanvas({ blocks: [] }), '{\n\t"nodes": [],\n\t"edges": []\n}\n');
  assert.equal(toCanvas([{ type: 'heading', level: 2, content: [] }, { type: 'code', lang: '', value: '' }]), toCanvas([]));
});

test('text holding { } < > " and a JSON-like run stays text in the JSON and reads back as written', () => {
  const words = 'Keep {x} <b>bold</b> "q" and {"nodes":[]} as written';
  const blocks = [h(1, 'A {b} <c> "d"'), p(t(words))];
  const out = toCanvas(blocks);
  const board = JSON.parse(out);
  assert.deepEqual(Object.keys(board), ['nodes', 'edges']);
  assert.deepEqual(board.nodes.map((n) => n.type), ['text']);
  // The card is the Markdown writer's text as written, and the JSON quotes it: no brace or quote of the doc opens or ends a field.
  assert.equal(board.nodes[0].text, toMarkdown(blocks).trimEnd());
  assert.ok(out.includes('and {\\"nodes\\":'), out);
  const { doc } = fromCanvas(out);
  const text = (b) => b.content.map((n) => n.value ?? '').join('');
  assert.deepEqual(doc.blocks.map((b) => [b.type, text(b)]), [['heading', 'A {b} <c> "d"'], ['paragraph', words]]);
});
