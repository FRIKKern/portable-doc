// SPDX-License-Identifier: Apache-2.0
// fromJira reads Jira wiki markup (jira-import.js): a sample of each form imports as its blocks, every
// shared case toJira writes reads back with its words, unsafe addresses stay text, and hostile texts
// stop on the import's work meter well under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { importText } from '../cli/commands/import.js';
import { IMPORT_WORK } from './import-work.js';
import { fromJira, toJira, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });

test('a sample with two heading levels, marks, a nested mixed list, a table, code, a quote, panels, a link and an image imports as those blocks', () => {
  const jira = [
    'h1. Deploy',
    'Run {{make ship}} with *care*, _now_, -old- +new+ x^2^, see [the docs|https://example.com/docs].',
    'h2. Steps',
    '# Build',
    '#* lint',
    '#* test',
    '# Ship',
    '',
    '||Env||Host||',
    '|prod|[api|https://api.example.com]|',
    '{code:js}',
    'if (a) { go(); }',
    '{code}',
    '{quote}',
    'Ship *small*.',
    '{quote}',
    '{info}',
    'Mind the gap',
    '{info}',
    '{panel:title=Steps}',
    'One',
    '',
    '* two',
    '{panel}',
    '!https://example.com/a.png|alt=A chart&#44; by week, width=300!',
    '----',
    'Done \\*really\\* &amp; {color:red}red{color}.',
  ].join('\r\n');
  const { doc, notices } = fromJira(jira);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Deploy')] },
    p(
      t('Run '), { type: 'code', value: 'make ship' }, t(' with '), { type: 'strong', children: [t('care')] }, t(', '), { type: 'em', children: [t('now')] }, t(', '),
      { type: 'strike', children: [t('old')] }, t(' '), { type: 'underline', children: [t('new')] }, t(' x'), { type: 'text', value: '2', marks: ['sup'] }, t(', see '),
      { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] }, t('.'),
    ),
    { type: 'heading', level: 2, content: [t('Steps')] },
    { type: 'list', ordered: true, items: [{ content: [t('Build')], children: [{ type: 'list', ordered: false, items: [[t('lint')], [t('test')]] }] }, [t('Ship')]] },
    { type: 'table', head: [[t('Env')], [t('Host')]], rows: [[[t('prod')], [{ type: 'link', href: 'https://api.example.com', children: [t('api')] }]]] },
    { type: 'code', value: 'if (a) { go(); }', lang: 'js' },
    { type: 'blockquote', content: [t('Ship '), { type: 'strong', children: [t('small')] }, t('.')] },
    { type: 'callout', tone: 'info', content: [t('Mind the gap')] },
    { type: 'callout', tone: 'info', title: 'Steps', content: [t('One')], slots: { body: [{ type: 'list', ordered: false, items: [[t('two')]] }] } },
    { type: 'image', src: 'https://example.com/a.png', alt: 'A chart, by week', width: 300 },
    { type: 'divider' },
    p(t('Done *really* & red.')),
  ]);
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, [{ code: 'markup_kept_as_text', importer: 'jira', path: '/blocks', line: 27, macro: 'color', fix: 'the {color} macro has no doc form; its words are kept' }]);
  // import issue.jira reads it the same way.
  assert.deepEqual(importText('issue.JIRA', jira), { doc, notices });
});

test('a javascript: link, an unsafe image and a path out of the folder are kept as their words; tones and bq. read as Jira draws them', () => {
  const { doc } = fromJira('Click [here|javascript:alert(1)] or [javascript:x].\n\n!javascript:x.png|alt=bad!\n\n!../../secret.png!\n\n{warning}Hot{warning}\n{tip:title=Hint}Easy{tip}\nbq. Short quote\n');
  assert.deepEqual(doc.blocks, [
    p(t('Click here or javascript:x.')),
    p(t('bad')),
    p(t('../../secret.png')),
    { type: 'callout', tone: 'danger', content: [t('Hot')] },
    { type: 'callout', tone: 'success', title: 'Hint', content: [t('Easy')] },
    { type: 'blockquote', content: [t('Short quote')] },
  ]);
});

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
// Every string a doc holds but its types: texts, titles, alts and addresses.
const strings = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 'type' ? [] : strings(x))) : []);

test('every shared case toJira writes imports back valid, with every word of its text that the markup holds', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 100);
  let checked = 0;
  for (const { folder, name, blocks } of cases) {
    const jira = toJira({ blocks });
    const written = new Set(wordsIn(jira));
    const want = new Set(wordsIn(toPlainText(blocks)).filter((w) => written.has(w)));
    const { doc } = fromJira(jira);
    assert.ok(validate(doc).ok, `${folder}/${name}`);
    const got = new Set(wordsIn(strings(doc.blocks).join('\n')));
    assert.deepEqual([...want].filter((w) => !got.has(w)), [], `${folder}/${name}`);
    checked += want.size;
  }
  assert.ok(checked > 1000, 'too few words checked');
});

test('hostile texts end on the work meter under 1 s: 60,000 nested list markers, an unclosed {code} of 1 MB, a 10,000 by 10,000 table', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
  };
  budgetEnd(underBudget(1000, () => fromJira(`${'#*'.repeat(30_000)} deep\n`.repeat(40))));
  const code = `{code}\n${'if (a) { b(); }\n'.repeat(65_000)}`;
  assert.ok(code.length > 1_000_000);
  budgetEnd(underBudget(1000, () => fromJira(code, { budget: 500_000 })));
  // On the whole budget the unclosed {code} is read as paragraphs, every word kept.
  const whole = underBudget(1000, () => fromJira(code));
  assert.equal(whole.doc.blocks.length, 1);
  const table = `${'|x'.repeat(10_000)}|\n`.repeat(10_000);
  const read = underBudget(1000, () => fromJira(table));
  budgetEnd(read);
  assert.equal(read.doc.blocks[0].type, 'table');
  // The rest is the text from the line the meter stopped at, as written: rows of 20,002 characters.
  assert.equal(read.doc.blocks.at(-1).content[0].value.length, table.length - (read.notices.at(-1).line - 1) * 20_002 - 1);
});

test('an image address holding ! reads back whole, its alt and size kept, with no stray text after it', () => {
  const blocks = [
    { type: 'image', src: 'https://example.com/a!b.png', alt: 'A, b=c|d!', width: 40 },
    { type: 'image', src: 'img/wow!.png' },
  ];
  const jira = toJira({ blocks });
  assert.equal(jira, '!https://example.com/a%21b.png|alt=A&#44; b&#61;c&#124;d&#33;, width=40!\n\n!img/wow%21.png!\n');
  assert.deepEqual(fromJira(jira).doc.blocks, [
    { type: 'image', src: 'https://example.com/a%21b.png', alt: 'A, b=c|d!', width: 40 },
    { type: 'image', src: 'img/wow%21.png' },
  ]);
});

test('a quote with a cite reads back with that cite, apart from its words', () => {
  const blocks = [{ type: 'blockquote', content: [t('Ship small.')], cite: 'Someone, 2024' }];
  const jira = toJira({ blocks });
  assert.equal(jira, '{quote}\nShip small.\n\n— Someone, 2024\n{quote}\n');
  assert.deepEqual(fromJira(jira).doc.blocks, blocks);
});

test('inline code naming its macro ({{quote}}, {{info}}, ...) or a \\{ before its name stays in the body and never closes the quote or panel', () => {
  const code = (value) => ({ type: 'code', value });
  const blocks = [
    { type: 'blockquote', content: [t('use '), code('quote'), t(' or '), code('{quote')] },
    { type: 'callout', tone: 'info', content: [t('run '), code('info')] },
    { type: 'callout', tone: 'success', content: [code('tip'), t(' first')] },
    { type: 'callout', tone: 'warning', content: [t('a '), code('NOTE'), t(' b')] },
    { type: 'callout', tone: 'danger', title: 'Hot', content: [code('warning')] },
    p(t('after')),
  ];
  const jira = toJira({ blocks });
  assert.equal(
    jira,
    '{quote}\nuse {{quote}} or {{\\{quote}}\n{quote}\n\n{info}\nrun {{info}}\n{info}\n\n{tip}\n{{tip}} first\n{tip}\n\n{note}\na {{NOTE}} b\n{note}\n\n{warning:title=Hot}\n{{warning}}\n{warning}\n\nafter\n',
  );
  const read = fromJira(jira);
  assert.deepEqual(read.doc.blocks, blocks);
  assert.deepEqual(read.notices, []);
  assert.ok(validate(read.doc).ok);
  // On one line, and a closer after a letter whose lower case is longer (İ is i and a dot): the words before it stay whole.
  assert.deepEqual(fromJira('{quote}x {{quote}} y{quote}\n\n{quote}\nİİ x {quote} tail\n').doc.blocks, [
    { type: 'blockquote', content: [t('x '), code('quote'), t(' y')] },
    { type: 'blockquote', content: [t('İİ x')] },
    p(t('tail')),
  ]);
  // \\ is a line break, so the { after it opens the closer.
  assert.deepEqual(fromJira('{quote}\nx\\\\{quote}\n').doc.blocks, [{ type: 'blockquote', content: [t('x')] }]);
  // In \{{quote} the first { is an escaped brace, so {quote} after it closes; in \\{{quote}} the {{ is inline code.
  assert.deepEqual(fromJira('{quote}x \\{{quote} tail\n').doc.blocks, [{ type: 'blockquote', content: [t('x {')] }, p(t('tail'))]);
  assert.deepEqual(fromJira('{quote}x \\\\{{quote}} y{quote}\n').doc.blocks, [{ type: 'blockquote', content: [t('x '), code('quote'), t(' y')] }]);
  // A {code} body is raw: there {{code}} still holds the closer, as before.
  assert.deepEqual(fromJira('{code}\na {{code}} b\n{code}\n').doc.blocks, [{ type: 'code', value: 'a {' }, p(t('} b'))]);
  // An unclosed {quote} over 50,000 lines of {{quote}} and \\\{quote}, and 50,000 quotes of {{quote}}: each line is searched once per name.
  const unclosed = underBudget(1000, () => fromJira(`{quote}\n${'{{quote}} \\\\\\{quote}\n'.repeat(50_000)}`));
  assert.equal(unclosed.doc.blocks.length, 1);
  assert.equal(unclosed.doc.blocks[0].content.filter((n) => n.type === 'code').length, 50_000);
  const quotes = underBudget(1000, () => fromJira('{quote}\n{{quote}}\n{quote}\n'.repeat(50_000))).doc.blocks;
  assert.equal(quotes.length, 50_000);
  assert.deepEqual(new Set(quotes.map((b) => JSON.stringify(b))), new Set([JSON.stringify({ type: 'blockquote', content: [code('quote')] })]));
});

test('a marked run ending in a web address keeps its mark: the address gives back the _ - + ^ ~ that closes it', () => {
  const a = (href) => ({ type: 'link', href, children: [t(href)] });
  const cases = [
    [{ type: 'em', children: [t('see https://example.com/a')] }, '_see https://example.com/a_\n', [{ type: 'em', children: [t('see '), a('https://example.com/a')] }]],
    [{ type: 'em', children: [t('see https://example.com/a_')] }, '_see https://example.com/a__\n', [{ type: 'em', children: [t('see '), a('https://example.com/a_')] }]],
    [{ type: 'strike', children: [t('was https://example.com/old')] }, '-was https://example.com/old-\n', [{ type: 'strike', children: [t('was '), a('https://example.com/old')] }]],
    [{ type: 'underline', children: [t('go https://example.com/a+b')] }, '+go https://example.com/a+b+\n', [{ type: 'underline', children: [t('go '), a('https://example.com/a+b')] }]],
  ];
  for (const [mark, jira, back] of cases) {
    const doc = { blocks: [p(t('x '), mark, t(' y'))] };
    assert.equal(toJira(doc), `x ${jira.slice(0, -1)} y\n`);
    const read = fromJira(toJira(doc));
    assert.deepEqual(read.doc.blocks, [p(t('x '), ...back, t(' y'))]);
    assert.equal(toPlainText(read.doc), toPlainText(doc));
    assert.ok(validate(read.doc).ok);
  }
  // A sub mark ends in an address too; an address with no mark open before it keeps every character.
  assert.deepEqual(fromJira('a ~https://example.com/b~ c').doc.blocks, [p(t('a '), { type: 'text', value: 'https://example.com/b', marks: ['sub'] }, t(' c'))]);
  assert.deepEqual(fromJira('see https://example.com/a_ and https://example.com/b- now').doc.blocks, [
    p(t('see '), a('https://example.com/a_'), t(' and '), a('https://example.com/b-'), t(' now')),
  ]);
  assert.deepEqual(fromJira('_see_ https://example.com/a_ b').doc.blocks, [p({ type: 'em', children: [t('see')] }, t(' '), a('https://example.com/a_'), t(' b'))]);
  // 20,000 marked addresses on one line read in linear time.
  const many = underBudget(1000, () => fromJira('_x https://example.com/a_ '.repeat(20_000))).doc.blocks;
  assert.equal(many[0].content.filter((n) => n.type === 'em').length, 20_000);
});

test('an address ending a marked run gives back nested closers past trailing punctuation, sup after a word, and never closes a mark opened in {{code}} or a [link]', () => {
  const a = (href) => ({ type: 'link', href, children: [t(href)] });
  const em = (...children) => ({ type: 'em', children });
  // What toJira writes for strike in em, and for em then a full stop, reads back with both.
  for (const [doc, jira, back] of [
    [[p(em({ type: 'strike', children: [t('see https://example.com/a')] }))], '_-see https://example.com/a-_\n', [p(em({ type: 'strike', children: [t('see '), a('https://example.com/a')] }))]],
    [[p(em(t('see https://example.com/a')), t('.'))], '_see https://example.com/a_.\n', [p(em(t('see '), a('https://example.com/a')), t('.'))]],
  ]) {
    assert.equal(toJira({ blocks: doc }), jira);
    const read = fromJira(jira);
    assert.deepEqual(read.doc.blocks, back);
    assert.equal(toPlainText(read.doc), toPlainText({ blocks: doc }));
    assert.ok(validate(read.doc).ok);
  }
  for (const [jira, back] of [
    ['a^see https://example.com/a^', [p(t('a'), { type: 'text', value: 'see https://example.com/a', marks: ['sup'] })]],
    ['{{_x}} https://example.com/a_', [p({ type: 'code', value: '_x' }, t(' '), a('https://example.com/a_'))]],
    ['[_x|https://example.com/x] https://example.com/a_', [p({ type: 'link', href: 'https://example.com/x', children: [t('_x')] }, t(' '), a('https://example.com/a_'))]],
    ['see https://example.com/a. ok', [p(t('see '), a('https://example.com/a.'), t(' ok'))]],
  ]) {
    const read = fromJira(jira);
    assert.deepEqual(read.doc.blocks, back, jira);
    assert.ok(validate(read.doc).ok);
  }
  // A 200,000-character run of full stops after the address, and 20,000 {{_x}} spans before an address, read in linear time.
  const dots = underBudget(1000, () => fromJira(`_x https://example.com/a_${'.'.repeat(200_000)}`)).doc.blocks;
  assert.equal(dots[0].content[0].type, 'em');
  const spans = underBudget(1000, () => fromJira(`${'{{_x}} '.repeat(20_000)}https://example.com/a_`)).doc.blocks;
  assert.equal(spans[0].content.at(-1).href, 'https://example.com/a_');
});

test('a mark in an !image! opens nothing outside it, and closing a mark closes every mark opened inside it: the address after keeps its last character', () => {
  const a = (href) => ({ type: 'link', href, children: [t(href)] });
  for (const [jira, back] of [
    ['!_x.png! https://example.com/a_', [{ type: 'image', src: '_x.png' }, p(a('https://example.com/a_'))]],
    ['_a -b_ https://example.com/c-', [p({ type: 'em', children: [t('a -b')] }, t(' '), a('https://example.com/c-'))]],
    // A mark opened inside one still open is closed by the address with it, and ! with a space between is no image.
    ['_a -b https://example.com/c_', [p({ type: 'em', children: [t('a -b '), a('https://example.com/c')] })]],
    ['! _x ! https://example.com/a_', [p(t('! '), { type: 'em', children: [t('x ! '), a('https://example.com/a')] })]],
  ]) {
    const read = fromJira(jira);
    assert.deepEqual(read.doc.blocks, back, jira);
    assert.ok(validate(read.doc).ok);
  }
  // 20,000 images and 20,000 nested marks closed at once on one line read in linear time.
  const images = underBudget(1000, () => fromJira(`${'!_x.png! '.repeat(20_000)}https://example.com/a_`)).doc.blocks;
  assert.equal(images.at(-1).content[0].href, 'https://example.com/a_');
  const nested = underBudget(1000, () => fromJira(`${'_a -b +c ^d ~e '.repeat(20_000)}https://example.com/f~^+-_`)).doc.blocks;
  assert.equal(nested.length, 1);
});

test('a closer inside an !image!, {{code}} or a [link] never ends a mark opened outside it, so the address after closes it whole', () => {
  const a = (href) => ({ type: 'link', href, children: [t(href)] });
  const em = (...children) => ({ type: 'em', children });
  for (const [jira, inner] of [
    ['_a !x_.png! https://example.com/c_', { type: 'file', image: { type: 'image', src: 'x_.png' } }],
    ['_a {{x_}} https://example.com/c_', { type: 'code', value: 'x_' }],
    ['_a [x_|https://example.org] https://example.com/c_', { type: 'link', href: 'https://example.org', children: [t('x_')] }],
  ]) {
    const read = fromJira(jira);
    assert.deepEqual(read.doc.blocks, [p(em(t('a '), inner, t(' '), a('https://example.com/c')))], jira);
    assert.ok(validate(read.doc).ok);
  }
  // A mark inside a link's words still closes there.
  assert.deepEqual(fromJira('[_a_|https://example.org] x').doc.blocks, [p({ type: 'link', href: 'https://example.org', children: [em(t('a'))] }, t(' x'))]);
  // 20,000 spans each holding a closer, inside one mark, read in linear time.
  const spans = underBudget(1000, () => fromJira(`_a ${'{{x_}} !y_.png! [z_|https://example.org] '.repeat(20_000)}https://example.com/c_`)).doc.blocks;
  assert.equal(spans[0].content.length, 1);
  assert.equal(spans[0].content[0].type, 'em');
});

test('in a [link]\'s words an address gives back the closer of a mark opened there, so a marked link toJira writes reads back whole', () => {
  const link = (...children) => ({ type: 'link', href: 'https://example.org/', children });
  const L = { type: 'link', href: 'https://example.org/' };
  const em = (...children) => ({ type: 'em', children });
  for (const [content, jira, back] of [
    [[{ type: 'text', value: 'http://example.com', marks: ['em', L] }], '[_http://example.com_|https://example.org/]', [link(em(t('http://example.com')))]],
    [[{ type: 'text', value: 'see https://example.com/a_', marks: ['em', L] }], '[_see https://example.com/a__|https://example.org/]', [link(em(t('see https://example.com/a_')))]],
    [
      [{ type: 'text', value: 'go https://example.com/a+b', marks: ['underline', 'strike', L] }],
      '[+-go https://example.com/a+b-+|https://example.org/]',
      [link({ type: 'underline', children: [{ type: 'strike', children: [t('go https://example.com/a+b')] }] })],
    ],
  ]) {
    const doc = { blocks: [p(t('x '), ...content, t(' y'))] };
    assert.equal(toJira(doc), `x ${jira} y\n`);
    const read = fromJira(toJira(doc));
    assert.deepEqual(read.doc.blocks, [p(t('x '), ...back, t(' y'))], jira);
    assert.equal(toPlainText(read.doc), toPlainText(doc));
    assert.ok(validate(read.doc).ok);
  }
  // A | ends the words and the marks open in them, so the address after it keeps every character, as does
  // one in words with no mark open, one in {{code}}, and one after a link that holds a mark opened before it.
  for (const [jira, back] of [
    ['[_a|https://example.com/b_]', [{ type: 'link', href: 'https://example.com/b_', children: [t('_a')] }]],
    ['[see https://example.com/a_|https://example.org/]', [link(t('see https://example.com/a_'))]],
    ['{{_https://example.com/a_}}', [{ type: 'code', value: '_https://example.com/a_' }]],
    ['[_x|https://example.org/] https://example.com/a_', [link(t('_x')), t(' '), { type: 'link', href: 'https://example.com/a_', children: [t('https://example.com/a_')] }]],
  ]) {
    const read = fromJira(jira);
    assert.deepEqual(read.doc.blocks, [p(...back)], jira);
    assert.ok(validate(read.doc).ok);
  }
  // A {{code}} or !image! in the words keeps its characters: an address ending in a closer there closes
  // no mark opened in the words, which the closer after it still closes.
  const code = (value) => ({ type: 'code', value });
  for (const [jira, back] of [
    ['[_a {{http://x.com/i_}} b_|https://example.org/]', [link(em(t('a '), code('http://x.com/i_'), t(' b')))]],
    ['[-a {{http://x.com/i-}} b-|https://example.org/]', [link({ type: 'strike', children: [t('a '), code('http://x.com/i-'), t(' b')] })]],
    ['[_a !http://x.com/i_! b_|https://example.org/]', [link(em(t('a http://x.com/i_ b')))]],
    // A lone closer in them, with no address, never ends the words' mark either.
    ['[_a {{x_}} b_|https://example.org/]', [link(em(t('a '), code('x_'), t(' b')))]],
    ['[_a !x_.png! b_|https://example.org/]', [link(em(t('a x_.png b')))]],
  ]) {
    const read = fromJira(jira);
    assert.deepEqual(read.doc.blocks, [p(...back)], jira);
    assert.ok(validate(read.doc).ok);
  }
  const inCode = { blocks: [p({ type: 'text', value: 'http://x.com/i_', marks: ['em', 'code', L] })] };
  assert.equal(toJira(inCode), '[_{{http://x.com/i_}}_|https://example.org/]\n');
  assert.deepEqual(fromJira(toJira(inCode)).doc.blocks, [p(link(em(code('http://x.com/i_'))))]);
  // 20,000 such links, and one link whose words hold 20,000 marks closed by one address, read in linear time.
  const many = underBudget(1000, () => fromJira('[_x https://example.com/a_|https://example.org/] '.repeat(20_000))).doc.blocks;
  assert.equal(many[0].content.filter((n) => n.type === 'link' && n.children[0].type === 'em').length, 20_000);
  const nested = underBudget(1000, () => fromJira(`[${'_a -b +c ^d ~e '.repeat(20_000)}https://example.com/f~^+-_|https://example.org/]`)).doc.blocks;
  assert.equal(nested[0].content[0].type, 'link');
});

test('a checklist toJira writes as (/) and (x) items reads back as that checklist, each item checked as written', () => {
  const blocks = [
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [t('Back up')], checked: true, children: [{ type: 'list', ordered: true, items: [[t('disk')], [t('db')]] }] },
        { content: [{ type: 'strong', children: [t('Tell')] }, t(' the team')], checked: false },
        { content: [], checked: true },
      ],
    },
  ];
  const jira = toJira({ blocks });
  assert.equal(jira, '* (/) Back up\n*# disk\n*# db\n* (x) *Tell* the team\n* (/)\n');
  const read = fromJira(jira);
  assert.deepEqual(read.doc.blocks, blocks);
  assert.deepEqual(read.notices, []);
  assert.ok(validate(read.doc).ok);
  // A nested checklist is one too, under an item whose list is not.
  assert.deepEqual(fromJira('* top\n*# (x) in\n*# (/) two\n').doc.blocks, [
    { type: 'list', ordered: false, items: [{ content: [t('top')], children: [{ type: 'list', ordered: true, task: true, items: [{ content: [t('in')], checked: false }, { content: [t('two')], checked: true }] }] }] },
  ]);
});

test('a list with an item that has no box keeps every (/) and (x) as its words, as does an escaped one', () => {
  assert.deepEqual(fromJira('* (/) a\n* b\n* (x) *c*\n* (/)\n').doc.blocks, [
    { type: 'list', ordered: false, items: [[t('(/) a')], [t('b')], [t('(x) '), { type: 'strong', children: [t('c')] }], [t('(/)')]] },
  ]);
  // The words (/) and (x) toJira escapes never open a checklist.
  const words = { blocks: [{ type: 'list', ordered: false, items: [[t('(/) a')], [t('(x) b')]] }] };
  assert.deepEqual(fromJira(toJira(words)).doc.blocks, words.blocks);
});

test('a (x) or (/) split over two text runs at an item\'s start is written escaped and reads back as its words', () => {
  const split = { blocks: [{ type: 'list', ordered: false, items: [[t('('), t('x) ferdig')], [t('('), t('/) ferdig')]] }] };
  const jira = toJira(split);
  assert.equal(jira, '* &#40;x) ferdig\n* &#40;/) ferdig\n');
  assert.deepEqual(fromJira(jira).doc.blocks, [{ type: 'list', ordered: false, items: [[t('(x) ferdig')], [t('(/) ferdig')]] }]);
  // In a checklist the box stays a box and the words after it keep their (x).
  const task = { blocks: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('('), t('x) ferdig')], checked: true }] }] };
  assert.equal(toJira(task), '* (/) &#40;x) ferdig\n');
  assert.deepEqual(fromJira(toJira(task)).doc.blocks, [{ type: 'list', ordered: false, task: true, items: [{ content: [t('(x) ferdig')], checked: true }] }]);
});

test('a checklist of 100,000 items, and a list of 100,000 boxed items but the last, read in linear time', () => {
  const task = underBudget(1000, () => fromJira('* (/) done *now*\n'.repeat(100_000)));
  assert.equal(task.doc.blocks.length, 1);
  assert.equal(task.doc.blocks[0].task, true);
  assert.equal(task.doc.blocks[0].items.length, 100_000);
  assert.deepEqual(task.notices, []);
  const mixed = underBudget(1000, () => fromJira(`${'* (x) open\n'.repeat(100_000)}* none\n`));
  assert.equal(mixed.doc.blocks[0].task, undefined);
  assert.deepEqual(mixed.doc.blocks[0].items[0], [t('(x) open')]);
});

test('[words|url|tip] is a link with the tip its title; a smart-link part is no word, and a tip too long for a title is words after the link', () => {
  const read = (jira) => {
    const { doc, notices } = importText('issue.jira', jira);
    assert.equal(validate(doc).ok, true, jira);
    assert.deepEqual(notices, [], jira);
    return doc.blocks;
  };
  const href = 'https://example.com/a';
  const link = (title, ...children) => ({ type: 'link', href, ...(title ? { title } : {}), children });
  assert.deepEqual(read(`Se [Kontrakten|${href}|Les denne først] nå`), [p(t('Se '), link('Les denne først', t('Kontrakten')), t(' nå'))]);
  assert.deepEqual(read(`[*Kontrakten*|${href}|Les \\| *denne*]`), [p(link('Les | denne', { type: 'strong', children: [t('Kontrakten')] }))]);
  assert.deepEqual(read(`|[Kontrakten|${href}|Les denne]|b|`), [{ type: 'table', rows: [[[link('Les denne', t('Kontrakten'))], [t('b')]]] }]);
  assert.deepEqual(read(`[Kontrakten|${href}|smart-link]`), [p(link('', t('Kontrakten')))]);
  const long = 'ord '.repeat(100).trim();
  assert.deepEqual(read(`[Kontrakten|${href}|${long}]`), [p(link('', t('Kontrakten')), t(` (${long})`))]);
  // An address last is still the link's, whatever bars stand before it.
  assert.deepEqual(read(`[a|b|${href}]`), [p(link('', t('a|b')))]);
});

test('a [words|url|tip] in {{code}}, ^raised^ or ~lowered~ text keeps its address and its tip as words; one with no words shows its address', () => {
  const read = (jira) => {
    const { doc, notices } = importText('issue.jira', jira);
    assert.equal(validate(doc).ok, true, jira);
    assert.deepEqual(notices, [], jira);
    return doc.blocks[0].content;
  };
  const href = 'https://example.com/a';
  assert.deepEqual(read(`Skriv {{[tekst|${href}|tips]}} for en lenke.`), [t('Skriv '), { type: 'code', value: `tekst|${href}|tips` }, t(' for en lenke.')]);
  assert.deepEqual(read(`x^[a|${href}|tip]^`), [t('x'), { type: 'text', value: `a|${href}|tip`, marks: ['sup'] }]);
  assert.deepEqual(read(`x~[a|${href}|tip]~`), [t('x'), { type: 'text', value: `a|${href}|tip`, marks: ['sub'] }]);
  assert.deepEqual(read(`[|${href}|tip]`), [{ type: 'link', href, title: 'tip', children: [t(href)] }]);
  // A bar inside {{code}} parts no words from an address.
  assert.equal(JSON.stringify(read(`[{{a|${href}}}|page]`)).includes('"href"'), false);
});
