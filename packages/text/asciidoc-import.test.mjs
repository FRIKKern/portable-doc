import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_ATTRIBUTE } from './asciidoc-import.js';
import { fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });

test('an AsciiDoc page reads as a valid doc: title and meta, sections with ids, a nested list, source, a table, a warning, an image, and an ifdef:: kept as text', () => {
  const adoc = [
    '= Field Guide',
    ':author: A. Writer',
    ':product: Garden',
    '',
    '[[intro]]',
    '== Intro',
    '',
    'See <<care,the care notes>> and https://example.com[the site] for *{product}* use.',
    '',
    '* Dig',
    '** Deep',
    '* Plant',
    '',
    '[#care]',
    '=== Care',
    '',
    '[source,java]',
    '----',
    'class Bed {}',
    '----',
    '',
    '[cols="1,1",options="header"]',
    '|===',
    '|Name |Rows',
    '|Bean |4',
    '|===',
    '',
    'WARNING: Mind the *frost*.',
    '',
    'image::beds.png[Raised beds,640,480]',
    '',
    'ifdef::env-github[]',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.equal(doc.title, 'Field Guide');
  assert.deepEqual(doc.meta, { author: 'A. Writer', product: 'Garden' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('Intro')], id: 'intro' },
    {
      type: 'paragraph',
      content: [
        t('See '),
        { type: 'link', href: '#care', children: [t('the care notes')] },
        t(' and '),
        { type: 'link', href: 'https://example.com', children: [t('the site')] },
        t(' for '),
        strong('Garden'),
        t(' use.'),
      ],
    },
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: false, items: [[t('Deep')]] }] }, [t('Plant')]],
    },
    { type: 'heading', level: 3, content: [t('Care')], id: 'care' },
    { type: 'code', value: 'class Bed {}', lang: 'java' },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    { type: 'callout', tone: 'warning', content: [t('Mind the '), strong('frost'), t('.')] },
    { type: 'image', src: 'beds.png', alt: 'Raised beds', width: 640, height: 480 },
    { type: 'paragraph', content: [t('ifdef::env-github[]')] },
  ]);
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'asciidoc_kept_as_text', kind: 'ifdef::', path: '/blocks/8', line: 32 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('an author line, [start=N], a titled [TIP] block, a quote kept as its words, a literal block and xref: and link: macros', () => {
  const adoc = [
    '= Notes',
    'Ann Writer',
    '',
    '[start=3]',
    '. Three',
    '.. Three a',
    '. Four',
    '',
    '.Before you start',
    '[TIP]',
    '====',
    'Water *early*.',
    '',
    '* Morning',
    '====',
    '',
    '[quote]',
    '____',
    'Less is more.',
    '____',
    '',
    '....',
    'raw  text',
    '....',
    '',
    'xref:setup.adoc#beds[Setup] and link:./b.adoc[B].',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.deepEqual(doc, {
    title: 'Notes',
    meta: { author: 'Ann Writer' },
    blocks: [
      {
        type: 'list',
        ordered: true,
        start: 3,
        items: [{ content: [t('Three')], children: [{ type: 'list', ordered: true, items: [[t('Three a')]] }] }, [t('Four')]],
      },
      {
        type: 'callout',
        tone: 'success',
        title: 'Before you start',
        content: [t('Water '), strong('early'), t('.')],
        slots: { body: [{ type: 'list', ordered: false, items: [[t('Morning')]] }] },
      },
      { type: 'paragraph', content: [t('Less is more.')] },
      { type: 'code', value: 'raw  text' },
      {
        type: 'paragraph',
        content: [
          { type: 'link', href: './setup.adoc#beds', children: [t('Setup')] },
          t(' and '),
          { type: 'link', href: './b.adoc', children: [t('B')] },
          t('.'),
        ],
      },
    ],
  });
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'asciidoc_kept_as_text', kind: 'quote block', path: '/blocks/2', line: 18 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('an attribute that doubles itself 22 times is cut at MAX_ATTRIBUTE, with a notice, and a reference is charged on the meter: 400 bytes return within 1 s', () => {
  let adoc = ':a0: xxxxxxxxxxxxxxxx\n';
  for (let k = 1; k <= 22; k++) adoc += `:a${k}: {a${k - 1}}{a${k - 1}}\n`;
  const { doc, notices } = underBudget(1000, () => fromAsciiDoc(`${adoc}\n{a22}`));
  assert.equal(doc.meta.a12.length, MAX_ATTRIBUTE);
  assert.equal(doc.meta.a22.length, 65_536);
  assert.equal(doc.blocks[0].content[0].value.length, 65_536);
  assert.deepEqual(notices, [{ code: 'asciidoc_kept_as_text', kind: 'attribute value', path: '/blocks/0', line: 14, fix: 'an attribute value past 65,536 characters (MAX_ATTRIBUTE) is cut there' }]);
  // A short one is whole; references past the budget stay as written, and the import stops with its notice.
  assert.equal(fromAsciiDoc(':a: b\n\n{a}{a}').doc.blocks[0].content[0].value, 'bb');
  const many = underBudget(1000, () => fromAsciiDoc(`:a: ${'x'.repeat(60_000)}\n\n${'{a}'.repeat(2000)}`));
  assert.deepEqual(many.notices.map((n) => n.code), ['import_work_spent']);
});

test('emphasis, code and link openers find their closers without walking the rest of the page: 200 kB of each finishes in under 1 s', () => {
  const n = 200_000;
  for (const unit of ['*a ', '_a ', '`a ', 'link:x[ ', 'http://x[', '<<a, ', '`pass:[ ']) {
    const page = unit.repeat(Math.ceil(n / unit.length));
    const { doc } = underBudget(1000, () => fromAsciiDoc(page));
    assert.equal(validate(doc).ok, true, unit);
    assert.equal(doc.blocks.length, 1, unit);
  }
  // A run of link: with no space, and closers that only come at the end, are each read once.
  underBudget(1000, () => fromAsciiDoc(`${'link:'.repeat(40_000)} [x]`));
  assert.deepEqual(fromAsciiDoc(`${'<<a, '.repeat(3)}>>`).doc.blocks[0].content.at(-1).type, 'link');
  // Marks still pair as before.
  assert.deepEqual(fromAsciiDoc('a *b* _c_ `d` *e f*').doc.blocks[0].content, [
    { type: 'text', value: 'a ' }, { type: 'strong', children: [{ type: 'text', value: 'b' }] }, { type: 'text', value: ' ' },
    { type: 'em', children: [{ type: 'text', value: 'c' }] }, { type: 'text', value: ' ' }, { type: 'code', value: 'd' }, { type: 'text', value: ' ' },
    { type: 'strong', children: [{ type: 'text', value: 'e f' }] },
  ]);
});

test('a [cols] that names more columns than MAX_COLUMNS is read as its first line\'s columns, and marks nested past MAX_DEPTH are their text', () => {
  const { doc } = underBudget(1000, () => fromAsciiDoc('[cols="999999999*"]\n|===\n|a |b\n|c |d\n|==='));
  assert.deepEqual(doc.blocks[0].rows.map((r) => r.length), [2, 2]);
  const deep = underBudget(1000, () => fromAsciiDoc(`${'*_'.repeat(3000)}a${'_*'.repeat(3000)}`)).doc;
  assert.equal(validate(deep).ok, true);
});
