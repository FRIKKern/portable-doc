// toNorg writes a doc as a Neorg note: an @document.meta block, * to ****** headings, *bold* /italic/
// _underline_ -strike- `code` ^sup^ ,sub,, {address}[words], {:slug:}[words] and {# heading}[words]
// links, .image src, - and ~ lists nested by repeat with ( ) and (x) tasks, > quotes, $ definitions,
// @code, @math and @table, callouts as quotes with the tone in bold, ^ footnotes and ___ for a divider.
// Doc text goes through one escape, so Neorg markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { keeps, toNorg, writer } from './writers/norg.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const a = (href) => [{ type: 'link', href }];

const GUIDE = {
  title: 'Field guide',
  meta: { description: 'Notes for the ridge walk', author: 'Ada Example', tags: ['hiking', 'trail notes'], date: '2026-12-06' },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('new', ['underline']), t(', '), t('old', ['strike']), t(', '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O[1].')),
    p(t('See '), t('the trail', a('https://example.com/trail')), t(', '), t('the rules', a('./rules.json')), t(', '), t('camp', a('./sites/camp.json#water')), t(' and '), t('packing', a('#packing')), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', task: true, items: [{ content: [t('Pack')], checked: false }, { content: [t('Map')], checked: true }] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Gear'),
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n' },
    { type: 'equation', display: true, tex: 'E = mc^2' },
    { type: 'callout', tone: 'warning', content: [t('Storms come fast')] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Or tea.' }] },
  ],
};

const EXPECTED = `@document.meta
title: Field guide
description: Notes for the ridge walk
authors: Ada Example
categories: [
  hiking
  trail notes
]
created: 2026-12-06
version: 1.1.1
@end

* Setup

Bring *water*, /cold/, _new_, -old-, \`pd go\`, x:^2^ and H,2,O{^ 1}.

See {https://example.com/trail}[the trail], {:rules:}[the rules], {:sites/camp:# water}[camp] and {# packing}[packing].

.image maps/ridge.png
The ridge

** Packing

- Food
~~ bread
~~ cheese
- Tent

- ( ) Pack
- (x) Map

> Leave no trace.
> — The ranger

$ Cairn
A pile of stones

*** Gear

@code sh
echo "{x}"
@end

@math
E = mc^2
@end

> *Warning*
> Storms come fast

@table
Item | Weight
-
Tent | 2 kg
Stove | 1 kg
@end

___

^ 1
Or tea.
`;

test('a doc with meta, three heading levels, every mark, each link kind, an image, nested lists with tasks, a quote, a definition, code, math, a warning callout, a table, a divider and a footnote writes the expected Neorg', () => {
  assert.equal(toNorg(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toNorg(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and Neorg markup in doc text stay text: a \\ before each, in every place doc text goes', () => {
  const odd = 'a {b} <c> *d* /e/ [f] | g';
  const escaped = 'a \\{b\\} \\<c\\> \\*d\\* \\/e\\/ \\[f\\] \\| g';
  const out = toNorg({
    title: odd,
    meta: { tags: [odd] },
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, a('https://example.com/x'))), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  for (const place of ['title: a \\{b\\} \\<c\\> *d* /e/ \\[f\\] \\| g\n', `\n  a \\{b\\} \\<c\\> *d* /e/ \\[f\\] \\| g\n]`, `* ${escaped}\n`, `\n${escaped}\n`, `*${escaped}*`, `{https://example.com/x}[${escaped}]`, `> *Info — ${escaped}*\n> ${escaped}`, `.image a.png\n${escaped}`, `@table\n${escaped}\n-\n${escaped}\n@end`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // With each \ read back, the doc's text is there as written; no { } < > is left without one but the link's braces and the quote marks.
  assert.ok(out.replace(/\\(.)/g, '$1').includes(odd), out);
  assert.doesNotMatch(out.replace(/\\./g, '').replace(/\{https:\/\/example\.com\/x\}/, '').replace(/^>+ /gm, ''), /[{}<>]/);
  // A line that would open a heading, a list, a quote, a tag or a rule stays a line of words; marks between letters stay as written.
  assert.equal(toNorg([p(t('* not a heading')), p(t('- not a list')), p(t('> not a quote')), p(t('@end')), p(t('___')), p(t('a, b - c co-op and/or snake_case'))]), '\\* not a heading\n\n\\- not a list\n\n\\> not a quote\n\n\\@end\n\n\\_\\_\\_\n\na, b - c co-op and/or snake_case\n');
  // In code the source is as written, but for a line that would end the block.
  assert.equal(toNorg([{ type: 'code', lang: 'html', value: '<p>{x}</p>\n@end' }]), '@code html\n<p>{x}</p>\n\\@end\n@end\n');
  // A backtick in code: the free-form `| |` mark.
  assert.equal(toNorg([p(t('a `b` c', ['code']))]), '`|a `b` c|`\n');
});

test('the registry row writes the body alone; keeps hold this one writer; empty blocks write nothing; levels and nesting', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /@document\.meta/);
  assert.match(output, /^\* Setup$/m);
  assert.deepEqual(Object.keys(keeps), ['Neorg']);
  assert.equal(writer.format.name, 'norg');
  assert.equal(writer.format.ending, 'norg');
  assert.equal(toNorg([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }, p()]), '');
  // Levels past six stay at ******; a heading inside an item is its words in bold.
  assert.equal(toNorg([h(7, 'Deep')]), '****** Deep\n');
  assert.equal(toNorg([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '- One\n*Inner*\n');
  // Lists nest by repeating their mark, three deep; a list after a paragraph starts again at one.
  const deep = { type: 'list', items: [{ content: [t('A')], children: [{ type: 'list', items: [{ content: [t('B')], children: [{ type: 'list', ordered: true, items: [[t('C')]] }] }] }] }] };
  assert.equal(toNorg([deep, p(t('x')), { type: 'list', items: [[t('D')]] }]), '- A\n-- B\n~~~ C\n\nx\n\n- D\n');
  // A quote inside a callout is one > deeper.
  assert.equal(toNorg([{ type: 'callout', tone: 'tip', content: [t('Outer')], slots: { body: [{ type: 'blockquote', content: [t('Inner')] }] } }]), '> *Success*\n> Outer\n>> Inner\n');
  // Authors as a list are a meta array.
  assert.match(toNorg({ meta: { author: ['Ada', 'Bo'] }, blocks: [p(t('x'))] }), /^authors: \[\n {2}Ada\n {2}Bo\n\]$/m);
});

test('code, a code tab, a diff or a displayed equation holding a long run of line ends is written in linear time', () => {
  // 100,000 newlines between two lines: cutting the last newlines with /\n+$/ tried each one as a start.
  const run = '\n'.repeat(100_000);
  assert.equal(underBudget(250, () => toNorg([{ type: 'code', value: `first${run}last\n\n` }])), `@code\nfirst${run}last\n@end\n`);
  assert.equal(underBudget(250, () => toNorg([{ type: 'code-tabs', tabs: [{ label: 'A', value: `x${run}y\n` }] }])), `*A*\n\n@code\nx${run}y\n@end\n`);
  assert.equal(underBudget(250, () => toNorg([{ type: 'diff', file: 'f.js', diff: `-a${run}+b\n` }])), `f.js\n\n@code diff\n-a${run}+b\n@end\n`);
  assert.equal(underBudget(250, () => toNorg([{ type: 'equation', display: true, tex: `a${run}b` }])), `@math\na${run}b\n@end\n`);
  // Only a source's last \n are cut, as before: \r, U+2028 and U+2029 stay, and a source of line ends alone writes nothing.
  assert.equal(toNorg([{ type: 'code', value: 'a\r\n\r\n' }]), '@code\na\r\n\r\n@end\n');
  assert.equal(toNorg([{ type: 'code', value: 'a\u2028\u2029\n' }]), '@code\na\u2028\u2029\n@end\n');
  assert.equal(toNorg([{ type: 'code', value: run }]), '');
  assert.equal(toNorg([{ type: 'code', value: '' }]), '');
});

test('a modifier that ends a text run is escaped, as the mark or words after it decide whether it opens: the run reads back as written', async () => {
  const { fromNorg } = await import('./norg-import.js');
  const back = (content) => fromNorg(toNorg([p(...content)])).doc.blocks[0].content;
  // A ` before a bold run opened code that ran to the next `, swallowing the bold and the words.
  assert.equal(toNorg([p(t('a `'), t('b', ['strong']), t(' c` d'))]), 'a \\`*b* c` d\n');
  assert.deepEqual(back([t('a `'), t('b', ['strong']), t(' c` d')]), [t('a `'), { type: 'strong', children: [t('b')] }, t(' c` d')]);
  assert.deepEqual(back([t('a `'), t('b', ['em']), t(' c` d')]), [t('a `'), { type: 'em', children: [t('b')] }, t(' c` d')]);
  // Inside a bold run too: its last ` was left bare and opened code past the run's end.
  assert.equal(toNorg([p(t('x '), t('{``', ['strong']), t('!`)'))]), 'x *\\{\\`\\`*\\!\\`)\n');
  assert.deepEqual(back([t('x '), t('{``', ['strong']), t('!`)')]), [t('x '), { type: 'strong', children: [t('{``')] }, t('!`)')]);
  // A run's last ^ escapes the same way; one before a space inside a run is still written bare.
  assert.equal(toNorg([p(t('a ^'), t('b', ['em']), t(' c^ d'))]), 'a \\^/b/ c\\^ d\n');
  assert.equal(toNorg([p(t('a ^ b - c'))]), 'a ^ b - c\n');
});
