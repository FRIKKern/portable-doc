// toTid writes a doc as a TiddlyWiki .tid tiddler: a header of title, tags, created and modified from
// meta and the type, a blank line, then wikitext: ! headings, '' // __ ~~ ^^ ,, and `code` marks,
// [[words|target]] links, [img[alt|src]] images, * and # lists, ; and : terms, | tables with |c and
// |h rows, ``` fences, <<< quotes, @@ callouts and --- dividers. Doc text goes through one escape, so
// { } < > [[ '' and the like in it stay text, and a line of only ``` cannot end a fence early.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTid } from './tid.js';
import { writer } from './writers/tid.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { tags: ['hiking', 'trail notes'], date: '2026-12-01', updated: '2026-12-05T11:30:00+01:00' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 4, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'figure', caption: 'Pack weights', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('!1 kg')]]] } },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}"\n```\ndone\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, a doc and an address link, an image, nested and definition lists, a captioned table, code, a quote, a callout and a divider writes the expected .tid', () => {
  assert.equal(
    toTid(GUIDE),
    [
      'title: Field guide\ntags: hiking [[trail notes]]\ncreated: 20261201000000000\nmodified: 20261205103000000\ntype: text/vnd.tiddlywiki',
      '!! Setup',
      "Bring ''water'', //cold// __under__ ~~old~~ `pd go`, x^^2^^ and H,,2,,O; see [[the trail|trail]], [[the wiki|https://example.com/wiki]] and bad.",
      '!!!! Packing',
      '[img[The map|https://example.com/map.png]]',
      '* Food\n*# bread\n*# cheese\n* Tent',
      '; Cairn\n: A pile of stones\n; Blaze\n: A painted mark',
      // A head cell's own ! is escaped, as TiddlyWiki would read it as a head cell.
      '|Pack weights|c\n|Item|Weight|h\n|Tent|2 kg|\n|Stove|&#33;1 kg|',
      // A line of only ``` gets a space before it: the fence ends only at the last line.
      '```sh\necho "{{x}}"\n ```\ndone\n```',
      '<<<\nLeave no trace.\n<<< The ranger',
      "@@.tc-warning\n''Warning — Storms''\n\nTurn back early\n@@",
      '---',
    ].join('\n\n') + '\n',
  );
  // render --format tid writes the same, and the registry writes the body alone.
  assert.equal(writer.format.write(GUIDE), toTid(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toTid(GUIDE).split('\n\n').slice(1).join('\n\n'));
  // No meta and no title: the header is the type alone; a date that is no date is left out.
  assert.equal(toTid({ meta: { date: 'soon', tags: ['one'] }, blocks: [] }), 'tags: one\ntype: text/vnd.tiddlywiki\n\n');
});

test('text holding { } < > [[ and other wikitext stays text, through the one escape', () => {
  const out = toTid([p(t("{{x}} <script>alert(1)</script> [[Page]] ''no'' //no// <<macro>> |cell| ~x \\define -- $$$ @@ WikiWord")), p(t('! not a heading')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }], { body: true });
  assert.equal(
    out,
    '&#123;&#123;x&#125;&#125; &#60;script&#62;alert(1)&#60;/script&#62; &#91;&#91;Page&#93;&#93; &#39;&#39;no&#39;&#39; &#47;&#47;no&#47;&#47; &#60;&#60;macro&#62;&#62; &#124;cell&#124; &#126;x &#92;define &#45;&#45; &#36;&#36;&#36; &#64;&#64; ~WikiWord\n\n' +
      '&#33; not a heading\n\n! a &#60;b&#62; &#123;c&#125;\n',
  );
  for (const ch of ['{', '}', '<', '>', '[[', "''"]) assert.ok(!out.includes(ch), `${ch} is escaped`);
  // A link's words are plain text in [[ ]]; words a [[ ]] cannot hold go in an <a>, escaped.
  assert.equal(toTid([p(t('a <b> {c}', link('https://example.com/a')))], { body: true }), '[[a <b> {c}|https://example.com/a]]\n');
  assert.equal(toTid([p(t('x]]|y', link('https://example.com/"q')))], { body: true }), '<a href="https://example.com/%22q">x&#93;&#93;&#124;y</a>\n');
  // A title and tags are header fields: one line each, a tag's own brackets dropped.
  assert.equal(toTid({ title: 'Two\nlines', meta: { tags: ['[[odd]] tag'] }, blocks: [] }), 'title: Two lines\ntags: [[odd tag]]\ntype: text/vnd.tiddlywiki\n\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toTid(structuredClone(GUIDE)), toTid(structuredClone(GUIDE)));
});

const HEAD = 'type: text/vnd.tiddlywiki\n\n';
const F = '```';

test('code, a displayed equation, a code tab or a diff holding a long run of line ends is written in linear time', () => {
  const run = '\n'.repeat(100_000);
  const one = (b) => underBudget(250, () => toTid([b]));
  assert.equal(one({ type: 'code', value: `${run}x` }), `${HEAD}${F}\n${run}x\n${F}\n`);
  assert.equal(one({ type: 'code', value: `x${run}y${run}` }), `${HEAD}${F}\nx${run}y\n${F}\n`);
  assert.equal(one({ type: 'equation', display: true, tex: `a${run}b` }), `${HEAD}${F}\na${run}b\n${F}\n`);
  assert.equal(one({ type: 'code-tabs', tabs: [{ label: 'L', value: `${run}x` }] }), `${HEAD}''L''\n\n${F}\n${run}x\n${F}\n`);
  assert.equal(one({ type: 'diff', diff: `${run}+x` }), `${HEAD}${F}diff\n${run}+x\n${F}\n`);
  assert.equal(one({ type: 'code', value: run }), HEAD);
});

test('code drops only its trailing \\n: a \\r, U+2028, U+2029 and a space stay as written before', () => {
  const code = (value) => toTid([{ type: 'code', value }]);
  assert.equal(code(''), HEAD);
  assert.equal(code('\n'), HEAD);
  assert.equal(code('x\n\n'), `${HEAD}${F}\nx\n${F}\n`);
  assert.equal(code('x\r\n'), `${HEAD}${F}\nx\r\n${F}\n`);
  assert.equal(code('x\n\r'), `${HEAD}${F}\nx\n\r\n${F}\n`);
  assert.equal(code('x\u2028\u2029\n'), `${HEAD}${F}\nx\u2028\u2029\n${F}\n`);
  assert.equal(code('x \n'), `${HEAD}${F}\nx \n${F}\n`);
  assert.equal(code('\nx\n'), `${HEAD}${F}\n\nx\n${F}\n`);
});
