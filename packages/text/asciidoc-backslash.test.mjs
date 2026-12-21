// toAsciiDoc and the doc's own backslashes: fromAsciiDoc reads a \ before * _ ` < # + \ [ ] ~ ^ &,
// before (( or before a macro name (link:, https:, footnote: …) as an escape and drops it. So a doc's
// own \ written just before one of those, whether its next word, a mark's opener, inline code or a
// link, is written &#92;, and reads back as that \ with the mark, code or link after it whole. A \
// before anything else (C:\Users) stays as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromAsciiDoc } from './asciidoc-import.js';
import { toAsciiDoc } from './asciidoc.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toAsciiDoc({ blocks: [p(...content)] });
const back = (adoc) => fromAsciiDoc(adoc).doc.blocks;
const words = (value) => [{ type: 'paragraph', content: [{ type: 'text', value }] }];

test('a backslash before a character import reads as escaped is &#92;, and reads back as written', () => {
  for (const ch of ['*', '_', '`', '<', '#', '+', '[', ']', '~', '^', '&', '((']) {
    const value = `a\\${ch}b`;
    const out = write(t(value));
    assert.equal(out, `a&#92;${ch}b\n`, value);
    assert.deepEqual(back(out), words(value), value);
  }
});

test('a backslash before a macro name is &#92;, so \\link:x[y] and \\https://x.org[y] read back as their words', () => {
  for (const value of ['a\\link:x[y]', 'a\\https://x.org[y]', 'see \\footnote:[n]', 'a\\((b))', 'x \\<<y>> z', 'a\\{name}']) {
    const out = write(t(value));
    assert.match(out, /&#92;/, value);
    assert.deepEqual(back(out), words(value), value);
  }
});

test('a run of backslashes reads back as the same run, each one written &#92; where the next would drop it', () => {
  for (const value of ['a\\\\b', 'a\\\\\\<b', '\\\\\\\\', 'a\\\\\\&#42;b', 'C:\\\\server\\share']) {
    assert.deepEqual(back(write(t(value))), words(value), value);
  }
  assert.equal(write(t('a\\\\b')), 'a&#92;\\b\n');
});

test('a backslash before anything else stays a backslash: C:\\Users, a\\ b, a trailing \\', () => {
  for (const value of ['C:\\Users\\me', 'a\\ b', 'a\\', '\\', 'a\\nb', 'x\\y.txt']) {
    const out = write(t(value));
    assert.equal(out, `${value}\n`, value);
    assert.deepEqual(back(out), words(value), value);
  }
});

test('a backslash ending the words before bold, italic, code or a link keeps the mark, the code and the link', () => {
  const link = [{ type: 'link', attrs: { href: 'https://example.com' } }];
  const cases = [
    // A single *b* cannot open after the ; of &#92;, so the mark is written double.
    [[t('a\\'), t('b', ['bold'])], 'a&#92;**b**\n', [t('a\\'), { type: 'strong', children: [t('b')] }]],
    [[t('a\\'), t('b', ['italic'])], 'a&#92;__b__\n', [t('a\\'), { type: 'em', children: [t('b')] }]],
    [[t('C:\\'), t('pd', ['code'])], 'C:&#92;``++pd++``\n', [t('C:\\'), { type: 'code', value: 'pd' }]],
    [[t('a\\'), t('b', link)], 'a&#92;link:https://example.com[b]\n', [t('a\\'), { type: 'link', href: 'https://example.com', children: [t('b')] }]],
    [[t('x \\', ['bold']), t('y', ['italic'])], null, [{ type: 'strong', children: [t('x \\')] }, { type: 'em', children: [t('y')] }]],
  ];
  for (const [content, adoc, read] of cases) {
    const out = write(...content);
    if (adoc !== null) assert.equal(out, adoc);
    assert.deepEqual(back(out), [{ type: 'paragraph', content: read }], JSON.stringify(content));
  }
});

test('a backslash before a doc * that could open a mark, or before a pair written as references, reads back whole', () => {
  for (const value of ['a\\*b* c', 'x\\**y** z', 'a \\_b_ c', 'a\\^b^']) {
    assert.deepEqual(back(write(t(value))), words(value), value);
  }
});

test('a backslash in a heading, a list item and a table cell reads back as written', () => {
  const doc = {
    blocks: [
      { type: 'heading', level: 2, content: [t('Path C:\\'), t('bin', ['code'])] },
      { type: 'list', items: [[t('a\\*b')], [t('c\\[d]')]] },
      { type: 'table', head: [[t('k')]], rows: [[[t('v\\<w')]]] },
    ],
  };
  const read = back(toAsciiDoc(doc));
  assert.deepEqual(read[0].content, [t('Path C:\\'), { type: 'code', value: 'bin' }]);
  assert.match(JSON.stringify(read[1]), /a\\\\\*b/);
  assert.match(JSON.stringify(read[1]), /c\\\\\[d\]/);
  assert.match(JSON.stringify(read[2]), /v\\\\<w/);
});

test('backslashes before marks, macros and each other are written in linear time', () => {
  const N = 40_000;
  const content = [];
  for (let i = 0; i < N / 8; i++) content.push(t(`a\\\\\\link\\`), t('b', ['bold']));
  const value = `${'\\'.repeat(N)}*${'\\<'.repeat(N / 2)}${'\\footnote'.repeat(N / 10)}`;
  const out = underBudget(250, () => write(...content) + write(t(value)));
  assert.ok(out.length > N);
  assert.deepEqual(back(write(t(value))), words(value));
});

test('the doc title and an image caption, which import reads as is, keep their backslashes, never &#92;', () => {
  const src = 'https://example.com/map.png';
  for (const value of ['\\\\server\\share', 'a\\[b]', 'C:\\Users\\me', 'a\\']) {
    const titled = toAsciiDoc({ title: value, blocks: [p(t('x'))] });
    assert.equal(titled.split('\n')[0], `= ${value}`, value);
    assert.equal(fromAsciiDoc(titled).doc.title, value, value);
    // A figure's caption is the image's .title line, which import reads as its alt when it has none.
    const fig = toAsciiDoc({ blocks: [{ type: 'figure', caption: value, child: { type: 'image', src } }] });
    assert.equal(fig.split('\n')[0], `.${value}`, value);
    assert.deepEqual(back(fig), [{ type: 'image', src, alt: value }], value);
  }
});

test('a callout title, which import reads as inline words, still gets &#92; and reads back as written', () => {
  for (const value of ['\\\\server\\share', 'a\\[b]']) {
    const out = toAsciiDoc({ blocks: [{ type: 'callout', tone: 'note', title: value, content: [t('x')] }] });
    assert.match(out, /&#92;/, value);
    assert.equal(back(out)[0].title, value, value);
  }
});

test('a macro after a backslash in the doc title or an image caption is written as on main, so a\\link:x[y] reads back as written', () => {
  const src = 'https://example.com/map.png';
  for (const value of ['a\\link:x[y]', 'a\\https://example.com[y]', 'x \\footnote:[n]']) {
    const titled = toAsciiDoc({ title: value, blocks: [p(t('x'))] });
    assert.equal(titled.split('\n')[0], `= ${value}`, value);
    assert.equal(fromAsciiDoc(titled).doc.title, value, value);
    const fig = toAsciiDoc({ blocks: [{ type: 'figure', caption: value, child: { type: 'image', src } }] });
    assert.equal(fig.split('\n')[0], `.${value}`, value);
    assert.deepEqual(back(fig), [{ type: 'image', src, alt: value }], value);
  }
});

test('a backslash in a bare address stays a backslash, as import reads the address whole; one beside it still gets &#92;', () => {
  const url = 'https://example.com/a\\_b';
  const linked = { type: 'link', href: url, children: [t(url)] };
  assert.equal(write(t(url)), `${url}\n`);
  assert.deepEqual(back(write(t(url))), [p(linked)]);
  assert.equal(write(t(`see ${url} now`)), `see ${url} now\n`);
  assert.deepEqual(back(write(t(`see ${url} now`))), [p(t('see '), linked, t(' now'))]);
  const out = write(t(`a\\_b ${url} c\\*d`));
  assert.equal(out, `a&#92;_b ${url} c&#92;*d\n`);
  assert.deepEqual(back(out), [p(t('a\\_b '), linked, t(' c\\*d'))]);
  // Not a bare address: after a word character, or with a [ before the next space (written \https:).
  for (const value of ['xhttps://example.com/a\\_b', 'x https://example.com/a\\_b[w] y']) {
    assert.deepEqual(back(write(t(value))), words(value), value);
  }
});

test('many bare addresses holding backslashes are written in linear time', () => {
  const N = 20_000;
  const value = `${'https://e.com/a\\_b '.repeat(N / 4)}${'xhttps://e.com/\\_'.repeat(N / 4)}${'https://e.com>'.repeat(N / 4)}[w]`;
  const out = underBudget(250, () => write(t(value)));
  assert.ok(out.length > N);
});

test('an address in a link\'s words, or right after a word character or an italic, is no bare address: its backslash is &#92;', () => {
  const U = 'https://example.com/a\\_b';
  const E = 'https://e.com/a\\_b';
  const linked = (href, value) => ({ type: 'link', href, children: [t(value)] });
  // Import reads no bare address in a link's words, so their \ is read as an escape there.
  for (const content of [[{ type: 'link', href: U, children: [t(U)] }], [t(U, [{ type: 'link', attrs: { href: U } }])]]) {
    const out = write(...content);
    assert.equal(out, `link:${U}[https://example.com/a&#92;_b]\n`);
    assert.deepEqual(back(out), [p(linked(U, U))]);
  }
  // After a word character, here the x of another text node or the _ closing an italic, no address opens.
  assert.equal(write(t('x'), t(E)), 'xhttps://e.com/a&#92;_b\n');
  assert.deepEqual(back(write(t('x'), t(E))), words(`x${E}`));
  assert.equal(write(t('a', ['italic']), t(E)), '__a__https://e.com/a&#92;_b\n');
  assert.deepEqual(back(write(t('a', ['italic']), t(E))), [p({ type: 'em', children: [t('a')] }, t(E))]);
  // After a bold's * or a space it is a bare address, read whole, its \ as written.
  assert.deepEqual(back(write(t('a', ['bold']), t(E))), [p({ type: 'strong', children: [t('a')] }, linked(E, E))]);
  assert.deepEqual(back(write(t('see '), t(E))), [p(t('see '), linked(E, E))]);
  // An address over two text nodes is read as import reads it, whole.
  assert.equal(write(t('https://e.com/'), t('a\\_b')), `${E}\n`);
});

test('link words and addresses side by side are read for addresses in linear time', () => {
  const N = 10_000;
  const href = 'https://example.com/a\\_b';
  const content = [];
  for (let i = 0; i < N / 4; i++) content.push(t(`${href} x\\_`, [{ type: 'link', attrs: { href } }]), t(` ${href} `), t('a', ['italic']), t(href));
  const out = underBudget(250, () => write(...content));
  assert.ok(out.length > N);
});

test('an address that opens a mark\'s words is a bare address, as import reads them from their start: its backslash stays', () => {
  const U = 'https://example.com/a\\+b';
  const linked = { type: 'link', href: U, children: [t(U)] };
  // Single italic, and double where a word touches it: _…_ and x__…__y.
  assert.equal(write(t(U, ['italic'])), `_${U}_\n`);
  assert.deepEqual(back(write(t(U, ['italic']))), [p({ type: 'em', children: [linked] })]);
  assert.equal(write(t('x'), t(U, ['italic']), t('y')), `x__${U}__y\n`);
  assert.deepEqual(back(write(t('x'), t(U, ['italic']), t('y'))), [p(t('x'), { type: 'em', children: [linked] }, t('y'))]);
  assert.deepEqual(back(write(t(U, ['bold']))), [p({ type: 'strong', children: [linked] })]);
  // The address ends with the mark: a backslash after the closer, against its _, still gets &#92;.
  assert.equal(write(t(U, ['italic']), t('\\*x')), `_${U}_&#92;*x\n`);
  assert.deepEqual(back(write(t(U, ['italic']), t('\\*x'))), [p({ type: 'em', children: [linked] }, t('\\*x'))]);
  // After the _ that ends an italic, no address opens.
  assert.equal(write(t('a', ['italic']), t('https://e.com/a\\_b')), '__a__https://e.com/a&#92;_b\n');
});

test('an address already running reads on through a mark it meets, as import reads it, so a backslash in the mark or after it stays', () => {
  const read = (href) => [p({ type: 'link', href, children: [t(href)] })];
  // Into an italic and a bold: import reads the address on through the mark's _ or *.
  assert.equal(write(t('https://e.com/'), t('a\\+b', ['italic'])), 'https://e.com/_a\\+b_\n');
  assert.deepEqual(back(write(t('https://e.com/'), t('a\\+b', ['italic']))), read('https://e.com/_a\\+b_'));
  assert.equal(write(t('https://e.com/'), t('a\\+b', ['bold'])), 'https://e.com/*a\\+b*\n');
  assert.deepEqual(back(write(t('https://e.com/'), t('a\\+b', ['bold']))), read('https://e.com/*a\\+b*'));
  // Through code and past its end: the backslash after it is still the address's.
  assert.equal(write(t('https://e.com/'), t('a', ['code']), t('\\_b')), 'https://e.com/`++a++`\\_b\n');
  assert.deepEqual(back(write(t('https://e.com/'), t('a', ['code']), t('\\_b'))), read('https://e.com/`++a++`\\_b'));
  // The address ends at a space: a backslash after it gets &#92; again.
  assert.equal(write(t('https://e.com/'), t('a\\+b', ['italic']), t(' \\*z')), 'https://e.com/_a\\+b_ &#92;*z\n');
  // One that opens in a mark's words still ends with them.
  assert.equal(write(t('see https://e.com/a\\_b x', ['bold']), t('\\*y')), '*see https://e.com/a\\_b x*&#92;*y\n');
});

test('addresses in and through many marks are read in linear time', () => {
  const N = 8_000;
  const content = [];
  for (let i = 0; i < N / 4; i++) content.push(t('https://e.com/'), t('a\\+b', ['italic']), t(' '), t('https://e.com/a\\_b c', ['bold']), t('d\\*'));
  const out = underBudget(250, () => write(...content));
  assert.ok(out.length > N);
});

test('no address opens in inline code, which import reads as code: a backslash right after it still gets &#92;', () => {
  const code = (value) => ({ type: 'code', value });
  assert.equal(write(t('https://e.com/', ['code']), t('\\_b')), '`++https://e.com/++`&#92;_b\n');
  assert.deepEqual(back(write(t('https://e.com/', ['code']), t('\\_b'))), [p(code('https://e.com/'), t('\\_b'))]);
  assert.equal(write(t('a+https://e.com/', ['code']), t('\\_b')), '`pass:c[a+https://e.com/]`&#92;_b\n');
  assert.deepEqual(back(write(t('a+https://e.com/', ['code']), t('\\_b'))), [p(code('a+https://e.com/'), t('\\_b'))]);
  // After the code, an address opens again.
  const E = 'https://e.com/a\\_b';
  assert.deepEqual(back(write(t('x', ['code']), t(` ${E}`))), [p(code('x'), t(' '), { type: 'link', href: E, children: [t(E)] })]);
});
