import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCreole } from './index.js';

const t = (value) => ({ type: 'text', value });

test('a WikiCreole page reads as a valid doc: three heading levels, marks around an http:// link, links, an image, a nested list, a |= table, code, a break and a divider', () => {
  const page = [
    '= Field Guide =',
    'Beds grow **slowly** and //well, see http://example.com/beds now//.',
    'Read [[https://example.com/soil|the soil page]] and [[Planting Notes]].',
    'Line one\\\\line two, ~**not bold** and {{{a **b**}}}.',
    '',
    '== Planting',
    '{{images/beds.png|Raised beds}}',
    '* Dig',
    '** Turn',
    '*# Rake',
    '# Plant',
    '',
    '=== Rows ===',
    '|= Name |= Rows |',
    '| Bean | [[pea|two]] |',
    '{{{',
    'def bed():',
    '    **return** 4',
    ' }}}',
    '}}}',
    '----',
    '__u__ ^^sup^^ ,,sub,, ##mono## <<toc depth=2>>',
  ].join('\n');
  const { doc, notices } = fromCreole(page);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'heading', level: 1, content: [t('Field Guide')] },
      {
        type: 'paragraph',
        content: [
          t('Beds grow '),
          { type: 'strong', children: [t('slowly')] },
          t(' and '),
          { type: 'em', children: [t('well, see '), { type: 'link', href: 'http://example.com/beds', children: [t('http://example.com/beds')] }, t(' now')] },
          t('. Read '),
          { type: 'link', href: 'https://example.com/soil', children: [t('the soil page')] },
          t(' and '),
          { type: 'link', href: './Planting%20Notes.json', children: [t('Planting Notes')] },
          t('. Line one\nline two, **not bold** and '),
          { type: 'code', value: 'a **b**' },
          t('.'),
        ],
      },
      { type: 'heading', level: 2, content: [t('Planting')] },
      { type: 'image', src: 'images/beds.png', alt: 'Raised beds' },
      {
        type: 'list',
        ordered: false,
        items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: false, items: [[t('Turn')]] }, { type: 'list', ordered: true, items: [[t('Rake')]] }] }],
      },
      { type: 'list', ordered: true, items: [[t('Plant')]] },
      { type: 'heading', level: 3, content: [t('Rows')] },
      { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [{ type: 'link', href: './pea.json', children: [t('two')] }]]] },
      { type: 'code', value: 'def bed():\n    **return** 4\n}}}' },
      { type: 'divider' },
      {
        type: 'paragraph',
        content: [{ type: 'underline', children: [t('u')] }, t(' '), { ...t('sup'), marks: ['sup'] }, t(' '), { ...t('sub'), marks: ['sub'] }, t(' '), { type: 'code', value: 'mono' }, t(' toc depth=2')],
      },
    ],
  });
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, [{ code: 'creole_plugin_kept', name: 'toc', path: '/blocks/10', line: 22, fix: '<<toc>> is a wiki plugin with no doc form; its words are kept as text' }]);
});

test('unsafe and climbing addresses keep their words; a ~ keeps markup and an address as written', () => {
  const { doc } = fromCreole('[[javascript:alert(1)|bad]] [[../up|up]] [[Other:Page|wiki]] {{../x.png|climb}} {{data:image/png;base64,AA|data}} {{//host/x.png|host}} ~http://example.com ~~ [[#use|here]]');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('bad up wiki climb data host http://example.com ~ '), { type: 'link', href: '#use', children: [t('here')] }] }]);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '[[', '{{', '{{{', '}}}', '**', '//', 'http://', '~', '|', '|=', '|~', '*', '#', '##', '=', '======', '<<', '<<<>>>', '[[|]]', '{{|}}', '* a\n** b\n*** c\n* d', '|[[a|b]]|{{{|}}}|']) {
    const { doc } = fromCreole(s);
    assert.equal(validate(doc).ok, true, String(s));
  }
});

test('hostile pages end with the budget notice in under 1 s: 60,000 nested list markers, 100,000 unclosed ** runs, an unclosed {{{ of 1 MB', () => {
  const cases = [
    ['nested list lines', Array.from({ length: 60_000 }, (_, k) => `${'*'.repeat(1 + (k % 500))} a`).join('\n'), undefined],
    ['one item of 60,000 markers', `* a\n${'*'.repeat(60_000)} b`, undefined],
    ['unclosed ** runs', 'x **a //b\n'.repeat(100_000), { budget: 1_000_000 }],
    ['unclosed {{{ block', `{{{\n${'a b c\n'.repeat(175_000)}`, { budget: 500_000 }],
    ['unclosed {{{ inline', `{{{${'x'.repeat(1 << 20)}`, { budget: 1_500_000 }],
  ];
  for (const [name, page, limits] of cases) {
    const { doc, notices } = underBudget(1000, () => fromCreole(page, limits));
    assert.equal(validate(doc).ok, true, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    // Read in full under the import's own budget too, in under 1 s.
    assert.equal(validate(underBudget(1000, () => fromCreole(page)).doc).ok, true, name);
  }
});
