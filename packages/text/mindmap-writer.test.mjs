// render --format mindmap writes a doc's outline as Mermaid mindmap text: the title as root((…)), each
// heading two spaces in per level under the heading it sits under (level one rounded), the first-level
// items of each list as leaves, each paragraph's first sentence with sentences, callouts as ))bang((
// nodes, at most 12 children a node and a "+N more" node with a %% notice. Node words go through one
// escape, so ( ) [ ] { } : " < > in doc text stay text and never end a node.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/mindmap.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, ...content) => ({ type: 'heading', level, content });
const p = (...content) => ({ type: 'paragraph', content });
const list = (...items) => ({ type: 'list', items: items.map((i) => [t(i)]) });
const write = (doc, o) => writer.format.write(doc, o);

const GUIDE = {
  title: 'Field guide',
  blocks: [
    h(1, t('Setup')),
    p(t('Bring water and a map before you leave the trailhead in the morning. Then go.')),
    h(2, t('Packing '), t('list', [{ type: 'link', attrs: { href: 'https://example.com/list' } }])),
    { type: 'list', items: [[t('Food')], { content: [t('Tent')], children: [{ type: 'list', items: [[t('Pegs')]] }] }] },
    h(3, t('Stove')),
    { type: 'code', lang: 'sh', value: 'echo hot' },
    { type: 'table', head: [[t('Fuel')]], rows: [[[t('Gas')]]] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    h(1, t('Trail')),
    list('North loop', 'South loop'),
  ],
};

test('a doc with a title, three heading levels, lists under headings and a callout writes the expected mindmap', () => {
  assert.equal(
    write(GUIDE, {}),
    [
      'mindmap',
      '  root((Field guide))',
      '    (Setup)',
      '      Packing list',
      '        Food',
      '        Tent',
      '        Stove',
      '          ))Warning — Storms((',
      '    (Trail)',
      '      North loop',
      '      South loop',
      '',
    ].join('\n'),
  );
  // Code, tables, images, nested items and the link's address are left out.
  assert.doesNotMatch(write(GUIDE, {}), /echo|Fuel|Gas|The map|Pegs|example\.com/);
});

test('sentences adds each paragraph\'s first sentence cut to 60 characters; no leaves leaves the items out', () => {
  const out = write(GUIDE, { sentences: true, leaves: false });
  assert.match(out, /^ {6}Bring water and a map before you leave the trailhead in the…$/m);
  assert.equal(Array.from('Bring water and a map before you leave the trailhead in the…').length, 60);
  assert.match(out, /^ {4}\(Setup\)\n {6}Bring water/m);
  assert.doesNotMatch(out, /Then go|Food|Tent|North loop/);
  assert.match(write({ blocks: [h(1, t('A')), p(t('Short one. Next.'))] }, { sentences: true }), /^ {4}Short one\.$/m);
  assert.doesNotMatch(write(GUIDE, {}), /Bring water/);
});

test('a heading with 15 list items gives 12 leaves and "+3 more", with a notice', () => {
  const items = Array.from({ length: 15 }, (_, i) => `Item ${i + 1}`);
  const out = write({ title: 'Many', blocks: [h(1, t('Lots')), list(...items)] }, {});
  const lines = out.split('\n');
  const under = lines.slice(lines.indexOf('    (Lots)') + 1).filter((l) => l.startsWith('      '));
  assert.deepEqual(under, [...items.slice(0, 12).map((i) => `      ${i}`), '      +3 more']);
  assert.match(out, /^%% 3 more children of one node are left out: a node shows at most 12$/m);
  assert.doesNotMatch(write(GUIDE, {}), /more|%%/);
});

test('a heading holding ( ) [ ] { } : " < > writes a quoted node, its words escaped as text', () => {
  const words = 'Fix (a) [b] {c}: "d" <e> & 50% #1 `x`';
  const out = write({ title: 'T', blocks: [h(1, t(words)), h(2, t('Under {x} <y>')), list('see: here'), { type: 'callout', tone: 'danger', content: [t('a(b)')] }] }, {});
  assert.match(out, /^ {4}\("Fix \(a\) \[b\] \{c\}: #quot;d#quot; #lt;e#gt; #amp; 50#37; #35;1 #96;x#96;"\)$/m);
  assert.match(out, /^ {6}\["Under \{x\} #lt;y#gt;"\]$/m);
  assert.match(out, /^ {8}\["see: here"\]$/m);
  assert.match(out, /^ {8}\)\)"Danger — a\(b\)"\(\($/m);
  // No < > or bare quote of the doc's reaches the output; each { } sits inside a quoted node.
  assert.doesNotMatch(out, /[<>]/);
  for (const line of out.split('\n').filter((l) => /[{}]/.test(l))) assert.match(line, /^\s*(?:\(|\[|\)\))"[^"]*"(?:\)|\]|\(\()$/, line);
  // The title is quoted the same way in the root's circle.
  assert.match(write({ title: 'A (b) <c>', blocks: [] }, {}), /^ {2}root\(\("A \(b\) #lt;c#gt;"\)\)$/m);
});

test('with no title the first heading is the root; an empty doc is an untitled root; output is the same twice', () => {
  assert.equal(write({ blocks: [h(1, t('Only')), h(2, t('Sub')), list('Leaf')] }, {}), 'mindmap\n  root((Only))\n    (Sub)\n      Leaf\n');
  assert.equal(write([], {}), 'mindmap\n  root((Untitled))\n');
  assert.equal(write(GUIDE, { sentences: true }), write(structuredClone(GUIDE), { sentences: true }));
  assert.deepEqual([writer.format.name, writer.format.ending, writer.format.mcp, writer.format.flags], ['mindmap', 'mmd', true, ['--no-leaves', '--sentences']]);
});
