// toPmWiki writes a doc as PmWiki page text: (:title:), ! headings, '''bold''' ''italic'' @@code@@
// {+underline+} {-strike-}, [[address | words]] and [[page | words]] links, Attach: images with the alt
// in a ''caption'' line, * and # lists nested by repeat, :term:definition, || tables with ||! head
// cells, [@ … @] code, -> quotes, >>tone<< callouts and ----. Doc text goes through one escape, so
// PmWiki markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toPmWiki, writer } from './writers/pmwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });

const GUIDE = {
  title: 'Field guide',
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('pd go', ['code']), t(', '), t('dry', ['underline']), t(' and '), t('old', ['strike']), t('; see '), t('the trail', [{ type: 'link', href: 'https://example.com/trail' }]), t(' and '), t('the camps', [{ type: 'wikilink', target: 'Camp sites' }]), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}" @]\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Bears', content: [t('Hang your food')] },
    { type: 'divider' },
  ],
};

const EXPECTED = `(:title Field guide:)

! Setup

Bring '''water''', ''cold'', @@pd go@@, {+dry+} and {-old-}; see [[https://example.com/trail | the trail]] and [[Camp sites | the camps]].

Attach:ridge.png\\\\
''The ridge''

!! Packing

* Food
*# bread
*# cheese
* Tent

:Cairn:A pile of stones

!!! Weights

|| border=1
||!Item ||!Weight ||
||Tent ||2 kg ||
||Stove ||1 kg ||

[@
echo "{x}" @ ]
@]

->Leave no trace.
->— The ranger

>>warning<<
'''Warning — Bears'''

Hang your food
>><<

----
`;

test('a doc with a title, headings, every mark, two links, an image, lists, a table, code, a quote, a callout and a divider writes the expected PmWiki', () => {
  assert.equal(toPmWiki(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toPmWiki(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

// What PmWiki shows of [= =]: the text inside, up to the first =].
const shown = (s) => s.replace(/\[=(.*?)=\]/gs, '$1');

test('{ } < > and PmWiki markup in doc text stay text: each run inside [= =], in every place doc text goes', () => {
  const odd = "a {b} <c> [[e]] @@f@@ | g ''h'' %red% (:x:) [=y=] &amp; \\\\";
  const out = toPmWiki({
    title: odd,
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, [{ type: 'link', href: 'https://example.com/x' }])), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  // With the escapes taken out, none of the doc's markup is left (the image's own \\ break aside): no { } < > % \, [[ '' @@ (: :) [= or &entity;.
  assert.doesNotMatch(out.replace(/\[=.*?=\]/gs, '').replace(/^>>info<<$|^>><<$/gm, '').replace(/\\\\\n/g, '\n'), /[{}<>%\\]|\[\[e|''h|@@|\(:x|x:\)|\[=|&amp;/);
  // Read as PmWiki reads it, the doc's text is there as written, in each place.
  const read = shown(out);
  for (const place of [`(:title ${odd}:)`, `! ${odd}\n`, `\n${odd}\n`, `'''${odd}'''`, `[[https://example.com/x | ${odd}]]`, `'''Info — ${odd}'''`, `''${odd}''`, `||!${odd} ||`, `||${odd} ||`]) {
    assert.ok(read.includes(place), `${place}\n---\n${out}`);
  }
  // A line that would open a heading, a list, an indent, a rule or a definition stays a line of words.
  const starts = toPmWiki([p(t('! not a heading')), p(t('* not a list')), p(t('# not a step')), p(t('-> not indented')), p(t('---- not a rule')), p(t(':not:def'))]);
  assert.equal(starts, '[=!=] not a heading\n\n[=*=] not a list\n\n[=#=] not a step\n\n-[=>=] not indented\n\n[=----=] not a rule\n\n[=:=]not:def\n');
  // A body cell opening with ! is not a head cell; a code block's @] is spaced so it cannot end the block.
  assert.match(toPmWiki([{ type: 'table', rows: [[[t('!x')]]] }]), /^\|\|\[=!=\]x \|\|$/m);
  assert.equal(toPmWiki([{ type: 'code', value: '<p>{x}</p> @]' }]), '[@\n<p>{x}</p> @ ]\n@]\n');
});

test('the registry row writes the body without (:title:); keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /\(:title/);
  assert.match(output, /^! Setup$/m);
  assert.deepEqual(Object.keys(keeps), ['PmWiki']);
  assert.equal(writer.format.name, 'pmwiki');
  assert.equal(toPmWiki([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }]), '');
  // Levels past six stay at !!!!!!; a heading under an item continues it, in bold; a remote image is its address.
  assert.equal(toPmWiki([h(9, 'Deep')]), '!!!!!! Deep\n');
  assert.equal(toPmWiki([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), "* One\\\\\n'''Inner'''\n");
  assert.equal(toPmWiki([{ type: 'image', src: 'https://example.com/a b.png', alt: 'Map' }]), "https://example.com/a%20b.png\\\\\n''Map''\n");
  // A callout inside another is written as it is alone, its own >> << block in the outer one's.
  assert.equal(toPmWiki([{ type: 'callout', tone: 'danger', title: 'Out', slots: { body: [{ type: 'callout', tone: 'info', title: 'In' }] } }]), ">>danger<<\n'''Danger — Out'''\n\n>>info<<\n'''Info — In'''\n>><<\n>><<\n");
});
