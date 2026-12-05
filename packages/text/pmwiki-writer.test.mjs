// toPmWiki writes a doc as PmWiki page text: (:title:) from the doc's title, ! headings, ''' '' @@ {+ +}
// {- -} '^ ^' and '_ _' marks, [[target | words]] links, Attach:name images with the alt below, * and #
// lists, : term : definition lists, || tables with ||! head cells, [@ @] code, -> quotes, >>tone<<
// callouts and ---- dividers. Doc text goes through one escape, so { } < > [[ '' and the like in it
// stay text, wrapped in [= =].
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPmWiki, writer } from './writers/pmwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 4, content: [t('Packing')] },
    { type: 'image', src: './images/map one.png', alt: 'The map' },
    { type: 'image', src: 'https://example.com/a.png', alt: '' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('!1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}"\n@]\ndone\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with a title, headings, every mark, a doc and an address link, images, nested and definition lists, a table, code, a quote, a callout and a divider writes the expected PmWiki text', () => {
  assert.equal(
    toPmWiki(GUIDE),
    [
      '(:title Field guide:)',
      '!! Setup',
      "Bring '''water''', ''cold'' {+under+} {-old-} @@pd go@@, x'^2^' and H'_2_'O; see [[trail | the trail]], [[https://example.com/wiki | the wiki]] and bad.",
      '!!!! Packing',
      // A local file is an attachment by its file name; the alt follows on a line of its own.
      "Attach:map_one.png \\\\\n''The map''",
      'https://example.com/a.png',
      '* Food\n*# bread\n*# cheese\n* Tent',
      ': Cairn : A pile of stones\n: Blaze : A painted mark',
      // A cell's own ! is escaped, as PmWiki would read it as a head cell.
      '||!Item ||!Weight ||\n||Tent ||2 kg ||\n||Stove ||[=!=]1 kg ||',
      // A @] inside code gets a space: the block ends only at the last line.
      '[@\necho "{{x}}"\n@ ]\ndone\n@]',
      '->Leave no trace.\n->— The ranger',
      ">>warning<<\n'''Warning — Storms'''\n\nTurn back early\n>><<",
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format pmwiki writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toPmWiki(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toPmWiki(GUIDE).split('\n\n').slice(1).join('\n\n'));
  assert.equal(toPmWiki({ blocks: [] }), '');
});

test('text holding { } < > [[ and other PmWiki markup stays text, through the one escape', () => {
  const out = toPmWiki([p(t("{$Var} <script>alert(1)</script> [[Page]] ''no'' @@c@@ [=k=] (:if:) %red% |a||b| ~~~~ Attach:x.png a=]b")), p(t('! not a heading')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }], { body: true });
  assert.equal(
    out,
    '[={$=]Var[=}=] [=<=]script[=>=]alert(1)[=<=]/script[=>=] [=[[=]Page[=]]=] [=\'\'=]no[=\'\'=] [=@@=]c[=@@=] [=[=]=k=[=]=] [=(=]:if[=:=]) [=%=]red[=%=] [=|=]a[=||=]b[=|=] [=~~~~=] Attach[=:=]x.png a=[=]=]b\n\n' +
      '[=!=] not a heading\n\n! a [=<=]b[=>=] [={=]c[=}=]\n',
  );
  // Outside the [= =] keeps, no { } < > is left to read.
  assert.doesNotMatch(out.replace(/\[=[\s\S]*?=\]/g, ''), /[{}<>]/);
  // A link's words are escaped inside [[ ]]; an address's own | ] and spaces are encoded.
  assert.equal(toPmWiki([p(t('a <b> ]]|c', link('https://example.com/a b|c')))], { body: true }), '[[https://example.com/a%20b%7Cc | a [=<=]b[=>=] [=]]|=]c]]\n');
  // The title is escaped too, and cannot close its directive.
  assert.equal(toPmWiki({ title: 'Two\nlines {x} :)', blocks: [] }), '(:title Two lines [={=]x[=}=] :[=)=]:)\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toPmWiki(structuredClone(GUIDE)), toPmWiki(structuredClone(GUIDE)));
});
