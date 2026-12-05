import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORMATS } from '../cli/formats.js';
import { toDjot } from './writers/djot.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });

const DOC = {
  title: 'Field Guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Planting')] },
    { type: 'heading', level: 3, id: 'rows', content: [t('Row plan')] },
    para(t('bold', 'strong'), t(', '), t('lean', 'em'), t(', '), t('bright', 'highlight'), t(', '), t('soil()', 'code'), t(', '), t('weeds', 'strike'), t(', m'), t('2', 'sup'), t(' and H'), t('2', 'sub'), t('O in loam[1].')),
    para(t('beds', { type: 'link', href: 'https://example.com/beds' }), t(' and '), t('trap', { type: 'link', href: 'javascript:alert(1)' })),
    { type: 'image', src: 'img/beds.png', alt: 'Raised beds' },
    { type: 'list', items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]] },
    { type: 'list', task: true, items: [{ content: [t('Sow')], checked: true }, { content: [t('Water')], checked: false }] },
    { type: 'figure', caption: 'Rows per crop', child: { type: 'table', head: [[t('Crop')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea | vine')], []]] } },
    { type: 'code', lang: 'python', value: 'print("hi")' },
    { type: 'blockquote', content: [t('Dig deep.')], cite: 'Old saying' },
    { type: 'callout', tone: 'warn', title: 'Frost', content: [t('Cover the beds.')], slots: { body: [para(t('Fleece will do.')), { type: 'callout', tone: 'tip', content: [t('Inner')] }] } },
    para(t('Speed '), { type: 'code', value: 'a`b' }),
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Loam holds water.' }] },
  ],
};

const WANT = `*Field Guide*

## Planting

{#rows}
### Row plan

*bold*, _lean_, {=bright=}, \`soil()\`, {-weeds-}, m^2^ and H~2~O in loam[^1].

[beds](https://example.com/beds) and trap

![Raised beds](img/beds.png)

- Dig

  1. Turn
  2. Rake

- Plant

- [x] Sow
- [ ] Water

| Crop | Rows |
|---|---|
| Bean | 4 |
| Pea \\| vine |  |

^ Rows per crop

\`\`\` python
print("hi")
\`\`\`

> Dig deep.
>
> — Old saying

:::: warning
*Frost*

Cover the beds.

Fleece will do.

::: success
Inner
:::
::::

Speed \`\`a\`b\`\`

$$\`E = mc^2\`

***

[^1]: Loam holds water.
`;

test('a doc writes as Djot: headings, marks, links, an image, a nested list, a checklist, a captioned table, code, a quote, callouts, math and footnotes', () => {
  assert.equal(toDjot(DOC), WANT);
  // render --format djot and MCP render write it through the one writer file.
  assert.equal(FORMATS.find((f) => f.name === 'djot').write(DOC), WANT);
  assert.equal(toDjot(DOC), toDjot(DOC), 'two runs give the same bytes');
});

test('doc text Djot reads as markup stays text: _ * { } < > and the rest escaped, line starts guarded', () => {
  const out = toDjot([
    para(t('a_b *c* {=x=} {.cls} <https://x.test> `z` [w](u) ^s^ ~t~ :smile: | $`m`')),
    para(t('- not a list')),
    para(t('1. not a list either')),
    para(t('# not a heading')),
    para(t('::: warning')),
    para(t('no note[7] here')),
  ]);
  assert.equal(
    out,
    [
      'a\\_b \\*c\\* \\{=x=\\} \\{.cls\\} \\<https://x.test\\> \\`z\\` \\[w\\](u) \\^s\\^ \\~t\\~ \\:smile: \\| \\$\\`m\\`',
      '\\- not a list',
      '1\\. not a list either',
      '\\# not a heading',
      '\\::: warning',
      'no note\\[7\\] here',
    ].join('\n\n') + '\n',
  );
  // No { } < > of the doc's is left bare, so none opens an attribute, a span or an autolink.
  assert.doesNotMatch(out, /(?<!\\)[{}<>]/);
});

test('a block with no Djot form keeps its words; an empty doc writes nothing', () => {
  assert.equal(toDjot([]), '');
  assert.equal(toDjot([para()]), '');
  assert.match(toDjot([{ type: 'stat', label: 'Yield', value: '12 kg' }]), /Yield/);
});
