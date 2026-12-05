// toRdoc writes a doc as RDoc markup for a gem's README.rdoc: = headings, *b* _i_ +c+ on one word and
// <b> <em> <tt> round a run, {words}[address] links, an image's address on its own line, * and 1. lists
// nested by indent, [term] labelled lists, verbatim code and tables, >>> quotes, a callout's bold label
// over its words indented, and --- dividers. Doc text goes through one escape, so { } < > and RDoc's
// marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toRdoc } from './rdoc.js';
import { writer } from './writers/rdoc.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold rain', ['italic']), t(', '), t('gem', ['code']), t(' and '), t('gem build', ['code']), t('; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 4, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark')), p(t('Often red'))] }] },
    { type: 'code', lang: 'ruby', value: 'puts "{{x}}"\n\nexit\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'tip', title: 'Storms', content: [t('Turn back early')] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
  ],
};

test('a doc with headings, marks on words and runs, links, an image, nested lists of each kind, code, a quote, a tip callout, a table and a divider writes the expected RDoc', () => {
  assert.equal(
    toRdoc(GUIDE),
    [
      '= Field guide',
      '== Setup',
      // A refused address keeps its words; a relative one is a link: address.
      'Bring *water*, <em>cold rain</em>, +gem+ and <tt>gem build</tt>; see {the trail}[link:./trail.json], {the wiki}[https://example.com/wiki] and bad.',
      '==== Packing',
      'https://example.com/map.png',
      'The map',
      '* Food\n  1. bread\n     * rye\n  2. cheese\n* Tent',
      '[Cairn] A pile of stones\n[Blaze] A painted mark\n\n  Often red',
      // Verbatim is shown as written: no escape, a blank line kept.
      '  puts "{{x}}"\n\n  exit',
      '>>>\n  Leave no trace.\n  — The ranger',
      '[<b>Success — Storms</b>]\n  Turn back early',
      '  Item   Weight\n  -----  ------\n  Tent   2 kg\n  Stove  1 kg',
      '---',
    ].join('\n\n') + '\n',
  );
  // render --format rdoc and the registry write the same; a first heading that says the title stands for it.
  assert.equal(writer.format.write(GUIDE), toRdoc(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toRdoc(GUIDE).split('\n\n').slice(1).join('\n\n'));
  assert.equal(toRdoc({ title: 'Setup', blocks: GUIDE.blocks.slice(0, 1) }), '== Setup\n');
  assert.equal(toRdoc([]), '');
});

test('text holding { } < > and RDoc markup stays text, through the one escape', () => {
  const out = toRdoc([p(t('{x} <b>no</b> <tt>no</tt> *no* _no_ +no+ [a] {w}[https://example.com] snake_case \\ a > b')), p(t('= not a heading')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }]);
  assert.equal(
    out,
    '\\{x\\} \\<b>no\\</b> \\<tt>no\\</tt> \\*no\\* \\_no\\_ \\+no\\+ \\[a\\] \\{w\\}\\[https://example.com\\] snake_case \\\\ a > b\n\n' + '\\= not a heading\n\n= a \\<b> \\{c\\}\n',
  );
  // Every { } [ ] < * + left is led by a backslash: none opens markup.
  assert.deepEqual(out.match(/(?<!\\)[{}[\]<*+]/g), null);
  // A link's words and a mark's run are escaped too; an address keeps only what a link's [ ] can hold.
  assert.equal(toRdoc([p(t('a {b} <c>', link('https://example.com/x y]')))]), '{a \\{b\\} \\<c>}[https://example.com/x%20y%5D]\n');
  assert.equal(toRdoc([p(t('a <b> *c*', ['bold']))]), '<b>a \\<b> \\*c\\*</b>\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toRdoc(structuredClone(GUIDE)), toRdoc(structuredClone(GUIDE)));
});
