// render --format canvas: cards per section on a 3-column grid, groups per part, reading-order and
// "links to" edges, image file nodes, stable ids, a cut notice, a read back, and { } < > " kept as text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCanvas } from './canvas-import.js';
import { toCanvas, writer } from './writers/canvas.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (...content) => ({ type: 'paragraph', content });
const board = (doc) => JSON.parse(writer.format.write(doc, {}));

const PLAN = {
  title: 'Field guide',
  blocks: [
    h(1, 'Plants'),
    h(2, 'Trees'),
    p(t('Oaks and birches. See '), t('mosses', [{ type: 'link', attrs: { href: '#mosses' } }]), t('.')),
    { type: 'image', src: 'images/oak.png', alt: 'An oak' },
    h(2, 'Flowers'),
    { type: 'callout', tone: 'warning', content: [t('Do not pick them.')] },
    h(2, 'Mosses'),
    p(t('Soft and green.')),
    h(1, 'Animals'),
    h(2, 'Birds'),
    p(t('Owls.')),
    h(2, 'Bugs'),
    p(t('Beetles.')),
    h(2, 'Fish'),
    p(t('Trout.')),
  ],
};

test('two parts of three sections: cards on a 3-column grid, two groups, edges in reading order, one links-to edge and a file node', () => {
  const { nodes, edges } = board(PLAN);
  const cards = nodes.filter((n) => n.type === 'text');
  assert.deepEqual(
    cards.map((n) => [n.id, n.x, n.y, n.width]),
    [
      ['card:plants', 0, 0, 400], ['card:trees', 460, 0, 400], ['card:flowers', 920, 0, 400],
      ['card:mosses', 0, 420, 400],
      ['card:animals', 0, 900, 400], ['card:birds', 460, 900, 400], ['card:bugs', 920, 900, 400],
      ['card:fish', 0, 1320, 400],
    ],
  );
  assert.ok(cards.every((n) => n.height >= 200 && n.height <= 600));
  assert.equal(cards[1].text, '## Trees\n\nOaks and birches. See [mosses](#mosses).\n\n![An oak](images/oak.png)');
  assert.equal(cards[2].color, '2', 'a warning callout colours its card 2');
  assert.deepEqual(
    nodes.filter((n) => n.type === 'group').map((n) => [n.id, n.label, n.x, n.y]),
    [['group:plants', 'Plants', -20, -20], ['group:animals', 'Animals', -20, 880]],
  );
  const plants = nodes.find((n) => n.id === 'group:plants');
  const birds = cards.find((n) => n.id === 'card:birds');
  assert.ok(birds.y > plants.y + plants.height, 'the second part starts below the first group');
  assert.deepEqual(nodes.filter((n) => n.type === 'file'), [{ id: 'card:trees:image:1', type: 'file', file: 'images/oak.png', x: 1380, y: 0, width: 200, height: 200 }]);
  assert.ok(plants.x + plants.width >= 1380 + 200, "the group holds its part's file node");
  const next = edges.filter((e) => e.id.startsWith('next:'));
  assert.equal(next.length, cards.length - 1);
  assert.deepEqual([next[0].fromSide, next[0].toSide], ['right', 'left']);
  assert.deepEqual([next[2].fromNode, next[2].fromSide, next[2].toNode, next[2].toSide], ['card:flowers', 'bottom', 'card:mosses', 'top']);
  assert.deepEqual(edges.filter((e) => e.label === 'links to'), [{ id: 'link:card:trees:card:mosses', fromNode: 'card:trees', toNode: 'card:mosses', label: 'links to' }]);
});

test('the same doc writes the same board on every run, ids from the section anchors', () => {
  assert.equal(toCanvas(PLAN), toCanvas(structuredClone(PLAN)));
  const again = board({ blocks: [h(2, 'Notes'), p(t('a')), h(2, 'Notes'), p(t('b'))] });
  assert.deepEqual(again.nodes.map((n) => n.id), ['card:notes', 'card:notes-2']);
  assert.equal(again.nodes.some((n) => n.type === 'group'), false, 'no groups without two level-one headings');
});

test('a section past 1,500 characters is cut with … and a notice; the registry writes it whole', () => {
  const long = Array.from({ length: 40 }, (_, i) => p(t(`Paragraph ${i} holds a sentence of plain words.`)));
  const doc = { blocks: [h(2, 'Long'), ...long] };
  const [card] = board(doc).nodes;
  assert.ok(card.text.length < 1700, `${card.text.length} characters`);
  assert.match(card.text, /…\n\n\*Cut: this section is longer than 1,500 characters\. Render the doc as Markdown to read all of it\.\*$/);
  assert.equal(card.height, 600);
  assert.match(writer.registry[0].write(doc.blocks).output, /Paragraph 39 holds/);
});

test('the canvas reader reads the board back with the same headings, each part as its group too, then its Connections', () => {
  const { doc } = fromCanvas(toCanvas(PLAN));
  const heads = doc.blocks.filter((b) => b.type === 'heading').map((b) => b.content.map((c) => c.value).join(''));
  assert.deepEqual(heads, ['Plants', 'Plants', 'Trees', 'Flowers', 'Mosses', 'Animals', 'Animals', 'Birds', 'Bugs', 'Fish', 'Connections']);
});

test('doc text holding { } < > " stays text in the JSON', () => {
  const words = 'a {x} <b>y</b> "q" }{ ] [ \\ end';
  const out = toCanvas({ blocks: [h(2, 'Odd {} <i>'), p(t(words)), { type: 'image', src: 'a"b.png', alt: '<x>' }] });
  const { nodes, edges } = JSON.parse(out);
  assert.equal(nodes.length, 2);
  assert.equal(edges.length, 0);
  assert.equal(nodes[0].id, 'card:odd-i');
  assert.match(nodes[0].text, /\{x\} \\<b>y\\<\/b> "q" \}\{/);
  assert.equal(nodes[1].file, 'a"b.png');
  assert.deepEqual(Object.keys(nodes[0]), ['id', 'type', 'text', 'x', 'y', 'width', 'height'], 'no text opened a key of its own');
});

test('an empty doc writes an empty board; the format row is render --format canvas', () => {
  assert.equal(toCanvas({ blocks: [] }), '{\n\t"nodes": [],\n\t"edges": []\n}\n');
  assert.deepEqual([writer.format.name, writer.format.ending, writer.format.key], ['canvas', 'canvas', 'canvas']);
});
