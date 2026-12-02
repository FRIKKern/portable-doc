// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext as a doc that passes validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { TEMPLATE_KEPT_AS_TEXT, fromWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (doc) => {
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const PAGE = `= Widget guide =
Intro with '''bold''', ''italic'' and '''''both'''''. See [[Setup|the setup page]].<ref>First note.</ref>
{{Infobox software
| name = Widget
| license = MIT
}}

== Install ==
=== On Linux ===
[[File:Flow.png|thumb|200px|The install flow]]

{| class="wikitable"
! Name !! Size
|-
| alpha || 1
|-
| style="color: red" | beta || 2
|-
| gamma || 3
|}

* Fetch
*# Unpack
*# Run<ref name="run">Run as admin.</ref>

<syntaxhighlight lang="python">
print("hi")
</syntaxhighlight>

== Notes ==
<references />

[[Category:Docs]]
`;

test('a page with headings, marks, a wikilink, a figure, a table, a nested list, refs, code, a template and a category imports as a valid doc', () => {
  const { doc, notices } = fromWikitext(PAGE);
  valid(doc);
  assert.equal(doc.title, 'Widget guide');
  assert.deepEqual(doc.meta, { tags: ['Docs'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Widget guide')] },
    {
      type: 'paragraph',
      content: [
        t('Intro with '),
        { type: 'strong', children: [t('bold')] },
        t(', '),
        { type: 'em', children: [t('italic')] },
        t(' and '),
        { type: 'strong', children: [{ type: 'em', children: [t('both')] }] },
        t('. See '),
        { type: 'wikilink', target: 'Setup', children: [t('the setup page')] },
        t('.[1] Infobox software (name = Widget; license = MIT)'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Install')] },
    { type: 'heading', level: 3, content: [t('On Linux')] },
    { type: 'figure', child: { type: 'image', src: 'Flow.png', alt: 'The install flow' }, caption: 'The install flow' },
    {
      type: 'table',
      head: [[t('Name')], [t('Size')]],
      rows: [
        [[t('alpha')], [t('1')]],
        [[t('beta')], [t('2')]],
        [[t('gamma')], [t('3')]],
      ],
    },
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Fetch')], children: [{ type: 'list', ordered: true, items: [[t('Unpack')], [t('Run[2]')]] }] }],
    },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    { type: 'heading', level: 2, content: [t('Notes')] },
    { type: 'footnote', notes: [{ text: 'First note.' }, { text: 'Run as admin.' }] },
  ]);
  assert.deepEqual(notices, [{ code: TEMPLATE_KEPT_AS_TEXT, path: '/blocks/1', name: 'Infobox software', fix: 'write what {{Infobox software}} shows as blocks' }]);
});

test('links, definitions, nowiki, pre, leading-space code, a divider and the toc read as their blocks', () => {
  const page = [
    '__TOC__',
    'Go to [https://example.com/a the site], https://example.com/b. or [[Page]]s, <nowiki>[[not a link]]</nowiki>.',
    '; Term : its meaning',
    '; Other',
    ': later meaning',
    '----',
    '<pre>a  b</pre>',
    ' indented line',
    ' second',
  ].join('\n');
  const { doc, notices } = fromWikitext(page);
  valid(doc);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks, [
    { type: 'toc' },
    {
      type: 'paragraph',
      content: [
        t('Go to '),
        { type: 'link', href: 'https://example.com/a', children: [t('the site')] },
        t(', '),
        { type: 'link', href: 'https://example.com/b', children: [t('https://example.com/b')] },
        t('. or '),
        { type: 'wikilink', target: 'Page', children: [t('Pages')] },
        t(', [[not a link]].'),
      ],
    },
    {
      type: 'list',
      ordered: false,
      items: [
        [{ type: 'strong', children: [t('Term')] }, t(' its meaning')],
        [{ type: 'strong', children: [t('Other')] }, t(' later meaning')],
      ],
    },
    { type: 'divider' },
    { type: 'code', value: 'a  b' },
    { type: 'code', value: 'indented line\nsecond' },
  ]);
});

test('each template name is noticed once, nested ones too, and a page with no <references/> gets its footnotes at the end', () => {
  const { doc, notices } = fromWikitext('A {{cite|{{date|2026}}}} and {{cite|b}}.<ref>{{note|x}}</ref>');
  valid(doc);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('A cite (date (2026)) and cite (b).[1]')] },
    { type: 'footnote', notes: [{ text: 'note (x)' }] },
  ]);
  assert.deepEqual(notices.map((n) => [n.name, n.path]), [['cite', '/blocks/0'], ['date', '/blocks/0'], ['note', '/blocks/1']]);
});

test('text that is not wikitext, or nests past the limit, still imports as a valid doc', () => {
  for (const input of [undefined, '', "'''", '[[', '{{', '{|', `${'[[a|'.repeat(5000)}x${']]'.repeat(5000)}`, `${'*'.repeat(300)} deep`]) {
    const { doc } = fromWikitext(input);
    valid(doc);
  }
});
