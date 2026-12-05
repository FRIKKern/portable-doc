// SPDX-License-Identifier: Apache-2.0
// render --format djot: the Djot writer (djot.js) pins its form, its one escape, and its writer
// file's row (writers/djot.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toDjot, writer } from './writers/djot.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });

const DOC = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Getting started')] },
    { type: 'heading', level: 3, id: 'gear', content: [t('What to pack')] },
    p(t('Read '), t('this', 'strong'), t(', '), t('then', 'em'), t(' run '), t('npm test', 'code'), t(', skip '), t('that', 'strike'), t(', mark '), t('this', 'highlight'), t(', H'), t('2', 'sub'), t('O and x'), t('2', 'sup'), t(', see '), t('the site', { type: 'link', href: 'https://example.com/docs' }), t(' and a note[1].')),
    { type: 'figure', caption: 'The map', child: { type: 'image', src: 'images/map.png', alt: 'A map of the park' } },
    { type: 'figure', caption: 'Opening hours', child: { type: 'table', head: ['Day', 'Hours'], rows: [['Monday', '9–5'], ['Sunday', 'closed']] } },
    { type: 'code', lang: 'js', value: 'console.log(1);\n' },
    { type: 'callout', tone: 'warning', title: 'Ice', content: [t('Paths freeze at night.')] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The rangers' },
    { type: 'list', ordered: true, items: [{ content: [t('Pack')], children: [{ type: 'list', items: ['Water', 'Map'] }] }, 'Walk'] },
    { type: 'list', task: true, items: [{ content: [t('Boots')], checked: true }, { content: [t('Hat')] }] },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'equation', tex: 'v' },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Seen at dawn.' }] },
    p(t('The end.')),
  ],
};

const EXPECTED = `# Field guide

{#getting-started}
## Getting started

{#gear}
### What to pack

Read *this*, _then_ run \`npm test\`, skip {-that-}, mark {=this=}, H~2~O and x^2^, see [the site](https://example.com/docs) and a note[^1].

![A map of the park](images/map.png)

_The map_

| Day | Hours |
|---|---|
| Monday | 9–5 |
| Sunday | closed |

^ Opening hours

\`\`\`js
console.log(1);
\`\`\`

::: Warning
*Warning — Ice*

Paths freeze at night.
:::

> Leave no trace.
> — The rangers

1. Pack

   - Water
   - Map

2. Walk

- [x] Boots
- [ ] Hat

$$\`E = mc^2\`

$\`v\`

***

The end.

[^1]: Seen at dawn.
`;

test('a doc writes the expected Djot: headings, marks, a link, an image, a captioned table, code, a callout, a quote, nested and task lists, math and a footnote at the end', () => {
  assert.equal(toDjot(DOC), EXPECTED);
});

test("a heading's {#anchor} line is written only where Djot's own id differs", () => {
  const h = (level, value, id) => ({ type: 'heading', level, content: [t(value)], ...(id ? { id } : {}) });
  assert.equal(toDjot([h(2, 'Setup'), h(2, 'Notes'), h(2, 'notes')]), '{#setup}\n## Setup\n\n{#notes}\n## Notes\n\n{#notes-2}\n## notes\n');
  assert.equal(toDjot([h(2, 'install'), h(2, 'Setup', 'Setup')]), '## install\n\n## Setup\n');
  // An id Djot could not hold as one is left out, never written as markup.
  assert.equal(toDjot([h(2, 'Setup', 'a} {b')]), '## Setup\n');
});

test('doc text holding _ * { } < > and other markup is escaped, so it stays text', () => {
  assert.equal(toDjot([p(t('_a_ *b* {c} <d> `e` [f](g) ^h^ ~i~ | j -- k $`l` {=m=} {#n}'))]), '\\_a\\_ \\*b\\* \\{c\\} \\<d\\> \\`e\\` \\[f\\](g) \\^h\\^ \\~i\\~ \\| j \\-- k \\$\\`l\\` \\{=m=\\} \\{#n\\}\n');
  assert.equal(toDjot([{ type: 'heading', level: 2, content: [t('{.x} <hr>')] }]), '## \\{.x\\} \\<hr\\>\n');
  // A line of text that would open a heading, a list, a definition, a quote or a div stays text.
  assert.equal(toDjot([p(t('# a\n- b\n: c\n2026. d\ne) f\n+ g\n> h\n::: i'))]), '\\# a\n\\- b\n\\: c\n2026\\. d\ne\\) f\n\\+ g\n\\> h\n\\::: i\n');
  // A caption and a code file name stay text too, and a link to an unsafe address is its words alone.
  assert.equal(toDjot([{ type: 'figure', caption: '<b>{x}</b>', child: { type: 'table', head: ['A'], rows: [['1']] } }]), '| A |\n|---|\n| 1 |\n\n^ \\<b\\>\\{x\\}\\</b\\>\n');
  assert.equal(toDjot([{ type: 'code', lang: 'js', filename: 'a"} b.js', value: 'x' }]), '{title="a\\"} b.js"}\n```js\nx\n```\n');
  assert.equal(toDjot([p(t('go', { type: 'link', href: 'javascript:alert(1)' }))]), 'go\n');
});

test('a callout in a callout gets the longer ::: fence', () => {
  const callout = (tone, words, body = []) => ({ type: 'callout', tone, content: [t(words)], slots: { body } });
  assert.equal(toDjot([callout('tip', 'Outer', [callout('danger', 'Inner')])]), ':::: Success\n*Success*\n\nOuter\n\n::: Danger\n*Danger*\n\nInner\n:::\n::::\n');
});

test('an empty doc writes nothing, and a doc writes the same text twice', () => {
  assert.equal(toDjot([]), '');
  assert.equal(toDjot([{ type: 'paragraph', content: [] }, { type: 'table', head: [], rows: [] }, { type: 'code', lang: '', value: '' }]), '');
  assert.equal(toDjot(DOC), toDjot(structuredClone(DOC)));
  assert.equal(toDjot(DOC), EXPECTED);
});

test('the writer file is render --format djot and the Djot registry writer, with its keeps', () => {
  assert.equal(writer.format.name, 'djot');
  assert.equal(writer.format.write(DOC), EXPECTED);
  assert.deepEqual(writer.registry.map((w) => [w.name, w.writes, w.write(DOC.blocks).output]), [['Djot', 'djot', toDjot(DOC.blocks)]]);
  assert.deepEqual(Object.keys(keeps), ['Djot']);
});
