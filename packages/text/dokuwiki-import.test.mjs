import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDokuWiki } from './index.js';
import { toDokuWiki } from './dokuwiki.js';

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

test("a mark's closer inside %% %% or <nowiki> is its words, so the mark runs on to its own closer", () => {
  const read = (s) => fromDokuWiki(s).doc.blocks[0].content;
  const words = (type, value) => (type === 'code' ? { type, value } : type === 'sup' || type === 'sub' ? { type: 'text', value, marks: [type] } : { type, children: [t(value)] });
  for (const [open, close, type] of [['**', '**', 'strong'], ['//', '//', 'em'], ['__', '__', 'underline'], ["''", "''", 'code'], ['<del>', '</del>', 'strike'], ['<sup>', '</sup>', 'sup'], ['<sub>', '</sub>', 'sub']]) {
    // As the DokuWiki writer writes a mark holding its own closer: in %% %%, or in <nowiki> where it holds a %.
    assert.deepEqual(read(`x ${open}a%%${close}%%b${close} y`), [t('x '), words(type, `a${close}b`), t(' y')], `${open} %%`);
    assert.deepEqual(read(`x ${open}a<nowiki>${close}</nowiki>b${close} y`), [t('x '), words(type, `a${close}b`), t(' y')], `${open} <nowiki>`);
    // Every other mark's closer in %% %% too, and a %% in <nowiki>.
    assert.deepEqual(read(`${open}a%%**//__''</del></sup></sub>%%b<nowiki>%%</nowiki>${close}`), [words(type, `a**//__''</del></sup></sub>b%%`)], `${open} all`);
  }
  assert.deepEqual(read("''%%''%%''"), [{ type: 'code', value: "''" }]);
  // A %% with no %% after it protects nothing: the mark closes at its next closer.
  assert.deepEqual(read('**a %%b** c'), [{ type: 'strong', children: [t('a %%b')] }, t(' c')]);
  // DokuWiki reads [[ ]] and {{ }} whole, so a closer in one is its words, and a %% in one protects nothing after it.
  assert.deepEqual(read('**a [[x|b**]] c**'), [{ type: 'strong', children: [t('a '), { type: 'link', href: './x.json', children: [t('b**')] }, t(' c')] }]);
  assert.deepEqual(read('**a [[x|%%]] b** c%%'), [{ type: 'strong', children: [t('a '), { type: 'link', href: './x.json', children: [t('%%')] }, t(' b')] }, t(' c%%')]);
  assert.deepEqual(read('[[x|a%%]]%%b]]'), [{ type: 'link', href: './x.json', children: [t('a%%')] }, t('%%b]]')]);
  // Marks nest, each closing outside the runs inside it.
  assert.deepEqual(read('**a //b%%**//%%c// d**'), [{ type: 'strong', children: [t('a '), { type: 'em', children: [t('b**//c')] }, t(' d')] }]);
});

test('<sup> and <sub> read as text marked sup and sub, as the DokuWiki writer writes them', () => {
  assert.deepEqual(fromDokuWiki('m<sup>2</sup> and H<sub>2</sub>O').doc.blocks[0].content, [t('m'), { type: 'text', value: '2', marks: ['sup'] }, t(' and H'), { type: 'text', value: '2', marks: ['sub'] }, t('O')]);
  const { doc } = fromDokuWiki('  * **x<sup> 2 </sup>**');
  assert.deepEqual(doc.blocks[0].items[0], [{ type: 'strong', children: [t('x'), { type: 'text', value: ' 2 ', marks: ['sup'] }] }]);
  assert.equal(validate(doc).ok, true);
});

test("a block whose marks run out of budget is cut with the budget's notice, never kept half read", () => {
  // The line costs 18 and the outer run 17: the run inside the <sup> finds the budget spent.
  const { doc, notices } = fromDokuWiki('<sup>%%x%%</sup>', { budget: 35 });
  assert.deepEqual(doc, { blocks: [{ type: 'paragraph', content: [t('<sup>%%x%%</sup>')] }] });
  assert.deepEqual(notices.map((n) => [n.code, n.path, n.line, n.lines]), [['import_work_spent', '/blocks/0', 1, 1]]);
  // At every budget each block type is read whole, or cut with the notice from the line it starts on.
  for (const page of ['<sup>%%x%%</sup>', '**%%x%%**', "''%%x%%''", '[[a|**b**]]', '^ **%%x%%** ^', '  * **%%x%%**', 'ok\n\n**%%x%%**', '== **%%x%%** ==', '> **%%x%%**']) {
    const whole = fromDokuWiki(page).doc;
    for (let budget = 1; budget < 100; budget++) {
      const r = fromDokuWiki(page, { budget });
      assert.equal(validate(r.doc).ok, true);
      if (!r.notices.some((n) => n.code === 'import_work_spent')) assert.deepEqual(r.doc, whole, `${page} at ${budget}`);
    }
  }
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
  // Unclosed marks past many %% %%, <nowiki>, [[ ]] and {{ }} runs: each run walked once per closer.
  for (const unit of ['<code>\n', '<file a b>\n', '**a ', '//a ', '[[a ', '{{a ', "''a ", '%%a ', '^ [[a ^ ', '== a ' + '='.repeat(50), '**%%a%% ', "''<nowiki>a</nowiki> ", '<sup>[[a]] ', '__{{a}} ', "**//__''<del><sup><sub>%%a%% ", '** %%', '%%**a ', '%%%']) {
    const r = underBudget(1000, () => fromDokuWiki(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(r.doc).ok, true, unit);
  }
});

test("a bare address stops before a %% or ** and its trailing punctuation, and the // of https:// never closes an italic", () => {
  const read = (s) => fromDokuWiki(s).doc.blocks[0].content;
  const url = (href) => ({ type: 'link', href, children: [t(href)] });
  const em = (...children) => ({ type: 'em', children });
  // The // of the scheme is the address's: the italic closes at its own // after it.
  assert.deepEqual(read('//see http://example.com/a//'), [em(t('see '), url('http://example.com/a'))]);
  assert.deepEqual(read('//https://a.b/c//'), [em(url('https://a.b/c'))]);
  assert.deepEqual(read('//see https://a.b/c//.'), [em(t('see '), url('https://a.b/c')), t('.')]);
  assert.deepEqual(read('//a http://b.c/d//e f//'), [em(t('a '), url('http://b.c/d//e'), t(' f'))]);
  assert.deepEqual(read('__see http://x.y/a__'), [{ type: 'underline', children: [t('see '), url('http://x.y/a')] }]);
  // An italic with no closer of its own is its words; the address is still one.
  assert.deepEqual(read('a // b http://x.y/ c'), [t('a // b '), url('http://x.y/'), t(' c')]);
  assert.deepEqual(read('//see http://a.b/c'), [t('//see '), url('http://a.b/c')]);
  // A %% %%, <nowiki> or ** after an address is markup, never the address.
  assert.deepEqual(read('http://x.y/%%a%%'), [url('http://x.y/'), t('a')]);
  assert.deepEqual(read('http://x.y/<nowiki>a</nowiki>'), [url('http://x.y/'), t('a')]);
  assert.deepEqual(read('http://x.y/**bold**'), [url('http://x.y/'), { type: 'strong', children: [t('bold')] }]);
  // Trailing . , : ; ! ? are words; inside an address, and a lone % or *, are the address's.
  assert.deepEqual(read('http://x.y/.'), [url('http://x.y/'), t('.')]);
  assert.deepEqual(read('see http://x.y/a?b=1, then!'), [t('see '), url('http://x.y/a?b=1'), t(', then!')]);
  assert.deepEqual(read('http://x.y/a%20b*c'), [url('http://x.y/a%20b*c')]);
  assert.deepEqual(read('http://x.y/__init__ ok'), [url('http://x.y/__init__'), t(' ok')]);
  assert.deepEqual(read('http://...'), [t('http://...')]);
  // Its // is its words too, never an italic's opener or closer.
  assert.deepEqual(read('http://... //ok//'), [t('http://... '), em(t('ok'))]);
  assert.deepEqual(read('//a http://... b//'), [em(t('a http://... b'))]);
  // In a link's words an address is its words.
  assert.deepEqual(read('[[x|see http://a.b/c]]'), [{ type: 'link', href: './x.json', children: [t('see http://a.b/c')] }]);
});

test('a page of bare addresses, read at every budget, is whole or cut from the line it starts on', () => {
  for (const page of ['//see http://a.b/c//', 'http://x.y/%%a%%', '**http://x.y/**b**', '^ //http://a.b// ^', '  * //x http://a.b//', '> http://a.b/.']) {
    const whole = fromDokuWiki(page).doc;
    for (let budget = 1; budget < 100; budget++) {
      const r = fromDokuWiki(page, { budget });
      assert.equal(validate(r.doc).ok, true);
      const cut = r.notices.filter((n) => n.code === 'import_work_spent');
      if (!cut.length) assert.deepEqual(r.doc, whole, `${page} at ${budget}`);
      else {
        // One line, so the cut is the whole page: its words as written, the notice at its first block and line.
        assert.deepEqual(r.doc, { blocks: [{ type: 'paragraph', content: [t(page.trim())] }] }, `${page} at ${budget}`);
        assert.deepEqual(cut.map((n) => [n.path, n.line, n.lines]), [['/blocks/0', 1, 1]], `${page} at ${budget}`);
      }
    }
  }
});

test('300 kB of addresses inside open marks reads in under 1 s', () => {
  for (const unit of ['%%http://a/', '**http://a/', 'http://. ', '//a http://b.c/d ', '//http://a ', '__http://a/__b ', 'http://a/%%b%% ', 'http://a/**b ', 'http://a/', '//x http://a/' + '.'.repeat(40) + ' ', '//https://a.b/c//', '**//__http://a.b// ']) {
    const r = underBudget(1000, () => fromDokuWiki(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(r.doc).ok, true, unit);
  }
});

test('an empty %%%% or <nowiki></nowiki> is an empty run, as DokuWiki reads it, so code of one % written by toDokuWiki reads back as %', () => {
  const read = (s) => fromDokuWiki(s).doc.blocks[0].content;
  const code = (value) => ({ type: 'code', value });
  // DokuWiki's %% ends at the first %% after it: %%%% shows nothing, %%%%% a %, %%%%%% a %%.
  assert.deepEqual(read('a %%%% b'), [t('a b')]);
  assert.deepEqual(read('a<nowiki></nowiki>b'), [t('ab')]);
  assert.deepEqual(read('x %%%%%% y'), [t('x %% y')]);
  assert.deepEqual(read("''%%%%%''"), [code('%')]);
  // An empty run hides no closer: two code spans stay two, and a mark closes after it.
  assert.deepEqual(read("''%%%%%'' and ''%%b%%''"), [code('%'), t(' and '), code('b')]);
  assert.deepEqual(read('**a%%%%** b'), [{ type: 'strong', children: [t('a')] }, t(' b')]);
  assert.deepEqual(read("**''%%%%%''** c**"), [{ type: 'strong', children: [code('%')] }, t(' c**')]);
  // What toDokuWiki writes for code of one % beside words, marks and other code reads back as the doc.
  const docs = [
    [t('50'), code('%'), t(' off')],
    [code('%'), t(' and '), code('b')],
    [code('%'), t(' and %% y')],
    [t('rate '), { type: 'strong', children: [t('x')] }, t(' in '), code('%'), t(' and '), { type: 'em', children: [t('y')] }],
    [{ type: 'link', href: 'https://example.com/a', children: [t('site')] }, t(' '), code('%'), t(' '), code('%x'), t(' '), code('x%')],
  ];
  for (const content of docs) {
    const written = toDokuWiki({ blocks: [{ type: 'paragraph', content }] });
    const { doc } = fromDokuWiki(written);
    assert.equal(validate(doc).ok, true, written);
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content }], written);
  }
});

test('200 kB of empty %%%% and <nowiki></nowiki> runs inside open marks and code reads in under 1 s', () => {
  for (const unit of ['%%%%', '%%%%%', "''%%%%%'' ", "**a%%%% ", "''%%%% ", '//<nowiki></nowiki> ', "**//__''%%%%%%%% "]) {
    const r = underBudget(1000, () => fromDokuWiki(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(r.doc).ok, true, unit);
  }
});

test('a ^ or | toDokuWiki wraps in %% %% in a table cell, and a %% in <nowiki>, stays in its cell and reads back as the table', () => {
  const code = (value) => ({ type: 'code', value });
  const table = {
    type: 'table',
    head: [[t('A')], [t('B|C')], [t('x^y')], [t('p%%q')]],
    rows: [
      [[t('r|1')], [t('r^2')], [code('c|d')], [t(':::')]],
      [[t('e%%|%%f')], [t('[[no]]')], [t('|')], [t('^')]],
    ],
  };
  const written = toDokuWiki({ blocks: [table] });
  assert.equal(
    written,
    "^ A ^ B%%|%%C ^ x%%^%%y ^ p<nowiki>%%</nowiki>q ^\n| r%%|%%1 | r%%^%%2 | ''%%c|d%%'' | %%:::%% |\n| e<nowiki>%%</nowiki>%%|%%<nowiki>%%</nowiki>f | %%[[%%no%%]]%% | %%|%% | %%^%% |\n",
  );
  const { doc } = fromDokuWiki(written);
  assert.equal(validate(doc).ok, true, written);
  assert.deepEqual(doc.blocks, [table]);
});

test('a %% or <nowiki> with no closer in a table row is its words, and the row still splits at each | after it', () => {
  const { doc } = fromDokuWiki('| a %% b | c <nowiki> d | e |\n');
  assert.deepEqual(doc.blocks, [{ type: 'table', rows: [[[t('a %% b')], [t('c <nowiki> d')], [t('e')]]] }]);
});

test('a 200 kB table row of unclosed %% and <nowiki> reads in under 1 s', () => {
  for (const unit of ['| %% ', '| <nowiki> ', '%%|']) {
    const r = underBudget(1000, () => fromDokuWiki(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(r.doc).ok, true, unit);
  }
});

test('a quote\'s last > line "— name", which toDokuWiki writes for its cite, reads back as that cite', () => {
  const quote = (content, cite) => ({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
  const read = (s) => {
    const { doc, notices } = fromDokuWiki(s);
    assert.equal(validate(doc).ok, true, s);
    assert.deepEqual(notices, []);
    return doc.blocks;
  };
  // Round trip: a quote and its cite, written and read back whole.
  const written = toDokuWiki({ blocks: [quote([t('Leave no trace.')], 'Ranger Ada')] });
  assert.equal(written, '> Leave no trace.\n> — Ranger Ada\n');
  assert.deepEqual(read(written), [quote([t('Leave no trace.')], 'Ranger Ada')]);
  // A cite holding marks toDokuWiki wraps in %% %% reads back as its words; two lines of words stay the quote's.
  const marked = toDokuWiki({ blocks: [quote([t('Two\nlines')], 'A **B** //c// [[d]]'), { type: 'paragraph', content: [t('After.')] }] });
  assert.equal(marked, '> Two\n> lines\n> — A %%**%%B%%**%% %%//%%c%%//%% %%[[%%d%%]]%%\n\nAfter.\n');
  assert.deepEqual(read(marked), [quote([t('Two lines')], 'A **B** //c// [[d]]'), { type: 'paragraph', content: [t('After.')] }]);
  // A quote of its cite alone, as toDokuWiki writes one with no words.
  const alone = toDokuWiki({ blocks: [quote([], 'Ada')] });
  assert.equal(alone, '> — Ada\n');
  assert.deepEqual(read(alone), [quote([], 'Ada')]);
  // Not a cite: a "— name" line before the last, a lone dash, a dash run into its word, or a hyphen.
  assert.deepEqual(read('> — Ada\n> Words.\n'), [quote([t('— Ada Words.')])]);
  assert.deepEqual(read('> Words.\n> —\n'), [quote([t('Words. —')])]);
  assert.deepEqual(read('> Words.\n> —Ada\n'), [quote([t('Words. —Ada')])]);
  assert.deepEqual(read('> Words.\n> - Ada\n'), [quote([t('Words. - Ada')])]);
});

test('quotes ending in a "— name" cite line read in linear time', () => {
  for (const input of [
    `${'> a\n'.repeat(200_000)}> — b\n`,
    '> a\n> — b\n\n'.repeat(40_000),
    `> a\n> —${' \t'.repeat(150_000)}\n`,
    `> a\n> — ${'x '.repeat(150_000)}\n`,
  ]) {
    const { doc } = underBudget(1000, () => fromDokuWiki(input));
    assert.equal(validate(doc).ok, true);
  }
});
