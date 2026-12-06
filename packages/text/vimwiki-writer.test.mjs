// toVimwiki writes a doc as a VimWiki page: %title, %date and :tag: lines, = headings =, *bold* _italic_
// ~~strike~~ ^sup^ ,,sub,, `code`, [[address|words]], [[page|words]] and [[#Heading|words]] links,
// {{src|alt}} images, - and 1. lists nested by indent with [ ] and [X] boxes, term:: definition, | rows
// with a |---| line under the head, {{{lang code}}}, quotes and callouts as indented lines and ----.
// Doc text goes through one escape, so VimWiki markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromVimwiki } from './vimwiki-import.js';
import { keeps, toVimwiki, writer } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const to = (href) => [{ type: 'link', href }];

const GUIDE = {
  title: 'Field guide',
  meta: { date: '2026-12-06', tags: ['hiking', 'gear list'] },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('old', ['strike']), t(', '), t('2', ['sup']), t(', '), t('x', ['sub']), t(' and '), t('pd go', ['code']), t('; see '), t('the trail', to('https://example.com/trail')), t(', '), t('camp', to('./camp.json')), t(', '), t('packing', to('#packing')), t(' and the rules[1].')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: false }, { content: [t('Plan')], checked: true }] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 | 2 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'tip', title: 'Maps', content: [t('Carry two')] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Posted at the gate.' }] },
  ],
};

const EXPECTED = `%title Field guide
%date 2026-12-06
:hiking:gear-list:

= Setup =

Bring *water*, _cold_, ~~old~~, ^2^, ,,x,, and \`pd go\`; see [[https://example.com/trail|the trail]], [[camp|camp]], [[#Packing|packing]] and the rules[1].

{{maps/ridge.png|The ridge}}

== Packing ==

- Food
  1. bread
  2. cheese
- Tent

- [ ] Pack
- [X] Plan

Cairn:: A pile of stones

=== Weights ===

| Item | Weight |
|---|---|
| Tent | 2 kg |
| Stove | 1 {{{|}}} 2 kg |

{{{sh
echo "{x}"
}}}

    Leave no trace.
    — The ranger

    *Success — Maps*
    Carry two

----

[1] Posted at the gate.
`;

test('a doc with meta, headings, every mark, each link kind, an image, nested and task lists, a definition, a table, code, a quote, a tip callout and a divider writes the expected VimWiki', () => {
  assert.equal(toVimwiki(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toVimwiki(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and VimWiki markup in doc text stay text: each run in a `code` span, in every place doc text goes', () => {
  const odd = 'a {b} <c> *d* _e_ ~~f~~ [[g]] {{h}} ^i^ $j$ x::y | k';
  const escaped = 'a `{`b`}` `<`c`>` `*`d`*` `_`e`_` `~~`f`~~` `[[`g`]]` `{{`h`}}` `^`i`^` `$`j`$` x`::`y `|` k';
  const safe = 'a {b} <c>';
  const out = toVimwiki({
    title: odd,
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(safe, to('https://example.com/x'))), p(t(odd, to('https://example.com/y'))), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: safe }, { type: 'image', src: 'b.png', alt: '<c>' }, { type: 'table', head: [[t(odd)]], rows: [[[t('{x}')]]] }],
  });
  for (const place of [`%title ${escaped}\n`, `= ${escaped} =`, `\n${escaped}\n`, `*${escaped}*`, '[[https://example.com/x|a `{`b`}` `<`c`>`]]', `${escaped} ([[https://example.com/y]])`, `    *Info — ${escaped}*`, '{{a.png}}\na `{`b`}` `<`c`>`\n', '{{b.png|`<`c`>`}}', `| ${escaped.replace('`|`', '{{{|}}}')} |`, '| `{`x`}` |']) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // Outside the code spans no { } < > is left but the format's own {{ }} round an image and {{{|}}} in a cell.
  assert.doesNotMatch(out.replace(/`[^`]*`/g, '').replace(/\{\{a\.png\}\}|\{\{b\.png\||\}\}$|\{\{\{\|\}\}\}/gm, ''), /[{}<>]/);
  // Read back by VimWiki's reader, the words are there as written, never a mark, link or image.
  const back = fromVimwiki(toVimwiki([p(t(odd))])).doc.blocks;
  assert.equal(back.length, 1);
  assert.equal(back[0].content.map((n) => n.value).join(''), odd);
  assert.ok(back[0].content.every((n) => n.type === 'text' || n.type === 'code'));
  // A line that would open a list, a heading, a setting, a tag line, a step or a definition stays a line of words.
  assert.equal(
    toVimwiki([p(t('- not a list')), p(t('= not a heading =')), p(t('%title no')), p(t(':no:tag:')), p(t('1. not a step')), p(t('term:: no'))]),
    '`-` not a list\n\n`=` not a heading =\n\n`%`title no\n\n`:`no:tag:\n\n`1.` not a step\n\nterm`::` no\n',
  );
  // A * or _ inside a word marks nothing and stays bare; code holding }}} is written as escaped lines.
  assert.equal(toVimwiki([p(t('snake_case 2*3'))]), 'snake_case 2*3\n');
  assert.equal(toVimwiki([{ type: 'code', value: 'a }}} b' }]), 'a `}}}` b\n');
});

test('the registry row writes the body without %title or tags; keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /^%title|^:hiking:/m);
  assert.match(output, /^= Setup =$/m);
  assert.deepEqual(Object.keys(keeps), ['VimWiki']);
  assert.equal(writer.format.name, 'vimwiki');
  assert.equal(toVimwiki([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }]), '');
  // Six levels, each closed by its own run; a heading inside an item is its words in bold.
  assert.equal(toVimwiki([h(6, 'Deep')]), '====== Deep ======\n');
  assert.equal(toVimwiki([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '- One\n  *Inner*\n');
});
