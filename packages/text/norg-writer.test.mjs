// toNorg writes a doc as a Neorg note for Neovim: an @document.meta block, * to ****** headings,
// *bold* /italic/ _underline_ -strike- `code` ^sup^ ,sub, marks, {address}[words], {:doc:}[words] and
// {# anchor}[words] links, .image lines, - and ~ lists nested by repeat with ( ) and (x) boxes, > quotes,
// $ definitions, @code and @math blocks, a callout as a quote led by its tone in bold, ^ footnotes and
// ___ for a divider. Doc text goes through one escape, so Norg markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toNorg, writer } from './writers/norg.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const a = (href) => [{ type: 'link', href }];

const GUIDE = {
  title: 'Field guide',
  meta: { description: 'Walks for a day', author: ['Ana', 'Bo'], tags: ['hiking'], date: '2026-12-06' },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('dry', ['underline']), t(', '), t('old', ['strike']), t(', '), t('pd go', ['code']), t(', '), t('low', ['sub']), t(' and '), t('high', ['sup']), t(' as the rules[1] say.')),
    p(t('See '), t('the trail', a('https://example.com/trail')), t(', '), t('the map', a('./camp-map.json')), t(' and '), t('packing', a('#packing')), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Pegs')], checked: true }, { content: [t('Rope')], checked: false }] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n@end\n' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Posted at the gate.' }] },
  ],
};

const EXPECTED = `@document.meta
title: Field guide
description: Walks for a day
authors: [
  Ana
  Bo
]
categories: hiking
created: 2026-12-06
version: 1.1.1
@end

* Setup

Bring *water*, /cold/, _dry_, -old-, \`pd go\`, ,low, and ^high^ as the rules{^ 1} say.

See {https://example.com/trail}[the trail], {:camp-map:}[the map] and {# packing}[packing].

.image maps/ridge.png

The ridge

** Packing

- Food
~~ bread
~~ cheese
- Tent

- (x) Pegs
- ( ) Rope

$ Cairn
A pile of stones

*** Weights

> Leave no trace.
> — The ranger

@code sh
echo "{x}"
\\@end
@end

@math
E = mc^2
@end

> *Warning — Storms*
> Turn back early

___

^ 1
Posted at the gate.
`;

test('a doc with meta, headings, every mark, each link kind, an image, lists, tasks, a quote, a definition, code, math, a callout, a footnote and a divider writes the expected Norg', () => {
  assert.equal(toNorg(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toNorg(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and Norg markup in doc text stay text: each escaped with \\ in every place doc text goes', () => {
  const odd = 'a {b} <c> *d* /e/ [f] |g| -h';
  const escaped = 'a \\{b\\} \\<c\\> \\*d* \\/e/ \\[f\\] \\|g\\| \\-h';
  const out = toNorg({
    title: odd,
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, a('https://example.com/x'))), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'list', items: [[t(odd)]] }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  for (const place of [`title: ${escaped}\n`, `* ${escaped}\n`, `\n${escaped}\n`, `*${escaped}*`, `{https://example.com/x}[${escaped}]`, `> *Info — ${escaped}*`, `- ${escaped}\n`, `@table\n${escaped}\n-\n${escaped}\n@end`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // Every { } < > | in the output is escaped, but for the writer's own link and quote marks.
  assert.doesNotMatch(out.replace(/\\./g, '').replace(/\{https:\/\/example\.com\/x\}\[/g, '').replace(/^>+ /gm, ''), /[<>{}|]/);
  // A line that would open a heading, list, quote, tag or definition stays a line of words; a word's own - and , do not.
  assert.equal(toNorg([p(t('* no heading')), p(t('- no list')), p(t('> no quote')), p(t('@code no tag')), p(t('$ no term')), p(t('well-known, 1,000 and https://example.com/a_b//c'))]), '\\* no heading\n\n\\- no list\n\n\\> no quote\n\n\\@code no tag\n\n\\$ no term\n\nwell-known, 1,000 and https://example.com/a_b//c\n');
});

test('the registry row writes the body without the meta block; keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /@document\.meta|version:/);
  assert.match(output, /^\* Setup$/m);
  assert.deepEqual(Object.keys(keeps), ['Norg']);
  assert.equal(writer.format.name, 'norg');
  assert.equal(toNorg([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }]), '');
  // Levels past six stay at ******; a heading inside an item is its words in bold; quotes nest by repeat.
  assert.equal(toNorg([h(7, 'Deep')]), '****** Deep\n');
  assert.equal(toNorg([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '- One\n*Inner*\n');
  assert.equal(toNorg([{ type: 'callout', tone: 'info', content: [t('Out')], slots: { body: [{ type: 'blockquote', content: [t('In')] }] } }]), '> *Info*\n> Out\n>> In\n');
  // A table with spanning cells keeps its words as a paragraph, as keeps declares.
  assert.match(keeps.Norg.spans.unread, /no merged cells/);
});
