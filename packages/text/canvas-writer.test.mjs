// render --format canvas lays a doc out as an Obsidian JSON Canvas board: a text card per section on
// a 3-column grid, a group per level-one part when there are two or more, edges in reading order and
// a "links to" edge for each link to another section, a file node for each image, ids from the
// section anchors, long sections cut with a notice, and { } < > " in doc text kept as text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCanvas } from './canvas-import.js';
import { toPlainText } from './index.js';
import { writer } from './writers/canvas.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? t(c) : c)) });
const write = (doc) => writer.format.print(writer.format.write(doc, {}));
const board = (doc) => JSON.parse(write(doc));

const PLAN = {
  title: 'Plan',
  blocks: [
    h(1, 'Part A'),
    h(2, 'A one'),
    p('First.'),
    h(2, 'A two'),
    p('See ', t('the last one', [{ type: 'link', attrs: { href: '#b-three' } }]), '.'),
    h(2, 'A three'),
    p('Third.'),
    h(1, 'Part B'),
    h(2, 'B one'),
    { type: 'image', src: 'images/plan.png', alt: 'Plan' },
    h(2, 'B two'),
    p('Fifth.'),
    h(2, 'B three'),
    p('Last.'),
  ],
};

test('two parts of three sections: cards on a 3-column grid, two groups, reading-order edges, a links-to edge and a file node', () => {
  const { nodes, edges } = board(PLAN);
  const at = (id) => nodes.find((n) => n.id === id);
  assert.deepEqual(nodes.map((n) => `${n.type} ${n.id} ${n.x},${n.y}`), [
    'group part-a-part -20,-20',
    'group part-b-part -20,460',
    'text a-one 0,0',
    'text a-two 460,0',
    'text a-three 920,0',
    'text b-one 0,480',
    'file b-one-image 460,480',
    'text b-two 920,480',
    'text b-three 0,900',
  ]);
  assert.deepEqual([at('part-a-part').label, at('part-b-part').label], ['Part A', 'Part B']);
  assert.equal(at('a-one').text, '## A one\n\nFirst.');
  assert.equal(at('b-one-image').file, 'images/plan.png');
  assert.ok(!at('b-one').text.includes('plan.png'), 'the image is its own node, not in the card');
  for (const n of nodes.filter((x) => x.type !== 'group')) {
    assert.equal(n.width, 400);
    assert.ok(n.height >= 200 && n.height <= 600, n.id);
  }
  assert.deepEqual(edges.map((e) => `${e.fromNode} ${e.fromSide} → ${e.toNode} ${e.toSide}${e.label ? `: ${e.label}` : ''}`), [
    'a-one right → a-two left',
    'a-two right → a-three left',
    'a-three bottom → b-one top',
    'b-one right → b-two left',
    'b-two bottom → b-three top',
    'a-two right → b-three left: links to',
  ]);
  assert.equal(new Set([...nodes, ...edges].map((x) => x.id)).size, nodes.length + edges.length, 'ids are unique');
});

test('the same doc writes the same board twice', () => {
  assert.equal(write(PLAN), write(structuredClone(PLAN)));
});

test('the canvas reader reads the board back with the same headings', () => {
  const { doc } = fromCanvas(write(PLAN), undefined, { title: 'Plan' });
  const headings = doc.blocks.filter((b) => b.type === 'heading').map((b) => `${b.level} ${toPlainText([b]).trim()}`);
  assert.deepEqual(headings.slice(0, -1), ['1 Part A', '2 A one', '2 A two', '2 A three', '1 Part B', '2 B one', '2 B two', '2 B three']);
  assert.equal(headings.at(-1), '1 Connections');
  assert.ok(doc.blocks.some((b) => b.type === 'image' && b.src === 'images/plan.png'));
});

test('a long section is cut past 1,500 characters with … and a notice, and its card is at most 600 high', () => {
  const { nodes } = board({ blocks: [h(2, 'Long'), p('word '.repeat(600).trim()), h(2, 'Short'), p('Brief.')] });
  const [long, short] = nodes;
  assert.match(long.text, /…\n\n\*Cut: this section is longer than a card shows; the doc holds all of it\.\*$/);
  assert.ok(Array.from(long.text.split('…')[0]).length <= 1500);
  assert.equal(long.height, 600);
  assert.equal(short.text, '## Short\n\nBrief.');
  assert.ok(!short.text.includes('Cut:'));
});

test('a callout keeps its tone as the card colour, and a doc of one level-one heading has no group', () => {
  const callout = (tone) => ({ type: 'callout', tone, content: [p(`A ${tone}.`)] });
  const { nodes } = board({ blocks: [h(1, 'Title'), p('Intro.'), h(2, 'W'), callout('warning'), h(2, 'T'), callout('tip'), h(2, 'N'), callout('note'), h(2, 'Plain'), p('No tone.')] });
  assert.deepEqual(nodes.map((n) => [n.id, n.type, n.color]), [
    ['title', 'text', undefined],
    ['w', 'text', '2'],
    ['t', 'text', '4'],
    ['n', 'text', '5'],
    ['plain', 'text', undefined],
  ]);
});

test('{ } < > and " in doc text stay text in the JSON and in the cards', () => {
  const words = 'Use {"a": 1} and <b>bold</b> when x > y, "quoted" }{';
  const out = write({ blocks: [h(1, 'One <i>x</i> {y}'), p('Intro.'), h(1, 'Two'), h(2, 'Curly {x} <script>'), p(words)] });
  const { nodes } = JSON.parse(out);
  assert.equal(nodes.find((n) => n.type === 'group').label, 'One <i>x</i> {y}', 'a label is plain text, as JSON Canvas shows it');
  const card = nodes.find((n) => n.id === 'curly-x-script');
  assert.ok(!/(?<!\\)<(?:b|script)>/.test(card.text), card.text);
  assert.ok(card.text.includes('{"a": 1}'));
  const { doc } = fromCanvas(out, undefined, {});
  const text = toPlainText(doc.blocks);
  assert.ok(text.includes(words), text);
  assert.ok(text.includes('Curly {x} <script>'), text);
});

test('an empty doc writes an empty board', () => {
  assert.equal(write({ blocks: [] }), '{\n  "nodes": [],\n  "edges": []\n}\n');
  assert.equal(write({ blocks: [p()] }), write({ blocks: [] }));
});
