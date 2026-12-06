// render --format canvas: a doc as a JSON Canvas board of section cards on a 3-column grid, part groups, reading-order
// and "links to" edges, image file nodes, stable ids, cut long sections; read back by the canvas reader, { } < > " as text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCanvas } from './index.js';
import { writer } from './writers/canvas.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? t(c) : c)) });
const callout = (tone, words) => ({ type: 'callout', tone, content: [t(words)] });
const board = (doc) => JSON.parse(writer.format.write(doc, {}));
const inside = (a, g) => a.x >= g.x && a.y >= g.y && a.x + a.width <= g.x + g.width && a.y + a.height <= g.y + g.height;

const TRIP = {
  title: 'Trip',
  blocks: [
    h(1, 'Prepare'),
    h(2, 'Gear'),
    p('Pack for ', t('the route', [{ type: 'link', attrs: { href: '#route' } }]), '.'),
    { type: 'image', src: 'img/map.png', alt: 'Map' },
    h(2, 'Food'),
    callout('tip', 'Bring snacks.'),
    h(2, 'Team'),
    callout('warning', 'Two at least.'),
    h(1, 'Walk'),
    h(2, 'Route'),
    callout('note', 'North first.'),
    h(2, 'Camp'),
    p('By the lake.'),
    h(2, 'Home'),
    p('Back by six.'),
  ],
};

test('two parts of three sections write six cards on a 3-column grid, two groups, reading-order edges, a "links to" edge and a file node', () => {
  const { nodes, edges } = board(TRIP);
  const cards = nodes.filter((n) => n.type === 'text');
  assert.deepEqual(cards.map((c) => c.id), ['gear', 'food', 'team', 'route', 'camp', 'home']);
  assert.deepEqual(cards.map((c) => c.x), [0, 460, 920, 0, 460, 920]);
  for (const c of cards) assert.ok(c.y % 420 === 0 && c.width === 400 && c.height >= 200 && c.height <= 600, c.id);
  assert.ok(cards[3].y > cards[0].y, 'the second part starts on a row of its own');
  assert.equal(cards[0].text, '## Gear\n\nPack for [the route](#route).\n\n![Map](img/map.png)');
  assert.deepEqual(cards.map((c) => c.color), [undefined, '4', '2', '5', undefined, undefined]);

  const groups = nodes.filter((n) => n.type === 'group');
  assert.deepEqual(groups.map((g) => [g.id, g.label]), [['prepare-part', 'Prepare'], ['walk-part', 'Walk']]);
  assert.ok(cards.slice(0, 3).every((c) => inside(c, groups[0]) && !inside(c, groups[1])));
  assert.ok(cards.slice(3).every((c) => inside(c, groups[1]) && !inside(c, groups[0])));
  assert.ok(groups[0].y + groups[0].height < groups[1].y, 'the groups do not overlap');

  const [file] = nodes.filter((n) => n.type === 'file');
  assert.deepEqual(file, { id: 'gear-image', type: 'file', file: 'img/map.png', x: 0, y: cards[0].y + cards[0].height + 20, width: 400, height: 240 });

  const side = (e) => `${e.fromNode}:${e.fromSide} → ${e.toNode}:${e.toSide}`;
  assert.deepEqual(edges.filter((e) => !e.label).map(side), [
    'gear:right → food:left',
    'food:right → team:left',
    'team:bottom → route:top',
    'route:right → camp:left',
    'camp:right → home:left',
  ]);
  assert.deepEqual(edges.filter((e) => e.label), [{ id: 'gear-links-route', fromNode: 'gear', toNode: 'route', label: 'links to' }]);
  assert.equal(new Set([...nodes, ...edges].map((x) => x.id)).size, nodes.length + edges.length, 'every id once');
});

test('the same doc writes the same board on every run, ids from the section anchors', () => {
  assert.equal(writer.format.write(TRIP, {}), writer.format.write(structuredClone(TRIP), {}));
  const doc = { blocks: [p('Lead.'), h(2, 'Same'), p('a'), h(2, 'Same'), p('b'), { type: 'heading', level: 2, id: 'own', content: [t('Named')] }] };
  assert.deepEqual(board(doc).nodes.map((n) => n.id), ['intro', 'same', 'same-2', 'own']);
  assert.deepEqual(board({ blocks: [] }), { nodes: [], edges: [] });
});

test('a doc with one level-one heading has no groups: its lead card holds the heading, a card per section after it', () => {
  const { nodes } = board({ blocks: [h(1, 'Guide'), p('About it.'), h(2, 'One'), p('a'), h(2, 'Two'), p('b')] });
  assert.deepEqual(nodes.map((n) => [n.id, n.type, n.text]), [
    ['guide', 'text', '# Guide\n\nAbout it.'],
    ['one', 'text', '## One\n\na'],
    ['two', 'text', '## Two\n\nb'],
  ]);
});

test('a section past 1,500 characters is cut at a word with … and a notice', () => {
  const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
  const [card] = board({ blocks: [h(2, 'Long'), p(long)] }).nodes;
  const [kept, notice] = card.text.split('\n\n*');
  assert.ok(kept.length <= 1501 && kept.endsWith('…') && /word\d+…$/.test(kept), kept.slice(-20));
  assert.match(notice, /^Cut at 1,500 of \d+ characters: render --format markdown writes the whole section\.\*$/);
  assert.equal(card.height, 600);
  const code = board({ blocks: [h(2, 'Code'), { type: 'code', lang: 'js', value: 'x();\n'.repeat(400) }] }).nodes[0].text;
  assert.match(code, /…\n```\n\n\*Cut at/, 'an open fence is closed before the notice');
});

test('the canvas reader reads the board back with the same headings', () => {
  const { doc } = fromCanvas(writer.format.write(TRIP, {}));
  const headings = doc.blocks.filter((b) => b.type === 'heading').map((b) => `${b.level} ${b.content.map((c) => c.value).join('')}`);
  assert.deepEqual(headings, ['1 Prepare', '2 Gear', '2 Food', '2 Team', '1 Walk', '2 Route', '2 Camp', '2 Home', '1 Connections']);
});

test('{ } < > and " in doc text stay text: in the JSON, in the card and as the reader reads them', () => {
  const words = 'Use {braces} <b>bold</b> "quotes" > here';
  const doc = { blocks: [h(1, `A ${words}`), h(2, 'Sec'), p(words), h(1, 'B'), h(2, 'Other'), p('x')] };
  const out = writer.format.write(doc, {});
  const { nodes } = JSON.parse(out);
  assert.equal(nodes.length, 4, 'no field is ended by the doc text');
  assert.equal(nodes[0].label, `A ${words}`);
  assert.match(nodes[2].text, /Use \{braces\} \\<b>bold\\<\/b> "quotes" > here/);
  const read = fromCanvas(out).doc.blocks;
  const text = JSON.stringify(read);
  assert.ok(text.includes('Use {braces} <b>bold</b> \\"quotes\\" > here'), text);
  assert.ok(!read.some((b) => b.type === 'html'), 'no HTML block');
});
