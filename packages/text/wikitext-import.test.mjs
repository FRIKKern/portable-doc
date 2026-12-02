import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromWikitext } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

test('a wiki page reads as a valid doc: title, headings, marks, a wikilink, a thumb, a table, a nested list, two refs, code, an infobox and a category', () => {
  const wiki = [
    '= Portable Doc =',
    '__TOC__',
    "Portable Doc is a '''block''' format with ''marks''<ref>First source.</ref> and '''''both'''''.",
    '',
    '== Install ==',
    'See [[Setup guide|the setup]] and [https://example.com the site].<ref name="b">Second source.</ref>',
    '',
    '=== Files ===',
    '[[File:Diagram one.png|thumb|200px|How it fits]]',
    '',
    '{| class="wikitable"',
    '! Name !! Rows',
    '|-',
    '| Bean || 4',
    '|-',
    '| Pea || 6',
    '|}',
    '',
    '* Fruit',
    '*# Apple',
    '*# Pear',
    '* Root',
    '',
    '<syntaxhighlight lang="python">',
    'print("hi")',
    '</syntaxhighlight>',
    '',
    '{{Infobox',
    '| name = Portable Doc',
    '| license = Apache',
    '}}',
    '',
    '<references />',
    '----',
    '',
    '[[Category:Docs]]',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.deepEqual(doc, {
    title: 'Portable Doc',
    meta: { tags: ['Docs'] },
    blocks: [
      { type: 'toc' },
      {
        type: 'paragraph',
        content: [
          t('Portable Doc is a '),
          { type: 'strong', children: [t('block')] },
          t(' format with '),
          { type: 'em', children: [t('marks')] },
          t('[1] and '),
          { type: 'strong', children: [{ type: 'em', children: [t('both')] }] },
          t('.'),
        ],
      },
      { type: 'heading', level: 2, content: [t('Install')] },
      {
        type: 'paragraph',
        content: [
          t('See '),
          { type: 'wikilink', target: 'Setup guide', children: [t('the setup')] },
          t(' and '),
          { type: 'link', href: 'https://example.com', children: [t('the site')] },
          t('.[2]'),
        ],
      },
      { type: 'heading', level: 3, content: [t('Files')] },
      { type: 'figure', child: { type: 'image', src: './Diagram_one.png', width: 200 }, caption: 'How it fits' },
      { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea')], [t('6')]]] },
      {
        type: 'list',
        ordered: false,
        items: [{ content: [t('Fruit')], children: [{ type: 'list', ordered: true, items: [[t('Apple')], [t('Pear')]] }] }, [t('Root')]],
      },
      { type: 'code', value: 'print("hi")', lang: 'python' },
      { type: 'paragraph', content: [t('Infobox')] },
      { type: 'footnote', notes: [{ text: 'First source.' }, { text: 'Second source.' }] },
      { type: 'divider' },
    ],
  });
  assert.deepEqual(at(notices), [{ code: 'wikitext_template_kept_as_text', path: '/blocks/9', line: 28 }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('a definition, <nowiki>, a bare address, leading-space code and one template twice: a bold term, literal text, a link, code and one notice', () => {
  const wiki = [
    '; Term : the meaning',
    ': more of it',
    "Plain <nowiki>'''not bold'''</nowiki> and https://example.org/a.",
    ' indented code',
    ' second line',
    '{{lang|fr|bonjour}} and {{lang|de|hallo}}',
  ].join('\n');
  const { doc, notices } = fromWikitext(wiki);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Term')] }, t(' the meaning more of it')]] },
      { type: 'paragraph', content: [t("Plain '''not bold''' and "), { type: 'link', href: 'https://example.org/a', children: [t('https://example.org/a')] }, t('.')] },
      { type: 'code', value: 'indented code\nsecond line' },
      { type: 'paragraph', content: [t('lang fr bonjour and lang de hallo')] },
    ],
  });
  assert.deepEqual(at(notices), [{ code: 'wikitext_template_kept_as_text', path: '/blocks/3', line: 6 }]);
  assert.equal(validate(doc).ok, true);
});
