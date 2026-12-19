// AsciiDoc and a macro just after a word: Asciidoctor opens link:, mailto: and xref: (and every other
// inline macro) after a letter or digit too, so blink:x[y] is the letter b and a link. toAsciiDoc
// writes a link just after a word that way, and fromAsciiDoc reads it back as the word and the link,
// not as the words blink: and a bare address. A doc's own blink:x[y] is written b\link:x[y] and reads
// back as those words. An address (https://…) still opens after no word, so ahttps://x[y] stays as is.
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

test('a link just after a letter, digit or _ reads back as that word and the link', () => {
  for (const before of ['a', 'é', '1', '_', 'go😀x']) {
    const adoc = write(t(before), linked('docs'));
    assert.equal(adoc, `${before}link:${href}[docs]\n`);
    assert.deepEqual(back(adoc), [p(t(before), link(t('docs')))], before);
  }
});

test('a marked link and a link inside a mark just after a word read back whole', () => {
  assert.deepEqual(back(write(t('see'), linked('the docs', ['bold']), t(' now'))), [
    p(t('see'), link({ type: 'strong', children: [t('the docs')] }), t(' now')),
  ]);
  assert.deepEqual(back('**see link:https://example.com/a[docs]**\n'), [p({ type: 'strong', children: [t('see '), link(t('docs'))] })]);
});

test('link:, mailto: and xref: open after a word as Asciidoctor reads them', () => {
  assert.deepEqual(back('alink:https://example.com/a[docs]\n'), [p(t('a'), link(t('docs')))]);
  assert.deepEqual(back('write tomailto:a@example.com[us]\n'), [p(t('write to'), { type: 'link', href: 'mailto:a@example.com', children: [t('us')] })]);
  assert.deepEqual(back('seexref:other.adoc[other]\n'), [p(t('see'), { type: 'link', href: './other.adoc', children: [t('other')] })]);
});

test("a doc's own macro words just after a word are written escaped and read back as those words", () => {
  for (const value of ['blink:x[y]', 'unlink:x[y] now', 'amailto:a@b.c[d]', 'axref:x[y]', 'aimage:x.png[y]', 'a link:x[y]', 'ahttps://x[y]']) {
    assert.deepEqual(back(write(t(value))), [p(t(value))], value);
  }
  assert.equal(write(t('blink:x[y]')), 'b\\link:x[y]\n');
  // An address opens after no word, so its scheme after one needs no escape.
  assert.equal(write(t('ahttps://x[y]')), 'ahttps://x[y]\n');
});

test("a doc's own macro words split across leaves or before a [n] are escaped in the run as written", () => {
  for (const leaves of [['blink:x[1]'], ['bli', 'nk:x[y]'], ['blink:', 'x[y]'], ['b', 'link:x[y]'], ['blink:x', '[y]']]) {
    const adoc = write(...leaves.map((v) => t(v)));
    assert.equal(adoc, `b\\link:x[${leaves.join('').endsWith('[1]') ? 1 : 'y'}]\n`, leaves.join('|'));
    assert.deepEqual(back(adoc), [p(t(leaves.join('')))], leaves.join('|'));
  }
  // Split by a footnote marker the doc's notes hold: the name before it is escaped, the footnote kept.
  const adoc = toAsciiDoc({ blocks: [p(t('blink:x[1]')), { type: 'footnote', notes: [{ text: 'n' }] }] });
  assert.equal(adoc, 'b\\link:xfootnote:fn-1[n]\n');
  // Our own link just after a word is never escaped.
  assert.equal(write(t('bli'), linked('nk')), `blilink:${href}[nk]\n`);
});

test("a doc's own name after its own _ or a mark's closing _ is escaped, the _ before it kept", () => {
  for (const value of ['_a_link:x[1]', '_a_link:x[y]']) {
    const adoc = write(t(value));
    assert.equal(adoc, `\\_a_\\link:x[${value.at(-2)}]\n`, value);
    assert.deepEqual(back(adoc), [p(t(value))], value);
  }
  const adoc = write(t('a', ['italic']), t('link:x[y]'));
  assert.equal(adoc, '_a_\\link:x[y]\n');
  assert.deepEqual(back(adoc), [p({ type: 'em', children: [t('a')] }, t('link:x[y]'))]);
});

// The macros import read before this change, after no word, import still reads as it did, so the
// writer leaves them as main writes them: a name after * ` a backslash or a space, an address's scheme.
const AS_MAIN = [
  [['*a*link:x[1]'], '*a*link:x[1]\n'],
  [['*a*li', 'nk:x[y]'], '*a*link:x[y]\n'],
  [['b\\li', 'nk:x[y]'], 'b&#92;link:x[y]\n'],
  [['b\\link:x[1]'], 'b&#92;link:x[1]\n'],
  [['\\link:x[1]'], '&#92;link:x[1]\n'],
  [['b\\', 'link:x[y]'], 'b&#92;\\link:x[y]\n'],
  [['https://e.com/b\\link:x[1]'], 'https://e.com/b\\link:x[1]\n'],
  [['https://e.com/?next=https://x[1]'], 'https://e.com/?next=https://x[1]\n'],
  [['ftp://', 'stem:[2]'], 'ftp://stem:[2]\n'],
  [['see https://e.com/', 'link:x[2]'], 'see https://e.com/link:x[2]\n'],
  [['see https://e.com/', 'link:x'], 'see https://e.com/link:x\n'],
];

test('a name after no word, and every scheme, are written as main writes them', () => {
  for (const [leaves, want] of AS_MAIN) assert.equal(write(...leaves.map((v) => t(v))), want, leaves.join('|'));
  // Inside an address import reads, a name is the address's: no backslash in its href.
  assert.equal(back(write(t('see https://e.com/'), t('link:x')))[0].content[1].href, 'https://e.com/link:x');
});

test('a name or scheme beside a mark, in an address or on a term line is written and read back as on main', () => {
  const cases = [
    // A name after a mark's closing _ needs its backslash, as import now opens it there; the closer stays
    // double where the name's own first letter would make it so, so no _ of its words closes it.
    [[t('_#', ['italic']), t('xref:[1]')], '___#__\\xref:[1]\n', [{ type: 'em', children: [t('_#')] }, t('xref:[1]')]],
    [[t('snake_^', ['italic']), t('mailto:'), t('[2]')], '__snake_^__\\mailto:[2]\n', [{ type: 'em', children: [t('snake_^')] }, t('mailto:[2]')]],
    [[t('*/', ['bold']), t('link:[1]')], '***/**link:[1]\n', [{ type: 'strong', children: [t('*/')] }, t('link:[1]')]],
    // A [ past the end of the mark the name is in gives it no words, so it needs no backslash.
    [[t('snake__irc://xref:', ['italic']), t('[1]')], '_snake&#95;&#95;irc://xref:_[1]\n', [{ type: 'em', children: [t('snake__irc://xref:')] }, t('[1]')]],
    // A term;; line import keeps as its words.
    [[t('irc://'), t('[1]'), t(';;')], 'irc://[1];;\n', [t('irc://[1];;')]],
    [[t('*', ['italic']), t('*ftp://[1]')], '_*_*ftp://[1]\n', null],
    [[t('ftp://#', ['bold']), t('#ftp://[2]')], '*ftp://#*#ftp://[2]\n', null],
    [[t('https://e.com/blink:x', ['bold']), t('[1]')], '*https://e.com/blink:x*[1]\n', null],
    [[t('https://e.com/?next=https://x', ['italic']), t('[1]')], '_https://e.com/?next=https://x_[1]\n', null],
    [[t('https://e.com/blink:x', ['italic']), t('[1]')], '_https://e.com/blink:x_[1]\n', null],
  ];
  for (const [content, want, read] of cases) {
    const adoc = write(...content);
    assert.equal(adoc, want, JSON.stringify(content));
    if (read) assert.deepEqual(back(adoc), [p(...read)], want);
  }
  // The addresses in marks read back whole, with no backslash in their href.
  assert.equal(back('*https://e.com/blink:x*[1]\n')[0].content[0].children[0].href, 'https://e.com/blink:x');
  assert.equal(back('_https://e.com/?next=https://x_[1]\n')[0].content[0].children[0].href, 'https://e.com/?next=https://x');
});

test('the doc title, which import reads as is, keeps its macro words as written', () => {
  for (const title of ['blink:x[y]', 'a link:x[y]']) {
    const adoc = toAsciiDoc({ title, blocks: [p(t('p'))] });
    assert.equal(adoc.split('\n')[0], `= ${title}`);
    assert.equal(fromAsciiDoc(adoc).doc.title, title);
  }
});

test("a doc's own _ or * just before an escaped name, inside a mark written with it, is a reference, so the mark holds", () => {
  const cases = [
    [t('snake_link:x[y]', ['italic']), '_snake&#95;\\link:x[y]_\n', 'em'],
    [t('_link:x[y]', ['italic']), '_&#95;\\link:x[y]_\n', 'em'],
    [t('a*link:x[y]', ['bold']), '*a&#42;\\link:x[y]*\n', 'strong'],
  ];
  for (const [leaf, want, type] of cases) {
    const adoc = write(leaf);
    assert.equal(adoc, want, leaf.value);
    assert.deepEqual(back(adoc), [p({ type, children: [t(leaf.value)] })], leaf.value);
  }
  // A name import reads no macro of (kbd:, stem:) is left as main writes it, so * then kbd:[2] in bold holds.
  assert.equal(write(t('*kbd:[2]', ['bold'])), '*\\*kbd:[2]*\n');
  assert.deepEqual(back(write(t('*kbd:[2]', ['bold']))), [p({ type: 'strong', children: [t('*kbd:[2]')] })]);
});

test("an image's .title, which import reads as is as its alt, keeps its macro words as written", () => {
  for (const caption of ['blink:x[y]', 'a link:x[y]']) {
    const adoc = toAsciiDoc({ blocks: [{ type: 'figure', child: { type: 'image', src: 'https://example.com/a.png' }, caption }] });
    assert.equal(adoc.split('\n')[0], `.${caption}`);
    assert.equal(back(adoc)[0].alt, caption);
  }
});

test('macro names just after words are written and read in linear time', () => {
  const N = 20_000;
  const value = 'alink:'.repeat(N) + 'x[y]';
  const content = [];
  for (let i = 0; i < N / 4; i++) content.push(t('a'), linked('b'));
  const adoc = underBudget(250, () => write(t(value)) + write(...content));
  const blocks = underBudget(250, () => [...back(write(t(value))), ...back(write(...content))]);
  assert.ok(adoc.length > N);
  assert.deepEqual(blocks[0], p(t(value)));
  assert.equal(blocks[1].content.filter((n) => n.type === 'link').length, N / 4);
  const split = [];
  for (let i = 0; i < N / 4; i++) split.push(t('bli'), t('nk:'));
  split.push(t('x[y]'));
  const splitAdoc = underBudget(250, () => write(...split));
  assert.equal(splitAdoc, `${'b\\link:'.repeat(N / 4)}x[y]\n`);
  const open = 'alink:'.repeat(N) + 'x['.repeat(N);
  const read = underBudget(250, () => back(`${open}\n`));
  assert.equal(read.length, 1);
});
