import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromWikitext } from './index.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

test('a wiki page reads as a valid doc: title, headings, marks, a wikilink, a figure, a nested list, a table, refs, code, a template and a category', () => {
  const wiki = [
    '= Garden handbook =',
    '__TOC__',
    '{{Infobox garden',
    '| name = Kitchen garden',
    '| size = Small',
    '}}',
    "Beans need '''sun''' and ''water'', see [[Watering|the watering page]].<ref>Grow guide, page 4.</ref>",
    '',
    '== Planting ==',
    '=== Seeds ===',
    '[[File:Bean seed.png|thumb|A bean seed]]',
    '* Dig',
    '*# Loosen the soil',
    '*# Rake it',
    '* Sow<ref name="b">Sow two deep.</ref>',
    '',
    '{| class="wikitable"',
    '! Crop !! Weeks',
    '|-',
    '| Bean || 8',
    '|-',
    '| Pea || 10',
    '|}',
    '',
    '<syntaxhighlight lang="python">',
    'print("water")',
    '</syntaxhighlight>',
    '',
    '== Notes ==',
    '<references />',
    '',
    '[[Category:Docs]]',
    '',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.equal(doc.title, 'Garden handbook');
  assert.deepEqual(doc.meta, { tags: ['Docs'] });
  assert.deepEqual(doc.blocks, [
    { type: 'toc' },
    { type: 'paragraph', content: [t('Infobox garden: name = Kitchen garden; size = Small')] },
    {
      type: 'paragraph',
      content: [
        t('Beans need '),
        { type: 'strong', children: [t('sun')] },
        t(' and '),
        { type: 'em', children: [t('water')] },
        t(', see '),
        { type: 'wikilink', target: 'Watering', children: [t('the watering page')] },
        t('.[1]'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Planting')] },
    { type: 'heading', level: 3, content: [t('Seeds')] },
    { type: 'figure', child: { type: 'image', src: './Bean_seed.png', alt: 'A bean seed' }, caption: 'A bean seed' },
    {
      type: 'list',
      ordered: false,
      items: [
        { content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Loosen the soil')], [t('Rake it')]] }] },
        [t('Sow[2]')],
      ],
    },
    { type: 'table', head: [[t('Crop')], [t('Weeks')]], rows: [[[t('Bean')], [t('8')]], [[t('Pea')], [t('10')]]] },
    { type: 'code', value: 'print("water")', lang: 'python' },
    { type: 'heading', level: 2, content: [t('Notes')] },
    { type: 'footnote', notes: [{ text: 'Grow guide, page 4.' }, { text: 'Sow two deep.' }] },
  ]);
  assert.deepEqual(at(notices), [{ code: 'wikitext_template_kept_as_text', path: '/blocks/1', line: 3 }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('a definition, links, nowiki, a divider, leading-space and <pre> code, a comment and one notice per template name', () => {
  const wiki = [
    '<!-- hidden -->',
    '; Soil : Loam',
    "Visit [https://example.org the site] or https://example.org/a. <nowiki>''not bold''</nowiki>",
    '----',
    ' leading code',
    '<pre>a &lt; b</pre>',
    'Ship {{tick}} now, {{tick}} again.',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Soil')] }, t(': Loam')]] },
      {
        type: 'paragraph',
        content: [
          t('Visit '),
          { type: 'link', href: 'https://example.org', children: [t('the site')] },
          t(' or '),
          { type: 'link', href: 'https://example.org/a', children: [t('https://example.org/a')] },
          t(". ''not bold''"),
        ],
      },
      { type: 'divider' },
      { type: 'code', value: 'leading code' },
      { type: 'code', value: 'a < b' },
      { type: 'paragraph', content: [t('Ship tick now, tick again.')] },
    ],
  });
  assert.deepEqual(at(notices), [{ code: 'wikitext_template_kept_as_text', path: '/blocks/5', line: 7 }]);
  assert.equal(validate(doc).ok, true);
});

test('a page of 50 000 openers that never close ({{, <ref>, <pre>, <nowiki>, <!--) reads in linear time', () => {
  for (const line of ['{{x', '<ref>a', '<pre>', '<nowiki>b']) {
    const wiki = Array.from({ length: 50_000 }, () => line).join('\n');
    const { doc } = underBudget(2000, () => fromWikitext(wiki));
    assert.ok(doc.blocks.length >= 1, line);
  }
  const { doc } = underBudget(2000, () => fromWikitext(`text\n${'<!--\n'.repeat(50_000)}`));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('text')] }]);
});
