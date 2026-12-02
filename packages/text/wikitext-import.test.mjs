import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });

test('a wiki page reads as a valid doc: headings, marks, a wikilink, a captioned image, a table, a nested list, footnotes, code, an infobox and a category', () => {
  const wiki = [
    '= Garden guide =',
    '{{Infobox',
    '| name = Bean',
    '| family = Fabaceae',
    '}}',
    "Beans are '''easy''' and ''quick''.<ref>Seed catalogue, 2026.</ref>",
    '',
    '== Planting ==',
    'See [[Soil care|the soil page]] first.<ref name="water">Water daily.</ref>',
    '',
    '[[File:Bean row.png|thumb|A row of beans]]',
    '',
    '=== Rows ===',
    '{| class="wikitable"',
    '! Crop !! Rows',
    '|-',
    '| Bean || 4',
    '|-',
    '| Pea || 2',
    '|}',
    '',
    '* Dig',
    '*# Loosen',
    '*# Rake',
    '* Sow',
    '',
    '<syntaxhighlight lang="python">',
    'print("sow")',
    '</syntaxhighlight>',
    '',
    '== Notes ==',
    '<references />',
    '',
    '[[Category:Docs]]',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.equal(doc.title, 'Garden guide');
  assert.deepEqual(doc.meta, { tags: ['Docs'] });
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Infobox (name: Bean, family: Fabaceae)')] },
    { type: 'paragraph', content: [t('Beans are '), { type: 'strong', children: [t('easy')] }, t(' and '), { type: 'em', children: [t('quick')] }, t('.[1]')] },
    { type: 'heading', level: 2, content: [t('Planting')] },
    { type: 'paragraph', content: [t('See '), { type: 'wikilink', target: 'Soil care', children: [t('the soil page')] }, t(' first.[2]')] },
    { type: 'figure', child: { type: 'image', src: './Bean_row.png', alt: 'A row of beans' }, caption: 'A row of beans' },
    { type: 'heading', level: 3, content: [t('Rows')] },
    { type: 'table', head: [[t('Crop')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea')], [t('2')]]] },
    { type: 'list', ordered: false, items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Loosen')], [t('Rake')]] }] }, [t('Sow')]] },
    { type: 'code', value: 'print("sow")', lang: 'python' },
    { type: 'heading', level: 2, content: [t('Notes')] },
    { type: 'footnote', notes: [{ text: 'Seed catalogue, 2026.' }, { text: 'Water daily.' }] },
  ]);
  assert.deepEqual(notices, [
    { code: 'wikitext_template_kept_as_text', name: 'Infobox', path: '/blocks/0', line: 2, fix: '{{Infobox}} has no doc form; its name and arguments are kept as words' },
  ]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('bold inside italic, nowiki, external and bare links, a definition, a divider, leading-space code and __TOC__', () => {
  const wiki = [
    '__TOC__',
    "'''''Both''' and more'' <nowiki>[[not a link]]</nowiki>, [https://example.com the site] or https://example.com/a.",
    '; Term : text',
    '----',
    ' indented code',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'toc' },
      {
        type: 'paragraph',
        content: [
          { type: 'em', children: [{ type: 'strong', children: [t('Both')] }, t(' and more')] },
          t(' [[not a link]], '),
          { type: 'link', href: 'https://example.com', children: [t('the site')] },
          t(' or '),
          { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
          t('.'),
        ],
      },
      { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Term')] }, t(' text')]] },
      { type: 'divider' },
      { type: 'code', value: 'indented code' },
    ],
  });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
});
