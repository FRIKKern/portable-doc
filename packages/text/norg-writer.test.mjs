// SPDX-License-Identifier: Apache-2.0
// render --format norg: the Norg writer (norg.js) pins its note form, its one escape, and its
// writer file's row (writers/norg.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toNorg, writer } from './writers/norg.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });

const DOC = {
  title: 'Field guide',
  meta: { description: 'A short guide.', author: ['Ada Lovelace', 'Kari Nordmann'], tags: ['hiking', 'maps'], date: '2026-03-01' },
  blocks: [
    h(1, 'Getting started'),
    h(2, 'Gear'),
    h(3, 'Boots'),
    p(t('Read '), t('this', 'strong'), t(', '), t('then', 'em'), t(' '), t('mark', 'underline'), t(' and skip '), t('that', 'strike'), t(', run '), t('npm test', 'code'), t(', '), t('x'), t('2', 'sup'), t(' and H'), t('2', 'sub'), t('O.')),
    p(t('See '), t('the site', { type: 'link', href: 'https://example.com/docs' }), t(', '), t('the map', { type: 'link', href: './map.json' }), t(' and '), t('gear', { type: 'link', href: '#gear' }), t(', a note[1].')),
    { type: 'image', src: 'images/map.png', alt: 'A map of the park' },
    { type: 'list', items: [{ content: [t('Pack')], children: [{ type: 'list', task: true, items: [{ content: [t('Water')], checked: true }, { content: [t('Map')], checked: false }] }] }, 'Walk'] },
    { type: 'list', ordered: true, items: ['First', 'Second'] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The rangers' },
    { type: 'list', items: [{ content: [t('Cairn', 'strong')], children: [p(t('A pile of stones.'))] }] },
    { type: 'code', lang: 'js', filename: 'app.js', value: 'console.log(1);\n' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'callout', tone: 'warning', content: [t('Bring a coat.')] },
    { type: 'divider' },
    { type: 'table', head: ['Day', 'Hours'], rows: [['Monday', '9–5'], ['Sunday', 'closed']] },
    { type: 'footnote', notes: [{ text: 'Seen at dawn.' }] },
  ],
};

const EXPECTED = `@document.meta
title: Field guide
description: A short guide.
authors: [
  Ada Lovelace
  Kari Nordmann
]
categories: [
  hiking
  maps
]
created: 2026-03-01
version: 1.1.1
@end

* Getting started

** Gear

*** Boots

Read *this*, /then/ _mark_ and skip -that-, run \`npm test\`, x^2^ and H,2,O.

See {https://example.com/docs}[the site], {:./map:}[the map] and {# gear}[gear], a note{^ 1}.

.image images/map.png

A map of the park

- Pack
-- (x) Water
-- ( ) Map
- Walk

~ First
~ Second

> Leave no trace.
> — The rangers

$ Cairn
A pile of stones.

*app.js*
@code js
console.log(1);
@end

@math
E = mc^2
@end

> *Warning*
> Bring a coat.

___

@table
Day | Hours
-
Monday | 9–5
Sunday | closed
@end

^ 1
Seen at dawn.
`;

test('a doc with meta, headings, every mark, each link kind, lists, a quote, a term, code, math, a callout, a table and a footnote writes the expected Norg', () => {
  assert.equal(toNorg(DOC), EXPECTED);
});

test('the same doc writes the same text twice', () => {
  assert.equal(toNorg(structuredClone(DOC)), toNorg(structuredClone(DOC)));
});

test('a heading deeper than six is written at six', () => {
  assert.equal(toNorg([h(8, 'Deep')]), '****** Deep\n');
});

test('{ } < > and Norg marks in doc text stay text', () => {
  const out = toNorg({ title: 'T', blocks: [p(t('a {b} [c] <d> *e* /f/ _g_ -h- `i` ^j^ ,k, \\ |l|')), p(t('* not a heading')), p(t('- not an item')), p(t('> not a quote')), p(t('@code js')), p(t('<script>alert(1)</script>'))] });
  const body = out.split('@end\n\n')[1];
  assert.equal(body, [
    'a \\{b\\} \\[c\\] \\<d\\> \\*e* \\/f/ \\_g_ \\-h- \\`i` \\^j^ \\,k, \\\\ \\|l\\|',
    '\\* not a heading',
    '\\- not an item',
    '\\> not a quote',
    '\\@code js',
    '\\<script\\>alert(1)\\<\\/script\\>',
  ].join('\n\n') + '\n');
  // No line of doc text opens a block or a tag, and no { or < of it is left unescaped.
  for (const line of body.split('\n')) assert.ok(!/^(?:[*\->@~$^]+ |@\w)/.test(line), line);
  assert.ok(!/(?<!\\)[{<]/.test(body), body);
});

test('an @end line in code or math does not end its block early', () => {
  assert.equal(toNorg([{ type: 'code', lang: 'txt', value: 'a\n@end\nb' }]), '@code txt\na\n\\@end\nb\n@end\n');
});

test('an unsafe address keeps its words alone, an unsafe image its alt', () => {
  assert.equal(toNorg([p(t('click', { type: 'link', href: 'javascript:alert(1)' })), { type: 'image', src: 'javascript:x', alt: 'Alt' }]), 'click\n\nAlt\n');
});

test('a meta value cannot open a list, and a doc without meta writes no meta block', () => {
  assert.match(toNorg({ title: '[x] {y}', blocks: [] }), /^title: \\\[x\] \{y\}$/m);
  assert.equal(toNorg({ blocks: [p(t('Hi'))] }), 'Hi\n');
});

test('the writer file names its row and its keeps', () => {
  assert.equal(writer.format.name, 'norg');
  assert.equal(writer.format.ending, 'norg');
  assert.equal(writer.format.write(DOC), EXPECTED);
  assert.equal(writer.registry[0].write(DOC.blocks).output, EXPECTED.split('@end\n\n').slice(1).join('@end\n\n'));
  assert.ok(keeps.Norg.spans.unread);
});
