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

test("a mark's own characters just before a split name see its backslash, so they open no mark", () => {
  const cases = [
    [['_a_link:x[1]'], '\\_a_\\link:x[1]\n'],
    [['*a*link:x[1]'], '\\*a*\\link:x[1]\n'],
    [['`a`link:x[1]'], '\\`a`\\link:x[1]\n'],
    [['*a*li', 'nk:x[y]'], '\\*a*\\link:x[y]\n'],
  ];
  for (const [leaves, want] of cases) {
    const adoc = write(...leaves.map((v) => t(v)));
    assert.equal(adoc, want, leaves.join('|'));
    assert.deepEqual(back(adoc), [p(t(leaves.join('')))], leaves.join('|'));
  }
  // Written as the same name in one leaf is.
  assert.equal(write(t('_a_link:x[y]')), '\\_a_\\link:x[y]\n');
});

test("a doc's own backslash just before a split name is &#92; and the name is still escaped after it", () => {
  for (const leaves of [['b\\li', 'nk:x[y]'], ['b\\link:x[1]'], ['\\link:x[1]'], ['b\\', 'link:x[y]']]) {
    const adoc = write(...leaves.map((v) => t(v)));
    assert.match(adoc, /&#92;\\link:x\[/, leaves.join('|'));
    assert.deepEqual(back(adoc), [p(t(leaves.join('')))], leaves.join('|'));
  }
  // The same as in one leaf.
  assert.equal(write(t('b\\link:x[y]')), 'b&#92;\\link:x[y]\n');
});

test('a name inside a bare address is the address, never escaped, and a scheme escaped in its leaf keeps the doc backslash', () => {
  // Italic address then [1]: the address import reads inside the italic stays whole, as main writes it.
  const italic = write(t('https://e.com/blink:x', ['italic']), t('[1]'));
  assert.equal(italic, '_https://e.com/blink:x_[1]\n');
  assert.equal(back(italic)[0].content[0].children[0].href, 'https://e.com/blink:x');
  // The doc's own backslash in words with a scheme and a [ ahead: the scheme is escaped, so there is no
  // address, and the backslash is &#92; with the name after it escaped, as in one leaf with [y].
  for (const value of ['https://e.com/b\\link:x[1]', 'https://e.com/b\\link:x[y]']) {
    const adoc = write(t(value));
    assert.equal(adoc, `\\https://e.com/b&#92;\\link:x[${value.at(-2)}]\n`, value);
    assert.deepEqual(back(adoc), [p(t(value))], value);
  }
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

test('a name in a later leaf is escaped seeing the address before it: escaped with its scheme, or left to an address import reads', () => {
  for (const leaves of [['ftp://', 'stem:[2]'], ['see https://e.com/', 'link:x[2]'], ['see https://e.com/', 'link:x[y]']]) {
    const adoc = write(...leaves.map((v) => t(v)));
    assert.doesNotMatch(adoc, /:\/\/\\/, leaves.join('|'));
    assert.deepEqual(back(adoc), [p(t(leaves.join('')))], leaves.join('|'));
  }
  // Inside an address import reads, a name is the address's: no backslash in its href.
  const adoc = write(t('see https://e.com/'), t('link:x'));
  assert.equal(adoc, 'see https://e.com/link:x\n');
  assert.equal(back(adoc)[0].content[1].href, 'https://e.com/link:x');
});

test('a scheme in a mark, or inside an address import reads, is left as main writes it, so the address reads back whole', () => {
  // Bold address then [1]: import reads the address in the bold's own words, and the [1] after them is
  // no link words of its, so its scheme stays as written and it reads back as that address.
  const bold = write(t('https://e.com/blink:x', ['bold']), t('[1]'));
  assert.equal(bold, '*https://e.com/blink:x*[1]\n');
  assert.equal(back(bold)[0].content[0].children[0].href, 'https://e.com/blink:x');
  // An address inside an address import reads is the outer one's: no backslash before it in the href.
  const italic = write(t('https://e.com/?next=https://x', ['italic']), t('[1]'));
  assert.equal(italic, '_https://e.com/?next=https://x_[1]\n');
  assert.equal(back(italic)[0].content[0].children[0].href, 'https://e.com/?next=https://x');
  // Not in a mark, with a [ after it, the outer scheme is escaped, and so the inner one as esc does in
  // one leaf with [y]: the words read back as written.
  for (const value of ['https://e.com/?next=https://x[1]', 'https://e.com/?next=https://x[y]']) {
    const adoc = write(t(value));
    assert.equal(adoc, `\\https://e.com/?next=\\https://x[${value.at(-2)}]\n`, value);
    assert.deepEqual(back(adoc), [p(t(value))], value);
  }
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
