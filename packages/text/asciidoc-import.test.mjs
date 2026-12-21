import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_ATTRIBUTE } from './asciidoc-import.js';
import { fromAsciiDoc, toAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });


// `body` (a module's code, `T` this package's exports) run in a child node whose heap is capped at
// `mb` MB: it ends with an error, and the test fails, when the work needs more than that.
const withinHeap = (mb, body) => {
  // The code goes in on stdin, not as an argument: Linux refuses one argument over 128 kB (E2BIG), and the
  // attack pages are larger than that.
  const code = `const T = await import(${JSON.stringify(new URL('./index.js', import.meta.url).href)});\n${body}`;
  const run = spawnSync(process.execPath, [`--max-old-space-size=${mb}`, '--input-type=module'], {
    input: code,
    encoding: 'utf8',
    maxBuffer: 1 << 20,
    timeout: 120_000, // hang deadline: a child that never ends fails the test
  });
  assert.equal(run.error, undefined, `the child could not run: ${run.error?.message}`);
  assert.equal(run.status, 0, `the child needed more than ${mb} MB of heap or failed: ${String(run.stderr).slice(-400)}`);
};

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

test('an author line, [start=N], a titled [TIP] block, a quote block, a literal block and xref: and link: macros', () => {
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
      { type: 'blockquote', content: [t('Less is more.')] },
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
  assert.deepEqual(notices, []);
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

test('a block macro line of many [ and no closing ], and image:: macros by the thousand, are read in one pass: under 1 s', () => {
  for (const page of [`a::${'['.repeat(100_000)}`, 'image::x['.repeat(20_000), `toc::${'[x'.repeat(50_000)} ]`]) {
    const { doc } = underBudget(1000, () => fromAsciiDoc(page));
    assert.equal(validate(doc).ok, true);
  }
  // Macros still read as before: an image, and a macro kept as words with its notice.
  const { doc, notices } = fromAsciiDoc('image::a.png[A cat,200]\n\ntoc::[]\n');
  assert.deepEqual(doc.blocks[0], { type: 'image', src: 'a.png', alt: 'A cat', width: 200 });
  assert.deepEqual(notices.map((n) => n.kind), ['toc::']);
});

test('a [cols] table is charged every cell it will hold, the padding too, before it is built: 7,000 one-cell tables of 1,024 columns stop at the budget, small', () => {
  const { notices } = underBudget(1000, () => fromAsciiDoc('[cols="1024*"]\n|===\n|\n|===\n\n'.repeat(7000)));
  withinHeap(64, `T.fromAsciiDoc('[cols="1024*"]\\n|===\\n|\\n|===\\n\\n'.repeat(7000));`);
  assert.deepEqual(notices.map((n) => n.code), ['import_work_spent']);
  assert.deepEqual(fromAsciiDoc('[cols="3*"]\n|===\n|a |b\n|===').doc.blocks[0].rows, [[[{ type: 'text', value: 'a' }], [{ type: 'text', value: 'b' }], []]]);
});

test('a line ending in a long run of spaces or tabs is trimmed in one pass: under 1 s', () => {
  for (const page of [`${' '.repeat(200_000)}x`, `a${'\t'.repeat(200_000)}x`]) underBudget(1000, () => fromAsciiDoc(page));
});

test('inline code holding a backtick reads back whole: its ++code++ or pass:c[code] is read before the backticks, as Asciidoctor reads it', () => {
  const code = (value) => ({ type: 'code', value });
  const cases = [
    [t('run '), code('echo `date`'), t(', then '), code('b')],
    [t('see '), code('a` b'), t(' end')],
    [code('a`')],
    [code('`')],
    [code('` `')],
    [t('x'), code('a`` b'), t('y')],
    [t('x'), code('a` b'), t('y')],
    [code('a+` b')],
    [code('a]` b+')],
    [strong('x'), code('q` r')],
    [t('a '), { type: 'em', children: [code('q` r')] }, t(' b')],
    [{ type: 'link', href: 'https://example.com', children: [code('a` b')] }],
  ];
  for (const content of cases) {
    const adoc = toAsciiDoc({ blocks: [{ type: 'paragraph', content }] });
    assert.deepEqual(fromAsciiDoc(adoc).doc.blocks, [{ type: 'paragraph', content }], adoc);
  }
  // The forms as an author writes them.
  assert.deepEqual(fromAsciiDoc('a `++x` y++` b').doc.blocks[0].content, [t('a '), code('x` y'), t(' b')]);
  assert.deepEqual(fromAsciiDoc('a `pass:c[x` \\] y]` b').doc.blocks[0].content, [t('a '), code('x` ] y'), t(' b')]);
  assert.deepEqual(fromAsciiDoc('a ``++x`` y++``b').doc.blocks[0].content, [t('a '), code('x`` y'), t('b')]);
  // Without a closing backtick right after the passthrough, the span is read as before.
  assert.deepEqual(fromAsciiDoc('`++a++b` and `c`').doc.blocks[0].content, [code('++a++b'), t(' and '), code('c')]);
  assert.deepEqual(fromAsciiDoc('w`++a++` `b`').doc.blocks[0].content, [t('w`++a++` '), code('b')]);
  // Prose, addresses and marks beside it read as before.
  assert.deepEqual(fromAsciiDoc('it is *b* and https://example.com/a_b then `c`').doc.blocks[0].content, [
    t('it is '), strong('b'), t(' and '), { type: 'link', href: 'https://example.com/a_b', children: [t('https://example.com/a_b')] }, t(' then '), code('c'),
  ]);
});

test('inline code holding a + and ending in backslashes reads back as itself, the span after it too: pass:c[…] cannot end in one, so they follow it', () => {
  const code = (value) => ({ type: 'code', value });
  for (const v of ['a+\\', 'a+\\\\', 'a+\\]', 'a+\\\\]', 'a+\\]\\', '+\\', 'a++\\', 'a]+']) {
    const content = [code(v), t(' and '), code('b+')];
    const adoc = toAsciiDoc({ blocks: [{ type: 'paragraph', content }] });
    assert.deepEqual(fromAsciiDoc(adoc).doc.blocks, [{ type: 'paragraph', content }], adoc);
  }
  assert.equal(toAsciiDoc({ blocks: [{ type: 'paragraph', content: [code('a+\\\\')] }] }), '`pass:c[a+]\\\\`\n');
  assert.equal(toAsciiDoc({ blocks: [{ type: 'paragraph', content: [code('a+\\]')] }] }), '`pass:c[a+\\\\]]`\n');
  // A \] inside pass:c[…] is an escaped ], as Asciidoctor reads it, whatever comes before it.
  assert.deepEqual(fromAsciiDoc('`pass:c[a\\\\]b]` c').doc.blocks[0].content, [code('a\\]b'), t(' c')]);
});

test('passthrough openers with no closer are each read once: 200 kB of each finishes in under 1 s, and past the budget the code is never cut in two', () => {
  for (const unit of ['`++a ', '`++', '``++a ', '`pass:c[a ', '`pass:[\\]', '`++a++a ', 'x`++a++` ', '`pass:c[a]\\\\ ']) {
    const page = unit.repeat(Math.ceil(200_000 / unit.length));
    const { doc } = underBudget(1000, () => fromAsciiDoc(page));
    assert.equal(validate(doc).ok, true, unit);
    assert.equal(doc.blocks.length, 1, unit);
  }
  // Many openers before one ] and a long run of backslashes read that run once.
  underBudget(1000, () => fromAsciiDoc(`${'`pass:c['.repeat(20_000)}]${'\\'.repeat(100_000)}x`));
  const para = 'run `++echo `date`++` now';
  const whole = [t('run '), { type: 'code', value: 'echo `date`' }, t(' now')];
  const { doc, notices } = fromAsciiDoc(Array.from({ length: 6 }, () => para).join('\n\n'), { budget: 80 });
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: whole },
    { type: 'paragraph', content: whole },
    { type: 'paragraph', content: [t(Array.from({ length: 4 }, () => para).join(' '))] },
  ]);
  assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 3, lines: 9 }]);
});

test('a numeric character reference reads as its character, so a line ending in " +", which toAsciiDoc writes as &#43;, reads back as itself', () => {
  const para = (value) => ({ type: 'paragraph', content: [t(value)] });
  const read = (adoc) => fromAsciiDoc(adoc).doc.blocks;
  for (const value of ['C +', 'a + b +', 'x &#43; y', 'year &#123456; and &#x1F600;', '\\&#43;', 'a\\&#x2014; b', '\\\\&#43;', '\\\\\\&#43;']) {
    const adoc = toAsciiDoc({ blocks: [para(value)] });
    const { doc } = fromAsciiDoc(adoc);
    assert.deepEqual(doc.blocks, [para(value)], adoc);
    assert.equal(validate(doc).ok, true, adoc);
  }
  assert.equal(toAsciiDoc({ blocks: [para('C +')] }), 'C &#43;\n');
  assert.deepEqual(read('a &#8212; b &#x2014; c &#X2014; &#1; &#127; &#x85; &#xD800; \\&#43; \\\\&#43;\n'), [para('a \u2014 b \u2014 c &#X2014; &#1; &#127; &#x85; &#xD800; &#43; \\&#43;')]);
  // k backslashes before a reference: k - 1 of them, and the reference as written.
  for (const k of [1, 2, 3, 4]) assert.deepEqual(read(`${'\\'.repeat(k)}&#43;\n`), [para(`${'\\'.repeat(k - 1)}&#43;`)], `${k}`);
  assert.deepEqual(read('*&#43;* `&#43;`\n'), [{ type: 'paragraph', content: [{ type: 'strong', children: [t('+')] }, t(' '), { type: 'code', value: '&#43;' }] }]);
});

test('character references by the hundred thousand, and & runs that are none, are read in one pass: under 1 s', () => {
  const { doc } = underBudget(1000, () => fromAsciiDoc(`${'&#43;'.repeat(100_000)}\n`));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('+'.repeat(100_000))] }]);
  // A run of backslashes is counted once, before a reference or not.
  const run = '\\'.repeat(100_000);
  assert.deepEqual(underBudget(1000, () => fromAsciiDoc(`${run}x\n`)).doc.blocks, [{ type: 'paragraph', content: [t(`${'\\'.repeat(50_000)}x`)] }]);
  assert.deepEqual(underBudget(1000, () => fromAsciiDoc(`${run}\\&#43;\n`)).doc.blocks, [{ type: 'paragraph', content: [t(`${run}&#43;`)] }]);
  assert.deepEqual(underBudget(1000, () => fromAsciiDoc(`${'\\x'.repeat(100_000)}&#43;\n`)).doc.blocks, [{ type: 'paragraph', content: [t(`${'\\x'.repeat(100_000)}+`)] }]);
  const none = '&#4'.repeat(100_000);
  assert.deepEqual(underBudget(1000, () => fromAsciiDoc(`${none}\n`)).doc.blocks, [{ type: 'paragraph', content: [t(none)] }]);
});

test('underline and strikethrough read from the [.underline]#u# and [.line-through]#s# roles toAsciiDoc writes, ## where a word touches them', () => {
  const u = (...children) => ({ type: 'underline', children });
  const s = (...children) => ({ type: 'strikethrough', children });
  const para = (...content) => ({ type: 'paragraph', content });
  const cases = [
    [para(t('a '), u(t('under')), t(' b'))], '[.underline]#under#',
    [para(t('a '), s(t('gone')), t(' b'))], '[.line-through]#gone#',
    [para(t('in'), u(t('si')), t('de'))], 'in[.underline]##si##de',
    [para({ type: 'strong', children: [u(t('both'))] })], '*[.underline]#both#*',
    [para(u(t('a'), s(t('b'))))], '[.underline]#a[.line-through]##b###',
    [para(u(t('a#b')))], '[.underline]#a#b#',
    [para(t('see '), u({ type: 'link', href: 'https://x.io/', children: [t('site')] }))], '[.underline]#link:https://x.io/[site]#',
  ];
  for (let k = 0; k < cases.length; k += 2) {
    const adoc = toAsciiDoc({ blocks: cases[k] });
    assert.ok(adoc.includes(cases[k + 1]), adoc);
    const { doc } = fromAsciiDoc(adoc);
    assert.deepEqual(doc.blocks, cases[k], adoc);
    assert.equal(validate(doc).ok, true, adoc);
  }
  // The doc's own words that look like the role stay words: toAsciiDoc escapes their #.
  for (const value of ['[.underline]#x#', 'a [.line-through]##b## c', '[.underline]# x #', '[.underline]#', '[.big]#x#']) {
    const adoc = toAsciiDoc({ blocks: [para(t(value))] });
    assert.deepEqual(fromAsciiDoc(adoc).doc.blocks, [para(t(value))], adoc);
  }
  // A single # opens away from a word and closes before none; another role is its words.
  assert.deepEqual(fromAsciiDoc('a[.underline]#b# [.line-through]#c#d# [.big]#f#\n').doc.blocks, [para(t('a[.underline]#b# '), s(t('c#d')), t(' [.big]#f#'))]);
});

test('[.underline]# openers with no closer, by the ten thousand, are read in one pass: under 1 s', () => {
  for (const unit of ['[.underline]#a ', 'x [.line-through]#a#b ']) {
    const page = unit.repeat(50_000);
    const { doc } = underBudget(1000, () => fromAsciiDoc(`${page}\n`));
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t(page.trim())] }], unit);
  }
});

test('a ## role with no words or no ## after them is text, and a role span, code or link inside one is read whole before it closes', () => {
  const u = (...children) => ({ type: 'underline', children });
  const s = (...children) => ({ type: 'strikethrough', children });
  const para = (...content) => ({ type: 'paragraph', content });
  const read = (adoc) => fromAsciiDoc(adoc).doc.blocks;
  assert.deepEqual(read('[.underline]####\n'), [para(t('[.underline]####'))]);
  assert.deepEqual(read('[.underline]##x#\n'), [para(t('[.underline]##x#'))]);
  assert.deepEqual(read('[.underline]#a [.line-through]#b# c#\n'), [para(u(t('a '), s(t('b')), t(' c')))]);
  assert.deepEqual(read('[.underline]#`++a#++`#\n'), [para(u({ type: 'code', value: 'a#' }))]);
  // An inner span left open is its opener as written; the outer one closes past it.
  assert.deepEqual(read('[.underline]#a [.line-through]#b c#\n'), [para(t('[.underline]#a '), s(t('b c')))]);
  assert.deepEqual(read('[.underline]#[.line-through]#x\n'), [para(t('[.underline]#[.line-through]#x'))]);
  // What toAsciiDoc writes for each reads back as the doc.
  for (const blocks of [
    [para(u(t('a '), s(t('b')), t(' c')))],
    [para(u({ type: 'code', value: 'a#' }))],
    [para(s(t('x '), { type: 'code', value: 'p#q' }, t(' y')))],
    [para(u(t('see '), { type: 'link', href: 'https://x.io/#top', children: [t('top')] }))],
  ]) {
    const adoc = toAsciiDoc({ blocks });
    const { doc } = fromAsciiDoc(adoc);
    assert.deepEqual(doc.blocks, blocks, adoc);
    assert.equal(validate(doc).ok, true, adoc);
  }
});

test('role spans nested past validate\'s depth stay a valid doc, and 100,000 #s after open spans are each read once: under 1 s', () => {
  const nest = `${'[.underline]##'.repeat(300)}x${'##'.repeat(300)}`;
  assert.equal(validate(underBudget(1000, () => fromAsciiDoc(`${nest}\n`)).doc).ok, true);
  const page = `${'[.underline]#a '.repeat(90)}${'b# '.repeat(100_000)}`;
  const { doc } = underBudget(1000, () => fromAsciiDoc(`${page}\n`));
  // Each b# closes the innermost span still open, then the rest is text.
  let span = { type: 'underline', children: [t('a b')] };
  for (let k = 1; k < 90; k++) span = { type: 'underline', children: [t('a '), span, t(' b')] };
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [span, t(` ${'b# '.repeat(100_000 - 90).trimEnd()}`)] }]);
  assert.equal(validate(doc).ok, true);
});

test('a blockquote toAsciiDoc writes as [quote,name] ____ reads back as that quote with its cite', () => {
  const quote = (content, cite) => ({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
  for (const blocks of [
    [quote([t('Words here.')], 'Ada Lovelace')],
    // A cite holding a comma, a quote, a ] or a {name} is written in double quotes or escaped.
    [quote([t('Less is more.')], 'Ludwig Mies van der Rohe, 1947')],
    [quote([t('Say "when".')], 'A "B" C [x] {y}')],
    [quote([t('No cite.')])],
    [quote([], 'Only a name')],
    [quote([t('a '), strong('b')], 'Cy'), { type: 'paragraph', content: [t('After.')] }],
  ]) {
    const adoc = toAsciiDoc({ blocks });
    const { doc, notices } = fromAsciiDoc(adoc);
    assert.deepEqual(doc.blocks, blocks, adoc);
    assert.deepEqual(notices, [], adoc);
    assert.equal(validate(doc).ok, true, adoc);
  }
  // As Asciidoctor reads it: [quote, attribution, citetitle] or named, the paragraphs a line apart,
  // [verse] a quote too; another block in the quote follows it, an unstyled ____ is a quote with no cite.
  const read = (adoc) => fromAsciiDoc(adoc).doc.blocks;
  assert.deepEqual(read('[quote, Abe, Speech]\n____\nOne.\n\nTwo.\n\n* item\n____\n'), [
    quote([t('One.\nTwo.')], 'Abe, Speech'),
    { type: 'list', ordered: false, items: [[t('item')]] },
  ]);
  assert.deepEqual(read('[quote,attribution="Abe, Lincoln"]\n____\nOne.\n____\n'), [quote([t('One.')], 'Abe, Lincoln')]);
  assert.deepEqual(read('[verse,Poet]\n____\nRoses\n____\n'), [quote([t('Roses')], 'Poet')]);
  assert.deepEqual(read('____\nPlain.\n____\n'), [quote([t('Plain.')])]);
  // A quote inside a quote follows it, as its own quote.
  assert.deepEqual(read('[quote,Out]\n____\nA.\n\n[quote,In]\n_____\nB.\n_____\n____\n'), [quote([t('A.')], 'Out'), quote([t('B.')], 'In')]);
});

test('a quote block of 50,000 paragraphs, and 20,000 quote blocks, read in linear time: under 1 s', () => {
  const long = `[quote,Name]\n____\n${'Words *here*.\n\n'.repeat(50_000)}____\n`;
  const one = underBudget(1000, () => fromAsciiDoc(long));
  assert.equal(one.doc.blocks.length, 1);
  assert.equal(one.doc.blocks[0].cite, 'Name');
  // Each paragraph its strong mark and the text before it (a period, the line end and the next words one
  // text), then the last period.
  assert.equal(one.doc.blocks[0].content.length, 50_000 * 2 + 1);
  const many = underBudget(1000, () => fromAsciiDoc('[quote,Name]\n____\nWords.\n____\n\n'.repeat(20_000)));
  assert.equal(many.doc.blocks.length, 20_000);
  assert.ok(many.doc.blocks.every((b) => b.type === 'blockquote' && b.cite === 'Name'));
});

test('a single *, _, ` or # after ; : or } opens no mark, as Asciidoctor reads it, so the words toAsciiDoc writes there read back as written', () => {
  const read = (adoc) => fromAsciiDoc(adoc).doc.blocks[0].content;
  for (const words of ['key:*b* c', 'a;_b_ c', 'a}`b` c', 'time:[.underline]#u# x']) assert.deepEqual(read(`${words}\n`), [t(words)], words);
  // The same marks after a space still open, and the writer's double form after a colon reads as the mark.
  assert.deepEqual(read('key: *b* c\n'), [t('key: '), strong('b'), t(' c')]);
  assert.deepEqual(read('key:**b** c\n'), [t('key:'), strong('b'), t(' c')]);
  // Round trip: a doc's own a:`b` and a:*b* in words, and a strong mark right after a colon.
  const doc = { blocks: [{ type: 'paragraph', content: [t('run a:`b` and x:*y* now, '), t('key:'), { type: 'text', value: 'bold', marks: ['bold'] }] }] };
  assert.deepEqual(read(toAsciiDoc(doc)), [t('run a:`b` and x:*y* now, key:'), strong('bold')]);
});

test('a link holds no link: a link toAsciiDoc writes with its address as words, link:https://x[https://x], reads back as that one link', () => {
  const linked = (href, value, marks = []) => ({ type: 'text', value, marks: [...marks, { type: 'link', attrs: { href } }] });
  const doc = {
    blocks: [
      { type: 'paragraph', content: [t('See '), linked('https://example.com/a', 'https://example.com/a'), t(' now.')] },
      { type: 'paragraph', content: [linked('https://example.com/b', 'mirror at https://example.org/b', ['bold'])] },
    ],
  };
  const adoc = toAsciiDoc(doc);
  assert.match(adoc, /link:https:\/\/example\.com\/a\[https:\/\/example\.com\/a\]/);
  const back = fromAsciiDoc(adoc).doc;
  assert.deepEqual(back.blocks, [
    { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] }, t(' now.')] },
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/b', children: [strong('mirror at https://example.org/b')] }] },
  ]);
  assert.equal(toAsciiDoc(back), adoc);
  // The same for an xref's words and a bare address's [words]; an address outside a link is still one.
  const read = (s) => fromAsciiDoc(s).doc.blocks[0].content;
  assert.deepEqual(read('<<top,see https://example.com>>\n'), [{ type: 'link', href: '#top', children: [t('see https://example.com')] }]);
  assert.deepEqual(read('https://example.com[link:https://example.org[]]\n'), [{ type: 'link', href: 'https://example.com', children: [t('link:https://example.org[')] }, t(']')]);
  assert.deepEqual(read('go https://example.com now\n'), [t('go '), { type: 'link', href: 'https://example.com', children: [t('https://example.com')] }, t(' now')]);
});
