// render --format canvas writes a doc as an Obsidian JSON Canvas board: a text node for each section
// on a 3-column grid, a group for each part when the doc has more than one level-one heading, edges in
// reading order and "links to" edges for #links between sections, a file node for each image, ids from
// the sections' anchors. A long section is cut with a note, and { } < > " in doc text stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCanvas } from './canvas-import.js';
import { writer } from './writers/canvas.js';

const t = (value) => ({ type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (...content) => ({ type: 'paragraph', content });
const write = (doc) => writer.format.write(doc, {});
const print = (doc) => writer.format.print(write(doc));

const PLAN = {
  title: 'House',
  blocks: [
    h(1, 'Build'),
    h(2, 'Frame'),
    p(t('Walls first, then '), { type: 'link', href: '#paint', children: [t('the paint')] }, t('.')),
    h(2, 'Roof'),
    { type: 'image', src: 'roof.png', alt: 'The roof' },
    h(2, 'Doors'),
    { type: 'callout', tone: 'warning', content: [t('Mind the step.')] },
    h(1, 'Finish'),
    h(2, 'Paint'),
    p(t('Two coats.')),
    h(2, 'Floor'),
    { type: 'callout', tone: 'tip', content: [t('Oak lasts.')] },
    h(2, 'Clean'),
    p(t('Sweep.')),
  ],
};

test('a doc in two parts of three sections is a board of six cards in a 3-column grid with two groups', () => {
  const { nodes, edges } = write(PLAN);
  const cards = nodes.filter((n) => n.type === 'text');
  assert.deepEqual(cards.map((c) => c.id), ['frame', 'roof', 'doors', 'paint', 'floor', 'clean']);
  assert.deepEqual(cards.map((c) => c.x), [0, 460, 920, 0, 460, 920]);
  assert.deepEqual(cards.slice(0, 3).map((c) => c.y), [0, 0, 0]);
  assert.ok(cards[3].y >= 420 && cards.slice(3).every((c) => c.y === cards[3].y));
  for (const c of cards) assert.ok(c.width === 400 && c.height >= 200 && c.height <= 600, c.id);
  assert.equal(cards[0].text, '## Frame\n\nWalls first, then [the paint](#paint).');
  assert.deepEqual(cards.map((c) => c.color), [undefined, undefined, '2', undefined, '4', undefined]);

  const groups = nodes.filter((n) => n.type === 'group');
  assert.deepEqual(groups.map((g) => [g.id, g.label]), [['part-build', 'Build'], ['part-finish', 'Finish']]);
  const within = (n, g) => n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height;
  for (const c of cards) assert.equal(within(c, groups[0]), c.y === 0, c.id);
  assert.ok(groups[0].y + groups[0].height < groups[1].y, 'the groups do not overlap');

  const [file] = nodes.filter((n) => n.type === 'file');
  assert.deepEqual(file, { id: 'roof-image-1', type: 'file', file: 'roof.png', x: 460, y: 220, width: 400, height: 200 });
  assert.ok(within(file, groups[0]));

  const next = edges.filter((e) => !e.label);
  assert.deepEqual(next.map((e) => [e.fromNode, e.fromSide, e.toNode, e.toSide]), [
    ['frame', 'right', 'roof', 'left'],
    ['roof', 'right', 'doors', 'left'],
    ['doors', 'bottom', 'paint', 'top'],
    ['paint', 'right', 'floor', 'left'],
    ['floor', 'right', 'clean', 'left'],
  ]);
  assert.deepEqual(edges.filter((e) => e.label).map((e) => [e.fromNode, e.toNode, e.label]), [['frame', 'paint', 'links to']]);
  const ids = [...nodes, ...edges].map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length, 'every id is its own');
});

test('ids and output are the same on every run', () => {
  assert.equal(print(PLAN), print(structuredClone(PLAN)));
  assert.ok(print(PLAN).endsWith('}\n'));
});

test('one part has no group, and the text before the first heading is a card of its own', () => {
  const { nodes } = write({ blocks: [p(t('Intro.')), h(1, 'Only'), p(t('Body.')), h(2, 'Next'), p(t('More.'))] });
  assert.deepEqual(nodes.map((n) => [n.id, n.type]), [['start', 'text'], ['only', 'text'], ['next', 'text']]);
  assert.equal(nodes[0].text, 'Intro.');
});

test('a section past 1,500 characters is cut with … and a note that says so', () => {
  const long = 'word '.repeat(600).trim();
  const [card] = write({ blocks: [h(2, 'Long'), p(t(long))] }).nodes;
  assert.ok(card.text.startsWith('## Long\n\nword word'));
  const [kept, note] = card.text.split('…\n\n');
  assert.ok(kept.length <= 1500, `${kept.length}`);
  assert.match(note, /first 1,500 characters/);
});

test('an empty doc is an empty board', () => {
  assert.deepEqual(write({ blocks: [] }), { nodes: [], edges: [] });
  assert.deepEqual(write({ blocks: [{ type: 'heading', level: 2, content: [] }, p()] }), { nodes: [], edges: [] });
});

test('{ } < > " in doc text stay text in the JSON', () => {
  const hostile = '{"nodes":[]} <script>x</script> "q" }{';
  const out = print({ blocks: [h(2, `A ${hostile}`), p(t(hostile))] });
  const { nodes } = JSON.parse(out);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].id, 'a-nodes-script-x-script-q');
  // The Markdown writer's escapes: [ ] and < are escaped there; { } and " are plain text in Markdown.
  assert.ok(nodes[0].text.includes('{"nodes":\\[\\]}'), nodes[0].text);
  assert.ok(nodes[0].text.includes('\\<script>x\\</script> "q" }{'), nodes[0].text);
  assert.ok(!/(^|[^\\])<script>/.test(nodes[0].text), 'no raw HTML tag in a card');
});

test('the canvas reader reads the board back with the same headings', () => {
  const { doc } = fromCanvas(print(PLAN), undefined, { title: 'House' });
  const words = (b) => (b.content ?? []).map((n) => n.value ?? '').join('');
  const headings = doc.blocks.filter((b) => b.type === 'heading').map(words).filter((w) => w !== 'Connections');
  assert.deepEqual(headings, ['Build', 'Frame', 'Roof', 'Doors', 'Finish', 'Paint', 'Floor', 'Clean']);
});
