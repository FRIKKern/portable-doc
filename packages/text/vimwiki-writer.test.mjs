// toVimwiki writes a doc as a VimWiki page: %title, %date and a :tag: line, = headings = with matching
// closers, *bold* _italic_ ~~strike~~ `code`, [[address|words]] links, [[slug|words]] for other docs,
// [[#anchor]], {{src|alt}} images, - and 1. lists nested by indent with [ ] and [X] boxes, term:: definition,
// | rows with a |---| line, {{{lang code, quotes and callouts four spaces in and ---- for a divider. Doc
// text goes through one escape, so VimWiki markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { keeps, toVimwiki, writer } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const a = (href) => [{ type: 'link', href }];

const GUIDE = {
  title: 'Field guide',
  meta: { date: '2026-12-06', tags: ['hiking', 'trail notes'] },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('old', ['strike']), t(' and '), t('pd go', ['code']), t('.')),
    p(t('See '), t('the trail', a('https://example.com/trail')), t(', '), t('the rules', a('./rules.json')), t(', '), t('camp', a('./sites/camp.json#water')), t(' and '), t('packing', a('#packing')), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: false }, { content: [t('Map')], checked: true }] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(6, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'tip', title: 'Maps', content: [t('Carry two')] },
    { type: 'divider' },
  ],
};

const EXPECTED = `%title Field guide
%date 2026-12-06
:hiking:trail-notes:

= Setup =

Bring *water*, _cold_, ~~old~~ and \`pd go\`.

See [[https://example.com/trail|the trail]], [[rules|the rules]], [[sites/camp#water|camp]] and [[#packing]].

{{maps/ridge.png|The ridge}}

== Packing ==

- Food
  1. bread
  2. cheese
- Tent

- [ ] Pack
- [X] Map

Cairn:: A pile of stones

====== Weights ======

| Item | Weight |
|---|---|
| Tent | 2 kg |
| Stove | 1 kg |

{{{sh
echo "{x}"
}}}

    Leave no trace.

    — The ranger

    *Success — Maps*

    Carry two

----
`;

test('a doc with meta, headings, every mark, each link kind, an image, lists with tasks, a definition list, a table, code, a quote, a tip callout and a divider writes the expected VimWiki', () => {
  assert.equal(toVimwiki(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toVimwiki(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and VimWiki markup in doc text stay text: each run in `code`, in every place doc text goes', () => {
  const odd = 'a {b} <c> *d* [[e]] _f_ ~~g~~ | h';
  const out = toVimwiki({
    title: odd,
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, a('https://example.com/x'))), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  const c = (s) => `\`${s}\``;
  const escaped = `a ${c('{')}b${c('}')} ${c('<')}c${c('>')} ${c('*')}d${c('*')} ${c('[[')}e${c(']]')} ${c('_')}f${c('_')} ${c('~~')}g${c('~~')} ${c('|')} h`;
  for (const place of [`%title ${escaped}\n`, `= ${escaped} =`, `\n${escaped}\n`, `*${escaped}*`, `${escaped} [[https://example.com/x]]`, `*Info — ${escaped}*`, `{{a.png}}\n${escaped}`, `| ${escaped} |\n|---|\n| ${escaped} |`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // With each `code` run read back, the doc's text is there as written; outside them no { } < > is left.
  assert.ok(out.replace(/`([^`]*)`/g, '$1').includes(odd), out);
  assert.doesNotMatch(out.replace(/`[^`]*`/g, '').replace(/\{\{a\.png\}\}/, ''), /[{}<>]/);
  // A backtick, which VimWiki cannot write outside code, is its look-alike, so no code run opens.
  assert.equal(toVimwiki([p(t('a `b` c'))]), 'a \uff40b\uff40 c\n');
  // A line that would open a heading, a list, a setting or a tag stays a line of words.
  assert.equal(toVimwiki([p(t('= not a heading =')), p(t('- not a list')), p(t('1. not a step')), p(t('%title not one')), p(t(':not:a:tag:')), p(t('term:: not one'))]), `${c('=')} not a heading =\n\n${c('-')} not a list\n\n${c('1.')} not a step\n\n${c('%')}title not one\n\n${c(':')}not:a:tag:\n\nterm${c('::')} not one\n`);
  // In code the source is as written, but for a line that would close the block.
  assert.equal(toVimwiki([{ type: 'code', lang: 'html', value: '<p>{x}</p>\n}}}' }]), '{{{html\n<p>{x}</p>\n}} }\n}}}\n');
});

test('the registry row writes the body alone; keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /^%(?:title|date)\b|^:hiking:/m);
  assert.match(output, /^= Setup =$/m);
  assert.deepEqual(Object.keys(keeps), ['VimWiki']);
  assert.equal(writer.format.name, 'vimwiki');
  assert.equal(toVimwiki([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }, p()]), '');
  // Levels past six stay at ======; a heading inside an item is its words in bold.
  assert.equal(toVimwiki([h(7, 'Deep')]), '====== Deep ======\n');
  assert.equal(toVimwiki([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '- One\n  *Inner*\n');
});

test('code holding a long run of blank lines, and a tag holding a long run of hyphens, are written in linear time', () => {
  // 100,000 newlines between two lines of code: cutting the last newlines with /\n+$/ tried each one as a start.
  const value = `first${'\n'.repeat(100_000)}last\n\n`;
  assert.equal(underBudget(250, () => toVimwiki([{ type: 'code', value }])), `{{{\nfirst${'\n'.repeat(100_000)}last\n}}}\n`);
  // 100,000 hyphens inside a tag: cutting its first and last hyphens with /^-+|-+$/g tried each one as a start.
  const tag = `--a${'-'.repeat(100_000)}b--`;
  assert.equal(underBudget(250, () => toVimwiki({ title: 'Tags', meta: { tags: [tag, 'x'] }, blocks: [] })), `%title Tags\n:a${'-'.repeat(100_000)}b:x:\n`);
});
