// AsciiDoc and a link just after a word. toAsciiDoc writes a link macro of its own that follows a letter,
// digit or _ as a{empty}link:u[w], and fromAsciiDoc reads a {empty} just before link:, mailto: or xref:
// as the edge the macro opens at, so the link reads back as the word and the link, not as the words
// alink: and a bare address. Asciidoctor replaces {empty} before it reads macros, which it opens after a
// word too, so it reads the same link. A doc's own words are written as before: blink:x[y] opens no
// macro after a word, so it stays its words, and the edge is no character of the text, so every mark,
// role, code span and address around it reads as it did.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromAsciiDoc } from './asciidoc-import.js';
import { toAsciiDoc } from './asciidoc.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const href = 'https://example.com/a';
const linked = (value, marks = []) => t(value, [...marks, { type: 'link', attrs: { href } }]);
const write = (...content) => toAsciiDoc({ blocks: [p(...content)] });
const back = (adoc) => fromAsciiDoc(adoc).doc.blocks;
const link = (...children) => ({ type: 'link', href, children });
const em = (...children) => ({ type: 'em', children });

test('a link just after a letter, digit or _ is written after {empty} and reads back as that word and the link', () => {
  for (const before of ['a', 'é', '1', '_', 'go😀x', 'snake_']) {
    const adoc = write(t(before), linked('docs'));
    assert.equal(adoc, `${before}{empty}link:${href}[docs]\n`, before);
    assert.deepEqual(back(adoc), [p(t(before), link(t('docs')))], before);
  }
  // After a space or a sign it opens as it did, so no {empty} is written.
  assert.equal(write(t('see '), linked('docs')), `see link:${href}[docs]\n`);
  assert.equal(write(t('('), linked('docs'), t(')')), `(link:${href}[docs])\n`);
});

test('an anchor link just after a word, a marked link and a link after a mark read back whole', () => {
  const top = t('top', [{ type: 'link', attrs: { href: '#top' } }]);
  assert.equal(write(t('see'), top), 'see<<top,top>>\n');
  assert.deepEqual(back(write(t('see'), linked('the docs', ['bold']), t(' now'))), [p(t('see'), link({ type: 'strong', children: [t('the docs')] }), t(' now'))]);
  const italic = write(t('a', ['italic']), linked('docs'));
  assert.equal(italic, `__a__{empty}link:${href}[docs]\n`);
  assert.deepEqual(back(italic), [p(em(t('a')), link(t('docs')))]);
  // In a heading and a list item too.
  for (const block of [{ type: 'heading', level: 1, content: [t('see'), linked('docs')] }, { type: 'list', items: [[t('see'), linked('docs')]] }]) {
    const read = back(toAsciiDoc({ blocks: [block] }))[0];
    const content = read.type === 'list' ? (read.items[0].content ?? read.items[0]) : read.content;
    assert.deepEqual(content, [t('see'), link(t('docs'))], block.type);
  }
});

test('{empty} opens link:, mailto: and xref: after a word; without it, or escaped, they stay words as before', () => {
  assert.deepEqual(back('a{empty}link:https://example.com/a[docs]\n'), [p(t('a'), link(t('docs')))]);
  assert.deepEqual(back('write to{empty}mailto:a@example.com[us]\n'), [p(t('write to'), { type: 'link', href: 'mailto:a@example.com', children: [t('us')] })]);
  assert.deepEqual(back('see{empty}xref:other.adoc[other]\n'), [p(t('see'), { type: 'link', href: './other.adoc', children: [t('other')] })]);
  assert.deepEqual(back('alink:https://example.com/a[docs]\n'), [p(t('alink:'), { type: 'link', href: 'https://example.com/a', children: [t('docs')] })]);
  // An escaped {empty} is its words, as on main (and toAsciiDoc escapes the macro after it too).
  assert.deepEqual(back('a\\{empty}\\link:x[y]\n'), [p(t('a{empty}link:x[y]'))]);
  // A doc that gives empty a value of its own keeps it.
  assert.deepEqual(back(':empty: E\n\na{empty}link:x[y]\n').at(-1), p(t('aElink:x[y]')));
});

test("a doc's own macro words are written as before and read back as those words", () => {
  for (const value of ['blink:x[y]', 'blink:x[1]', 'unlink:x[y] now', 'amailto:a@b.c[d]', 'axref:x[y]', 'aimage:x.png[y]', 'a link:x[y]', 'ahttps://x[y]', 'a{empty}link:x[y]', '_a_link:x[1]']) {
    assert.deepEqual(back(write(t(value))), [p(t(value))], value);
  }
  assert.equal(write(t('blink:x[y]')), 'blink:x[y]\n');
  assert.equal(write(t('a{empty}link:x[y]')), 'a\\{empty}\\link:x[y]\n');
  for (const leaves of [['bli', 'nk:x[y]'], ['blink:', 'x[y]'], ['blink:x', '[1]']]) {
    assert.deepEqual(back(write(...leaves.map((v) => t(v)))), [p(t(leaves.join('')))], leaves.join('|'));
  }
});

test('the edge is no character to marks, roles, code or a macro target, so they read as before', () => {
  // A doc's own _ before a link of ours stays a word character to the italic around it.
  const cases = [
    [[t('_', ['strike']), t('`_'), linked('x[1]a')], [{ type: 'strikethrough', children: [t('_')] }, t('`_'), link(t('x[1]a'))]],
    [[t('_', ['strike']), t('snake_', ['italic']), linked('#xref: ')], [{ type: 'strikethrough', children: [t('_')] }, em(t('snake_')), link(t('#xref:'))]],
    [[t('snake_link:x[y]', ['italic'])], [em(t('snake_link:x[y]'))]],
  ];
  for (const [content, read] of cases) assert.deepEqual(back(write(...content)), [p(...read)], JSON.stringify(content));
  // A doc's own link: whose target runs on into a link of ours: the target as before, with no edge in it,
  // so it reads as on main (whose target alink:https://… is no safe address, so its words).
  const adoc = write(t('link:a'), linked('w'));
  assert.equal(adoc, `link:a{empty}link:${href}[w]\n`);
  assert.deepEqual(back(adoc), [p(t('w'))]);
  assert.deepEqual(back('link:./a{empty}link:b[w]\n'), [p({ type: 'link', href: './alink:b', children: [t('w')] })]);
});

test('a bare address stops at the edge, so a link of ours just after one reads back as that link', () => {
  const adoc = write(t('see https://e.com/x'), linked('docs'));
  assert.equal(adoc, `see https://e.com/x{empty}link:${href}[docs]\n`);
  assert.deepEqual(back(adoc), [p(t('see '), { type: 'link', href: 'https://e.com/x', children: [t('https://e.com/x')] }, link(t('docs')))]);
});

test('earlier cases: words beside marks, addresses, footnotes and term lines are written and read as before', () => {
  const sig = (nodes) => JSON.stringify(nodes);
  const cases = [
    [p(t('_#', ['italic']), t('xref:[1]')), '___#__xref:[1]\n'],
    [p(t('*/', ['bold']), t('link:[1]')), '***/**link:[1]\n'],
    [p(t('snake_^', ['italic']), t('mailto:'), t('[2]')), '__snake_^__mailto:[2]\n'],
    [p(t('snake__irc://xref:', ['italic']), t('[1]')), '_snake&#95;&#95;irc://xref:_[1]\n'],
    [p(t('irc://'), t('[1]'), t(';;')), 'irc://[1];;\n'],
    [p(t('*', ['italic']), t('*ftp://[1]')), '_*_*ftp://[1]\n'],
    [p(t('ftp://#', ['bold']), t('#ftp://[2]')), '*ftp://#*#ftp://[2]\n'],
    [p(t('https://e.com/blink:x', ['bold']), t('[1]')), '*https://e.com/blink:x*[1]\n'],
    [p(t('https://e.com/?next=https://x', ['italic']), t('[1]')), '_https://e.com/?next=https://x_[1]\n'],
    [p(t('__https://e.com/blink:x[y]__')), '&#95;&#95;https://e.com/blink:x[y]__\n'],
    [{ type: 'heading', level: 1, content: [t('blink:x[1];;')] }, '== blink:x[1];;\n'],
    [{ type: 'list', items: [[t('blink:x[1];;')]] }, '* blink:x[1];;\n'],
  ];
  for (const [block, want] of cases) assert.equal(toAsciiDoc({ blocks: [block] }), want, sig(block));
  // The heading and the list item read back as their words, not b and a link.
  assert.deepEqual(back('== blink:x[1];;\n')[0].content, [t('blink:x[1];;')]);
  const item = back('* blink:x[1];;\n')[0].items[0];
  assert.deepEqual(item.content ?? item, [t('blink:x[1];;')]);
  // The address after a doc's own __ keeps no backslash of ours in its href.
  assert.equal(back('&#95;&#95;https://e.com/blink:x[y]__\n')[0].content[1].href, 'https://e.com/blink:x');
});

test('the doc title and an image .title, which import reads as is, keep their words as before', () => {
  assert.equal(toAsciiDoc({ title: 'blink:x[y]', blocks: [p(t('p'))] }).split('\n')[0], '= blink:x[y]');
  assert.equal(fromAsciiDoc(toAsciiDoc({ title: 'blink:x[y]', blocks: [p(t('p'))] })).doc.title, 'blink:x[y]');
  const figure = toAsciiDoc({ blocks: [{ type: 'figure', child: { type: 'image', src: 'https://example.com/a.png' }, caption: 'blink:x[y]' }] });
  assert.equal(back(figure)[0].alt, 'blink:x[y]');
});

test('the edge is no character of code, nor of a run read as its words past the depth or the work budget', () => {
  const leaks = (value) => JSON.stringify(value).includes('\\u0001');
  // Code copies its words as written: {empty} there is nothing, as on main.
  const code = (value) => ({ type: 'code', value });
  assert.deepEqual(back('Run `a{empty}link:x[y]` now\n'), [p(t('Run '), code('alink:x[y]'), t(' now'))]);
  assert.deepEqual(back('`{empty}xref:a[b]`\n'), [p(code('xref:a[b]'))]);
  assert.deepEqual(back('``a{empty}link:x[y]``\n'), [p(code('alink:x[y]'))]);
  assert.deepEqual(back('`++a{empty}link:x[y]++`\n'), [p(code('alink:x[y]'))]);
  assert.deepEqual(back('`pass:c[a{empty}link:x[y\\]]`\n'), [p(code('alink:x[y]'))]);
  // A run nested past the depth cap is its words as written, with no edge in them.
  const deep = `${'[.underline]#'.repeat(99)}*b{empty}link:x[y]*${'#'.repeat(99)}\n`;
  const read = fromAsciiDoc(deep);
  assert.equal(leaks(read), false);
  assert.match(JSON.stringify(read.doc), /blink:x\[y\]/);
  // Past the work budget a run is its words as written, with no edge in them.
  for (const budget of [5, 20]) {
    const spent = fromAsciiDoc('a *b{empty}link:x[y]* c\n', { budget });
    assert.equal(leaks(spent), false, String(budget));
    assert.match(JSON.stringify(spent.doc), /blink:x\[y\]/, String(budget));
  }
  assert.deepEqual(fromAsciiDoc('a *b{empty}link:x[y]* c\n', { budget: 5 }).doc.blocks, [p(t('a *blink:x[y]* c'))]);
});

test('links just after words are written and read in linear time', () => {
  const N = 20_000;
  const content = [];
  for (let i = 0; i < N / 4; i++) content.push(t('a'), linked('b'));
  const adoc = underBudget(250, () => write(...content));
  const blocks = underBudget(250, () => back(adoc));
  assert.equal(blocks[0].content.filter((n) => n.type === 'link').length, N / 4);
  const words = 'a{empty}'.repeat(N) + 'alink:'.repeat(N) + 'x['.repeat(N);
  const read = underBudget(250, () => back(`${words}\n`));
  assert.equal(read.length, 1);
  const edges = '{empty}link:'.repeat(N) + 'x[y]';
  assert.equal(underBudget(250, () => back(`a${edges}\n`)).length, 1);
});
