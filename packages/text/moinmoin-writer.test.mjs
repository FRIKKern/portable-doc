// toMoinMoin writes a doc as MoinMoin 1.9 wiki text: = headings =, ''' '' __ ` ^ ,, and --( )-- marks,
// [[url|words]] and [[slug|words]] links, {{attachment:name|alt}} and {{url|alt}} images, * and 1. lists
// one space in and nested by indent, term:: definitions, || tables, {{{#!highlight code, quotes one space
// in, {{{#!wiki callouts, ---- and <<TableOfContents>>. Doc text goes through one escape, so { } < > and
// MoinMoin's marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMoinMoin } from './moinmoin-import.js';
import { keeps, toMoinMoin, writer } from './writers/moinmoin.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(', '), t('soft', ['underline']), t(', '), t('rake', ['code']), t(', x'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O, '), t('old', ['strike']), t('; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'map.png', alt: 'The map' },
    { type: 'image', src: 'https://example.com/peak.png', alt: 'The peak' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'python', value: 'print("{x}")\n\nexit()\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'caution', title: 'Ice', content: [t('Watch your step')] },
    { type: 'divider' },
    { type: 'toc' },
  ],
};

test('a doc with headings, every mark, links, a local and a remote image, nested and term lists, a table, code, a quote, a caution callout, a divider and a contents block writes the expected MoinMoin', () => {
  const out = toMoinMoin(GUIDE);
  assert.equal(
    out,
    [
      "'''Field guide'''",
      '== Setup ==',
      // An address safeUrl refuses is its words alone; another doc is its page name.
      "Bring '''water''', ''cold'', __soft__, `rake`, x^2^, H,,2,,O, --(old)--; see [[trail|the trail]], [[https://example.com/wiki|the wiki]] and bad.",
      // MoinMoin has five levels: a sixth is the fifth.
      '===== Packing =====',
      '{{attachment:map.png|The map}}',
      '{{https://example.com/peak.png|The peak}}',
      ' * Food\n   1. bread\n      * rye\n   1. cheese\n * Tent',
      ' Cairn:: A pile of stones\n Blaze:: A painted mark',
      "|| '''Item''' || '''Weight''' ||\n|| Tent || 2 kg ||\n|| Stove || 1 kg ||",
      '{{{#!highlight python\nprint("{x}")\n\nexit()\n}}}',
      ' Leave no trace.\n — The ranger',
      "{{{#!wiki caution\n'''Danger — Ice'''\n\nWatch your step\n}}}",
      '----',
      '<<TableOfContents>>',
    ].join('\n\n') + '\n',
  );
  // render --format moinmoin writes the same; the registry writes the blocks.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  assert.equal(writer.format.name, 'moinmoin');
  assert.ok(keeps.MoinMoin, 'the writers-keep tests read its declarations from this file');
  // The MoinMoin reader takes the headings, marks, links, images, lists, table, code, divider and contents back.
  const back = fromMoinMoin(out).doc.blocks;
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => b.level), [2, 5]);
  const marks = back.find((b) => b.type === 'paragraph' && b.content.length > 1).content;
  assert.deepEqual(marks.filter((n) => n.type !== 'text' || n.marks).map((n) => n.marks?.[0] ?? n.type), ['strong', 'em', 'underline', 'code', 'sup', 'sub', 'strikethrough', 'link', 'link']);
  assert.deepEqual(marks.filter((n) => n.type === 'link').map((n) => n.href), ['./trail.json', 'https://example.com/wiki']);
  assert.deepEqual(back.filter((b) => b.type === 'image'), [{ type: 'image', src: 'map.png', alt: 'The map' }, { type: 'image', src: 'https://example.com/peak.png', alt: 'The peak' }]);
  const list = back.find((b) => b.type === 'list');
  assert.equal(list.items[0].children[0].ordered, true);
  assert.equal(list.items[0].children[0].items[0].children[0].items[0][0].value, 'rye');
  assert.equal(back.find((b) => b.type === 'table').rows.length, 3);
  // This reader keeps a {{{#!wiki block as code named wiki; MoinMoin itself shows it as a box of wiki text.
  assert.deepEqual(back.filter((b) => b.type === 'code').map((b) => b.lang), ['python', 'wiki']);
  assert.ok(back.some((b) => b.type === 'divider') && back.some((b) => b.type === 'toc'));
});

test('text holding { } < > and MoinMoin marks stays text, through the one escape', () => {
  const words = "{{x}} <script>alert(1)</script> }}} {i} ``a`` '''b''' __c__ ,,d,, ^e^ [[f]] ||g|| <<BR>> ----";
  const out = toMoinMoin([p(t(words))]);
  assert.equal(out, "`{{`x`}}` {{{<}}}script{{{>}}}alert(1{{{)</}}}script{{{>}}} `}}}` `{`i`}` {{{``}}}a{{{``}}} {{{'''}}}b{{{'''}}} {{{__}}}c{{{__}}} {{{,,}}}d{{{,,}}} {{{^}}}e{{{^}}} {{{[[}}}f{{{]]}}} {{{||}}}g{{{||}}} {{{<<}}}BR{{{>>}}} {{{----}}}\n");
  // Outside the literal runs, no { } < > is left; read back, the text is what it was.
  assert.doesNotMatch(out.replace(/\{\{\{[^{}]*?\}\}\}|`[^`]*`/g, ''), /[{}<>]/);
  assert.equal(fromMoinMoin(out).doc.blocks[0].content.map((n) => n.value).join(''), words);
  // A CamelCase word gets a ! so it links no page; a line that would open a heading or a comment, or an
  // item in a quote, shows its marker as written; a heading's words MoinMoin shows as written.
  assert.equal(toMoinMoin([p(t('See WikiName here'))]), 'See !WikiName here\n');
  assert.equal(toMoinMoin([p(t('= not a heading =')), p(t('## not a comment')), { type: 'blockquote', content: [t('* not an item')] }]), '{{{=}}} not a heading =\n\n{{{##}}} not a comment\n\n {{{*}}} not an item\n');
  assert.equal(toMoinMoin([{ type: 'heading', level: 3, content: [t('a <b> {c}')] }]), '=== a <b> {c} ===\n');
  // Code holding }}} gets more braces than any run in it; a callout's words go through the escape too,
  // and the box gets one brace more than the {{{ }}} runs inside it.
  assert.equal(toMoinMoin([{ type: 'code', value: 'a }}} b\n{{{{ c' }]), '{{{{{\na }}} b\n{{{{ c\n}}}}}\n');
  assert.equal(toMoinMoin([{ type: 'callout', tone: 'info', content: [t('x {y} <z>')] }]), "{{{{#!wiki note\n'''Info'''\n\nx `{`y`}` {{{<}}}z{{{>}}}\n}}}}\n");
});

test('blocks with nothing to say write nothing', () => {
  assert.equal(toMoinMoin([p(), { type: 'list', items: [] }, { type: 'code', value: '' }, { type: 'heading', level: 2, content: [] }, { type: 'table', head: [], rows: [] }]), '');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toMoinMoin(structuredClone(GUIDE)), toMoinMoin(structuredClone(GUIDE)));
});
