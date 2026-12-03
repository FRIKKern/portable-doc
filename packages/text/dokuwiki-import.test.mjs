import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDokuWiki } from './index.js';

const t = (value) => ({ type: 'text', value });

test('a DokuWiki page reads as a valid doc: a title, three heading levels, marks, a page link, a sized image, code, a nested list and a table with a ^ head row', () => {
  const page = [
    '~~NOTOC~~',
    '====== Field Guide ======',
    '',
    "Gardens grow **slowly** and //well//, with __care__, ''soil'' and <del>weeds</del>.",
    'See [[ns:page|the soil page]] and [[https://example.com/beds|beds]].',
    '',
    '===== Planting =====',
    '{{media:x.png?200|Raised beds}}',
    '',
    '==== Rows ====',
    '^ Name ^ Rows ^',
    '| Bean | 4 |',
    '| Pea | [[.:pea|2]] |',
    '',
    '=== Code ===',
    '<code python>',
    'def bed():',
    '    return 4',
    '</code>',
    '<file js beds.js>',
    'beds()',
    '</file>',
    '',
    '  * Dig',
    '    - Turn',
    '    - Rake',
    '  * Plant',
    '',
    '> Water daily.',
    '----',
  ].join('\n');
  const { doc, notices } = fromDokuWiki(page, undefined, { page: 'garden:guide' });
  assert.deepEqual(doc, {
    title: 'Field Guide',
    blocks: [
      {
        type: 'paragraph',
        content: [
          t('Gardens grow '),
          { type: 'strong', children: [t('slowly')] },
          t(' and '),
          { type: 'em', children: [t('well')] },
          t(', with '),
          { type: 'underline', children: [t('care')] },
          t(', '),
          { type: 'code', value: 'soil' },
          t(' and '),
          { type: 'strike', children: [t('weeds')] },
          t('. See '),
          { type: 'link', href: '../ns/page.json', children: [t('the soil page')] },
          t(' and '),
          { type: 'link', href: 'https://example.com/beds', children: [t('beds')] },
          t('.'),
        ],
      },
      { type: 'heading', level: 2, content: [t('Planting')] },
      { type: 'image', src: '../media/x.png', alt: 'Raised beds', width: 200 },
      { type: 'heading', level: 3, content: [t('Rows')] },
      {
        type: 'table',
        head: [[t('Name')], [t('Rows')]],
        rows: [
          [[t('Bean')], [t('4')]],
          [[t('Pea')], [{ type: 'link', href: './pea.json', children: [t('2')] }]],
        ],
      },
      { type: 'heading', level: 4, content: [t('Code')] },
      { type: 'code', value: 'def bed():\n    return 4', lang: 'python' },
      { type: 'figure', child: { type: 'code', value: 'beds()', lang: 'js' }, caption: 'beds.js' },
      {
        type: 'list',
        ordered: false,
        items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]],
      },
      { type: 'blockquote', content: [t('Water daily.')] },
      { type: 'divider' },
    ],
  });
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, [{ code: 'dokuwiki_macro_dropped', name: 'NOTOC', path: '/blocks/0', line: 1, fix: '~~NOTOC~~ is a DokuWiki page setting with no doc form; it is left out' }]);
});

test('a page with no namespace links to ns/page.json from the root; :root, .. and anchors resolve, and nothing climbs past the root', () => {
  const links = (s, page) => fromDokuWiki(s, undefined, { page }).doc.blocks[0].content.filter((n) => n.type === 'link').map((n) => n.href);
  assert.deepEqual(links('[[ns:page]] [[Start Here]] [[ns:]] [[#use]] [[ns:page#use|x]]'), ['./ns/page.json', './start_here.json', './ns/start.json', '#use', './ns/page.json#use']);
  assert.deepEqual(links('[[:top]] [[..:up]] [[..:..:..:far]] [[a:b:c]]', 'a:b:here'), ['../../top.json', '../up.json', '../../far.json', './c.json']);
  // Interwiki and Windows shares are words; include syntax and other media are never read.
  const { doc } = fromDokuWiki('[[wp>Garden|wiki]] [[\\\\server\\share|share]] {{page>ns:other}} {{ns:file.pdf|the file}}');
  assert.deepEqual(doc.blocks[0].content, [t('wiki share page>ns:other '), { type: 'link', href: './ns/file.pdf', children: [t('the file')] }]);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '[[', '{{', '**', '<code>', '<file', '^', '|', '  *', '  -', '======', '== ==', '>', '~~NOTOC', '[[|]]', '{{?|}}', '|[[a|b]]|']) {
    const { doc } = fromDokuWiki(s);
    assert.equal(validate(doc).ok, true, String(s));
  }
});

test('10,000 nested list lines are cut by the meter in under 1 s, the rest kept as words with the budget notice', () => {
  const words = 'word '.repeat(40);
  const page = Array.from({ length: 10_000 }, (_, k) => `${'  '.repeat(1 + (k % 500))}* ${words}`).join('\n');
  const { doc, notices } = underBudget(1000, () => fromDokuWiki(page));
  assert.equal(validate(doc).ok, true);
  const cut = notices.at(-1);
  assert.equal(cut.code, 'import_work_spent');
  assert.ok(cut.line > 1 && cut.line < 10_000, String(cut.line));
  assert.equal(doc.blocks.at(-1).type, 'paragraph');
  // Unclosed openers, each searched once: 200 kB of each finishes in under 1 s.
  for (const unit of ['<code>\n', '<file a b>\n', '**a ', '//a ', '[[a ', '{{a ', "''a ", '%%a ', '^ [[a ^ ', '== a ' + '='.repeat(50)]) {
    const r = underBudget(1000, () => fromDokuWiki(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(r.doc).ok, true, unit);
  }
});
