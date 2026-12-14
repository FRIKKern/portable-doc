// A raw tag (<script>, <style>) opened in a container (a link's label, a mark) and never closed
// there skips to the container's end only, where a close of it follows later in the page: its kept
// shape reads each container's children on their own. With no close after it, a browser's raw text
// runs to the end of the page, and the import hides the words after it too. Kept as text, a link
// shows what its kept shape shows: its safe address when the label gave no text, and the words
// after it a browser shows. Raw text that is really skipped (opened and closed outside any
// container) stays skipped, a link in it too, whole, when the closing tag sits after it. A mark
// opened in it loses its opening delimiter, so a closing tag in that mark ends the skip, as in a
// browser. So does a closing tag in such a link's label, where a browser reads the rest the same
// (#3107, #3109): a browser reads that link's anchor as raw text.
// Where the words decide a shape (an image's alt, a cite, a diagram's caption), an address is still
// no word.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEPTH, MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { NESTING_KEPT_AS_TEXT, readMarkdown } from './index.js';

const U = 'https://a.example';
const I = 'https://b.example/i.png';
const t = (value) => ({ type: 'text', value });
// The deepest marks a top-level paragraph keeps (packages/text/import-depth.test.mjs).
const DEEPEST_MARKS = Math.floor((MAX_VALUE_DEPTH - 5) / 2);
const marks = (n, inner) => Array.from({ length: n }).reduce((s, _, i) => `*m${n - i} ${s} m${n - i}*`, inner);
// `inner` in a list item n lists deep.
const lists = (n, inner) => [...Array.from({ length: n - 1 }, (_, i) => `${'  '.repeat(i)}- l${i}`), `${'  '.repeat(n - 1)}- ${inner}`].join('\n');
const json = (doc) => JSON.stringify(doc.blocks);
// The text a doc shows, its text nodes in order, whitespace runs as one space.
const textNodes = (v) => (Array.isArray(v) ? v.flatMap(textNodes) : v && typeof v === 'object' ? (v.type === 'text' ? [v.value] : Object.values(v).flatMap(textNodes)) : []);
const shown = (doc) => textNodes(doc.blocks).join('').replace(/\s+/g, ' ');
const codes = (doc) => doc.notices.map((n) => n.code);
const read = (md, label) => {
  const doc = readMarkdown(md);
  assert.deepEqual(validate({ blocks: doc.blocks }), { ok: true }, label);
  return doc;
};

const MARKS = [['em', '*'], ['strong', '**'], ['strikethrough', '~~']];
// A raw tag opened in a container and not closed there, as [markdown, the text kept as text]. As in
// a browser, the raw text runs past the container to its close: the words up to it are hidden (z),
// and with no close after it, all of them.
const OPENED = [
  [`[<style>](${U}) z </style> w`, `${U} w`],
  [`[<script>](${U}) z`, `${U}`],
  [`[x<script>y](${U}) z`, 'x'],
  [`[*<style>* x](${U}) z </style> w`, `${U} w`],
  ...MARKS.map(([, m]) => [`${m}<style>${m} z </style> w`, 'w']),
  ...MARKS.map(([, m]) => [`${m}a<script>b${m} z`, 'a']),
];
// Whether a browser hides the words after the container: no close of the tag follows.
const toEnd = (md) => !md.includes('</');
// A closing tag after a container inside raw text that is skipped, as [markdown, the text kept as text].
const SKIPPED = [
  [`a <style>[](${U})</style> b`, 'a  b'],
];
// A closing tag in a link opened inside raw text, as [markdown, the text kept as text].
const LINK_CLOSED = [
  [`x <style> [a</style>b](${U}) c </style> d`, 'x b c  d'],
  [`x <script> *[a</script>b*](${U}) c </script> d`, 'x b* c  d'],
];
// A closing tag in a mark opened inside raw text, as [markdown, the text kept as text].
const MARK_CLOSED = MARKS.map(([, m]) => [`x <style> ${m}a</style>b${m} c </style> d`, 'x b c  d']);

// Each place the import keeps inline content as text, as [name, markdown with `inner` in it,
// whether its text is kept past a limit] (as in empty-link-text.test.mjs).
const PLACES = [
  ['innermost of the deepest marks, as the node past them', (inner) => marks(DEEPEST_MARKS, inner), true],
  ['under the first mark past the deepest', (inner) => marks(DEEPEST_MARKS + 1, inner), true],
  ['in a list nested one past MAX_DEPTH', (inner) => lists(MAX_DEPTH + 1, inner), true],
  ['in a list nested past what the parser builds', (inner) => lists(MAX_DEPTH + 6, inner), true],
  ['in a quote that is a list item\'s text', (inner) => `- > ${inner}`, false],
  ['in a list inside a quote', (inner) => `> q\n>\n> - ${inner}`, false],
];

test('a link whose label opens a raw tag it never closes, kept as text, shows its address and the words after it, as its kept shape does', () => {
  // The raw text runs past the label to the close, as in a browser.
  assert.deepEqual(read(`[<style>](${U}) z </style> w`).blocks, [{ type: 'paragraph', content: [{ type: 'link', href: U, children: [t(U)] }, t(' w')] }]);
  // With none after it, a browser hides the rest of the page.
  assert.deepEqual(read(`[x<script>y](${U}) z`).blocks, [{ type: 'paragraph', content: [{ type: 'link', href: U, children: [t('x')] }] }]);
  for (const [place, md, past] of PLACES) {
    for (const [inner, want] of OPENED.slice(0, 4)) {
      const label = `${inner} ${place}`;
      const doc = read(md(inner), label);
      assert.ok(json(doc).includes(want), `${label}: ${json(doc).slice(-120)}`);
      assert.ok(!json(doc).includes(' z'), label);
      // A label that gave text shows no address, as the kept shape has the label.
      if (!want.startsWith(U)) assert.ok(!json(doc).includes(U), label);
      assert.deepEqual(codes(doc), past ? [NESTING_KEPT_AS_TEXT] : [], label);
    }
  }
  // A quote that is an item's text and only such a link is kept: it has the address. The close in
  // a later block hides the rest of this one.
  assert.deepEqual(read(`- > [<style>](${U}) z\n\n</style>`).blocks[0].items, [[t(U)]]);
  assert.deepEqual(read(`- > [<style>](${U}) z`).blocks[0].items, [[t(U)]]);
});

test('a raw tag opened in a mark ends with the mark, kept as text or not, as in its kept shape: em, strong and strikethrough', () => {
  for (const [type, m] of MARKS) {
    assert.deepEqual(read(`${m}<style>${m} z </style> w`).blocks, [{ type: 'paragraph', content: [t(' w')] }], type);
    assert.deepEqual(read(`${m}a<script>b${m} z\n\n</script>`).blocks, [{ type: 'paragraph', content: [{ type, children: [t('a')] }] }], type);
    // With no close after it, a browser hides the rest of the page.
    assert.deepEqual(read(`${m}a<script>b${m} z`).blocks, [{ type: 'paragraph', content: [{ type, children: [t('a')] }] }], type);
  }
  for (const [place, md, past] of PLACES) {
    for (const [inner, want] of OPENED.slice(4)) {
      const label = `${inner} ${place}`;
      const doc = read(md(inner), label);
      assert.ok(json(doc).includes(want), `${label}: ${json(doc).slice(-120)}`);
      assert.ok(!json(doc).includes(' z'), label);
      assert.deepEqual(codes(doc), past ? [NESTING_KEPT_AS_TEXT] : [], label);
    }
  }
});

test('a link inside raw text that is really skipped is skipped whole, kept as text or not, when the closing tag is after it', () => {
  assert.deepEqual(read(`- > a <style>[](${U})</style> b`).blocks[0].items, [[t('a  b')]]);
  for (const [place, md] of PLACES) {
    for (const [inner, want] of SKIPPED) {
      const label = `${inner} ${place}`;
      const doc = read(md(inner), label);
      assert.ok(json(doc).includes(want), `${label}: ${json(doc).slice(-120)}`);
      assert.ok(!json(doc).includes(U), label);
    }
  }
});

test('a closing tag in a link opened inside raw text ends the skip, kept as text or not, as in a browser, though a later close follows (#3109)', () => {
  // A browser reads `<style> <a href>a</style>b</a> c </style> d`: the anchor is style text, so
  // the style ends in its label, and the later close is a stray tag.
  for (const [inner, want] of LINK_CLOSED) assert.deepEqual(read(inner).blocks, [{ type: 'paragraph', content: [t(want)] }], inner);
  for (const [place, md] of PLACES) {
    for (const [inner, want] of LINK_CLOSED) {
      const label = `${inner} ${place}`;
      const doc = read(md(inner), label);
      // Inside a mark too: the raw text opened in it is read as the browser's tokens give it, past
      // the mark that a mark opened in the raw body pairs with (its words, not the marks' shape).
      assert.ok(shown(doc).includes(want.replace(/\s+/g, ' ')), `${label}: ${shown(doc).slice(-120)}`);
      assert.ok(!json(doc).includes(U), label);
    }
  }
});

test('a mark opened inside raw text loses its opening delimiter, kept as text or not: a closing tag in it ends the skip, as in a browser', () => {
  // A browser reads `<style> <em>a</style>b</em> c`: the style ends inside the mark, and its closing
  // delimiter is a tag, no text.
  for (const [inner, want] of MARK_CLOSED) assert.deepEqual(read(inner).blocks, [{ type: 'paragraph', content: [t(want)] }], inner);
  for (const [place, md] of PLACES) {
    for (const [inner, want] of MARK_CLOSED) {
      const label = `${inner} ${place}`;
      assert.ok(shown(read(md(inner), label)).includes(want.replace(/\s+/g, ' ')), label);
    }
  }
});

test('where the words decide a shape, a label\'s raw tag skips only to the label\'s end: alt, cite and caption read the words after it, never an address', () => {
  // An image's alt is its words: the link's address is none. Its HTML shows as written, as a
  // browser shows an alt (#3109).
  assert.deepEqual(read(`![a [<style>](${U}) b](${I})`).blocks, [{ type: 'image', src: I, alt: 'a <style> b' }]);
  // The words after the link place the dash; the cite shows the address, as an empty link's does.
  // A browser hides the words after the link, to the close in a later block or the end: the dash
  // and the link alone are no cite.
  assert.deepEqual(read(`> q\n>\n> — [<style>](${U}) Name\n\n</style>`).blocks, [{ type: 'blockquote', content: [t('q — '), { type: 'link', href: U, children: [t(U)] }] }]);
  assert.deepEqual(read(`> q\n>\n> — [<style>](${U}) Name`).blocks, [{ type: 'blockquote', content: [t('q — '), { type: 'link', href: U, children: [t(U)] }] }]);
  // The words after such a link are read whatever its label: a cite after a label with words, an alt
  // whose link's label opened a style.
  assert.equal(read(`> q\n>\n> — [x<script>y](${U}) z\n\n</script>`).blocks[0].cite, 'x');
  assert.equal(read(`> q\n>\n> — [x<script>y](${U}) z`).blocks[0].cite, 'x');
  assert.equal(read(`![[<style>](${U}) z </style> w](${I})`).blocks[0].alt, '<style> z </style> w');
  // "— " and such a link alone is no cite, as with an empty link.
  const alone = read(`> q\n>\n> — [<style>](${U})`).blocks;
  assert.deepEqual([alone.length, alone[0].cite], [1, undefined]);
  // A caption shows the address; the words after the link are hidden, to the close in a later block.
  const caption = read('```mermaid\ngraph TD\n```\n\n*Fig [<style>](' + U + ') z*\n\n</style>').blocks;
  assert.deepEqual(caption.map((b) => [b.type, b.caption]), [['diagram', `Fig ${U}`]]);
  const hidden = read('```mermaid\ngraph TD\n```\n\n*Fig [<style>](' + U + ') z*').blocks;
  assert.deepEqual(hidden.map((b) => [b.type, b.caption]), [['diagram', `Fig ${U}`]]);
  const bare = read('```mermaid\ngraph TD\n```\n\n*[<style>](' + U + ')*').blocks;
  assert.deepEqual(bare.map((b) => [b.type, b.caption]), [['diagram', undefined], ['paragraph', undefined]]);
});

test('every input above reads the same words kept as text as in its kept shape', () => {
  // The words a value shows: its text nodes' values in order (a link's address is its href, no word;
  // an empty link's text node is its address, as it shows), whitespace runs as one space.
  const texts = (v) => (Array.isArray(v) ? v.flatMap(texts) : v && typeof v === 'object' ? (v.type === 'text' ? [v.value] : Object.values(v).flatMap(texts)) : []);
  const words = (v) => (typeof v === 'string' ? v : texts(v).join('')).replace(/\s+/g, ' ').trim();
  for (const [inner, want] of [...OPENED, ...SKIPPED, ...LINK_CLOSED, ...MARK_CLOSED]) {
    const kept = words(read(inner).blocks);
    // The quote that is an item's text is read as text: the item's inline content.
    assert.equal(words(read(`- > ${inner}`).blocks[0].items[0]), kept, inner);
    assert.equal(words(want), kept, inner);
  }
});
