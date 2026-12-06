// render --format canvas lays a doc out as an Obsidian JSON Canvas board: a text card per section
// (its Markdown, cut past 1,500 characters with a notice) on a 3-column grid, a labelled group per
// level-one part when there are two or more, edges in reading order and "links to" edges for
// #anchor links between sections, a file node under the card of each image, a callout's tone as
// the card colour, and ids from the section anchors. The canvas reader reads the headings back, and
// doc text holding { } < > " stays text in the JSON.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { format as reader } from './formats/canvas.js';
import { writer } from './writers/canvas.js';

const t = (value) => ({ type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? t(c) : c)) });
const write = (doc) => writer.format.write(doc, {});
const board = (doc) => JSON.parse(write(doc));

const PLAN = {
  title: 'Launch',
  blocks: [
    h(1, 'Plan'),
    p('Why we launch.'),
    h(2, 'Goals'),
    p('Ship in spring.'),
    h(2, 'Risks'),
    { type: 'callout', tone: 'warning', content: [t('The hall may be booked.')] },
    h(2, 'Budget'),
    p('See ', { type: 'link', href: '#launch-day', children: [t('launch day')] }, '.'),
    h(1, 'Build'),
    h(2, 'Design'),
    { type: 'image', src: 'board.png', alt: 'The board' },
    h(2, 'Launch day'),
    { type: 'callout', tone: 'tip', content: [t('Doors at nine.')] },
    h(2, 'Review'),
    { type: 'callout', tone: 'note', content: [t('Write it up.')] },
  ],
};

test('two parts of three sections: cards on a 3-column grid, two groups, reading-order edges, a links-to edge and a file node', () => {
  const { nodes, edges } = board(PLAN);
  assert.deepEqual(
    nodes.map((n) => `${n.type} ${n.id}`),
    ['group plan-part', 'text plan', 'text goals', 'text risks', 'text budget', 'group build-part', 'text design', 'file design-image', 'text launch-day', 'text review'],
  );
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  // Part one: its intro card and three sections, three to a row.
  assert.deepEqual(['plan', 'goals', 'risks', 'budget'].map((id) => [byId[id].x, byId[id].y]), [[0, 0], [460, 0], [920, 0], [0, 420]]);
  // Part two starts a row of its own, its cards a column apart.
  const two = ['design', 'launch-day', 'review'].map((id) => byId[id]);
  assert.deepEqual(two.map((n) => n.x), [0, 460, 920]);
  assert.ok(two.every((n) => n.y === two[0].y && n.y > byId.budget.y + byId.budget.height));
  for (const n of nodes.filter((n) => n.type === 'text')) {
    assert.equal(n.width, 400);
    assert.ok(n.height >= 200 && n.height <= 600, `${n.id} ${n.height}`);
  }
  // Each group is labelled by its part's heading and holds its cards; the card leaves the heading to it.
  const inside = (n, g) => n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height;
  assert.deepEqual([byId['plan-part'].label, byId['build-part'].label], ['Plan', 'Build']);
  for (const id of ['plan', 'goals', 'risks', 'budget']) assert.ok(inside(byId[id], byId['plan-part']) && !inside(byId[id], byId['build-part']), id);
  for (const id of ['design', 'design-image', 'launch-day', 'review']) assert.ok(inside(byId[id], byId['build-part']) && !inside(byId[id], byId['plan-part']), id);
  assert.equal(byId.plan.text, 'Why we launch.');
  assert.equal(byId.goals.text, '## Goals\n\nShip in spring.');
  // The image beside its card: a file node under it, in its column.
  assert.equal(byId['design-image'].file, 'board.png');
  assert.equal(byId['design-image'].x, byId.design.x);
  assert.ok(byId['design-image'].y >= byId.design.y + byId.design.height);
  // Callouts keep their tone through the card colour.
  assert.deepEqual([byId.risks.color, byId['launch-day'].color, byId.review.color, byId.goals.color], ['2', '4', '5', undefined]);
  assert.deepEqual(
    edges.map((e) => [e.fromNode, e.fromSide, e.toNode, e.toSide, e.label]),
    [
      ['plan', 'right', 'goals', 'left', undefined],
      ['goals', 'right', 'risks', 'left', undefined],
      ['risks', 'bottom', 'budget', 'top', undefined],
      ['budget', 'bottom', 'design', 'top', undefined],
      ['design', 'right', 'launch-day', 'left', undefined],
      ['launch-day', 'right', 'review', 'left', undefined],
      ['budget', undefined, 'launch-day', undefined, 'links to'],
    ],
  );
  const ids = [...nodes, ...edges].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'every id once');
});

test('ids and output are equal across two runs', () => {
  assert.equal(write(PLAN), write(structuredClone(PLAN)));
});

test('a doc with one level-one heading has no groups, and its card keeps the heading', () => {
  const { nodes } = board({ blocks: [h(1, 'Guide'), p('Read me.'), h(2, 'Install'), p('Run it.')] });
  assert.deepEqual(nodes.map((n) => [n.type, n.id, n.text]), [['text', 'guide', '# Guide\n\nRead me.'], ['text', 'install', '## Install\n\nRun it.']]);
});

test('a long section is cut past 1,500 characters with … and a notice', () => {
  const { nodes } = board({ blocks: [h(2, 'Long'), p('word '.repeat(600))] });
  const { text, height } = nodes[0];
  assert.match(text, /…\n\n\*Cut at 1,500 characters: the whole section is in the doc\.\*$/);
  assert.ok(text.split('…')[0].length <= 1500, `${text.length}`);
  assert.ok(height > 200 && height <= 600, `${height}`);
});

test('the canvas reader reads the board back with the same headings, then its edges as connections', () => {
  const { doc } = reader.read(write(PLAN), { name: 'plan.canvas' });
  const words = (content) => content.map((c) => c.value).join('');
  const headings = (blocks) => blocks.filter((b) => b.type === 'heading').map((b) => [b.level, words(b.content)]);
  assert.deepEqual(headings(doc.blocks), [...headings(PLAN.blocks), [1, 'Connections']]);
  assert.ok(doc.blocks.at(-1).items.some((item) => words(item.content) === 'Budget → Launch day: links to'));
});

test('text holding { } < > " stays text in the JSON', () => {
  const words = 'Use {name} and <b>bold</b> "now" & then';
  const out = write({ blocks: [h(2, 'Odd {x} <i>'), p(words)] });
  assert.doesNotMatch(out, /[<>&]/, 'no raw < > & in the file');
  const [card] = JSON.parse(out).nodes;
  assert.equal(JSON.parse(out).nodes.length, 1);
  const plain = card.text.replace(/\\(?=[<>&*_[\]{}"])/g, '');
  assert.ok(plain.includes('## Odd {x} <i>'), card.text);
  assert.ok(plain.includes('Use {name} and <b>bold</b> "now" & then'), card.text);
});

test('an empty doc and a heading with no words write an empty board', () => {
  const empty = '{\n\t"nodes": [],\n\t"edges": []\n}\n';
  assert.equal(write({ blocks: [] }), empty);
  assert.equal(write([{ type: 'heading', level: 2, content: [] }]), empty);
});
