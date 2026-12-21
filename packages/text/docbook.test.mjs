// toDocBook writes a doc as a DocBook 5 article: nested sections by heading level with their ids,
// lists, tables, code, admonitions, links, figures, footnotes and equations, every piece of the
// doc's text escaped for XML. A small XML reader below parses each output, so markup a word made
// would fail to parse or show up as an element.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toDocBook } from './index.js';

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => {
  assert.doesNotMatch(s.replace(/&(?:amp|lt|gt|quot|apos|#\d+);/g, ''), /[<&]/, `a bare < or & in ${s}`);
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e) => ENTITY[e] ?? String.fromCodePoint(Number(e.slice(1))));
};
// A start tag, an end tag, an empty tag or text; anything else is no XML.
const TOKEN = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/y;
/** The one root element of an XML document, as { name, attrs, children }: tags closed in order, text and attributes unescaped. */
function parse(xml) {
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  assert.ok(xml.startsWith(head), 'the XML declaration');
  const body = xml.slice(head.length);
  const doc = { children: [] };
  const open = [doc];
  for (let at = 0; at < body.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(body);
    assert.ok(m, `not XML at ${body.slice(at, at + 40)}`);
    const [, close, name, attrs, empty, chars] = m;
    if (chars !== undefined) open.at(-1).children.push(unescape(chars));
    else if (close) assert.equal(open.pop().name, name, 'tags close in order');
    else {
      const el = { name, attrs: Object.fromEntries([...attrs.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unescape(v)])), children: [] };
      open.at(-1).children.push(el);
      if (!empty) open.push(el);
    }
  }
  assert.equal(open.length, 1, 'every element closed');
  assert.deepEqual(doc.children.filter((c) => typeof c === 'string' && c.trim() !== ''), [], 'no text outside the root');
  const roots = doc.children.filter((c) => typeof c !== 'string');
  assert.equal(roots.length, 1, 'one root');
  return roots[0];
}
const kids = (el) => el.children.filter((c) => typeof c !== 'string');
/** Every element named `name` in `el`, `el` too, in document order. */
const all = (el, name) => [...(el.name === name ? [el] : []), ...kids(el).flatMap((c) => all(c, name))];
const textOf = (el) => (typeof el === 'string' ? el : el.children.map(textOf).join(''));

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value, id) => ({ type: 'heading', level, content: [t(value)], ...(id ? { id } : {}) });

const DOC = {
  title: 'Harbour guide',
  meta: { lang: 'nb' },
  blocks: [
    p(t('Read this first.[1]')),
    h(1, 'Tides', 'tides'),
    p(t('See '), t('the moorings', [{ type: 'link', href: '#moorings' }]), t(', '), t('bold', ['bold']), t(' and '), t('the chart', [{ type: 'link', href: 'https://example.com/chart' }]), t('.[1]')),
    h(2, 'Moorings', 'moorings'),
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('Rope')], children: [{ type: 'list', task: true, items: [{ content: [t('Coiled')], checked: true }, { content: [t('Dry')] }] }] }, [t('Fenders')]] },
    { type: 'table', head: [[t('Pier')], [t('Depth')]], rows: [[[t('North')], [t('4 m')]]] },
    { type: 'code', lang: 'sh', value: 'tide --at 06:00 && echo "<ok>"\n' },
    h(3, 'Weather', 'weather'),
    { type: 'callout', tone: 'warning', title: 'Back up first', content: [t('Check the forecast.')] },
    { type: 'figure', caption: 'The north pier', child: { type: 'image', src: 'pier.png', alt: 'A long pier', width: 300 } },
    { type: 'equation', tex: '\\frac{h}{2}', display: true },
    h(1, 'Notes'),
    { type: 'footnote', notes: [{ text: 'Tide tables are local.' }] },
  ],
};

test('a doc with a title, nested sections, a list, a table, code, a warning, a figure and a footnote writes a DocBook 5 article that parses', () => {
  const out = toDocBook(DOC);
  const article = parse(out);
  assert.deepEqual([article.name, article.attrs.xmlns, article.attrs['xmlns:xlink'], article.attrs.version, article.attrs['xml:lang']], ['article', 'http://docbook.org/ns/docbook', 'http://www.w3.org/1999/xlink', '5.0', 'nb']);
  assert.equal(textOf(all(all(article, 'info')[0], 'title')[0]), 'Harbour guide');
  // Sections nest by level, each with its heading's id; the second h1 closes the first's.
  const top = kids(article).filter((c) => c.name === 'section');
  assert.deepEqual(top.map((s) => [s.attrs['xml:id'], textOf(kids(s)[0])]), [['tides', 'Tides'], [undefined, 'Notes']]);
  const moorings = kids(top[0]).find((c) => c.name === 'section');
  assert.equal(moorings.attrs['xml:id'], 'moorings');
  assert.equal(kids(moorings).find((c) => c.name === 'section').attrs['xml:id'], 'weather');
  // Lists: an orderedlist from 3 holding a checklist, one item checked.
  const ordered = all(article, 'orderedlist')[0];
  assert.equal(ordered.attrs.startingnumber, '3');
  const checklist = all(ordered, 'itemizedlist')[0];
  assert.deepEqual([checklist.attrs.role, ...kids(checklist).map((li) => li.attrs.role)], ['checklist', 'checked', 'unchecked']);
  // The table's head row in <thead>.
  const table = all(article, 'informaltable')[0];
  assert.deepEqual(all(all(table, 'thead')[0], 'entry').map(textOf), ['Pier', 'Depth']);
  assert.deepEqual(all(all(table, 'tbody')[0], 'entry').map(textOf), ['North', '4 m']);
  const [listing] = all(article, 'programlisting');
  assert.deepEqual([listing.attrs.language, textOf(listing)], ['sh', 'tide --at 06:00 && echo "<ok>"']);
  const [warning] = all(article, 'warning');
  assert.deepEqual([textOf(kids(warning)[0]), kids(warning)[0].name, textOf(kids(warning)[1])], ['Back up first', 'title', 'Check the forecast.']);
  const [fig] = all(article, 'figure');
  assert.equal(textOf(kids(fig)[0]), 'The north pier');
  assert.equal(textOf(all(fig, 'alt')[0]), 'A long pier');
  assert.deepEqual(all(fig, 'imagedata')[0].attrs, { fileref: 'pier.png', contentwidth: '300px' });
  // A link to a section is a linkend; another address an xlink:href.
  assert.deepEqual(all(article, 'link').map((l) => [l.attrs.linkend, l.attrs['xlink:href'], textOf(l)]), [['moorings', undefined, 'the moorings'], [undefined, 'https://example.com/chart', 'the chart']]);
  // The note at its first marker, a footnoteref at the next; the footnote block writes nothing more.
  const [note] = all(article, 'footnote');
  assert.deepEqual([note.attrs['xml:id'], textOf(note)], ['fn-1', 'Tide tables are local.']);
  assert.deepEqual(all(article, 'footnoteref').map((r) => r.attrs.linkend), ['fn-1']);
  assert.equal(out.split('Tide tables are local.').length, 2, 'the note once');
  assert.equal(textOf(all(all(article, 'equation')[0], 'mathphrase')[0]), '\\frac{h}{2}');
});

test('text holding <, & and ]]>, and quotes in an address, a title and an alt, are escaped: no word makes an element', () => {
  const words = 'a < b & c ]]> d <para>e</para> &amp; "f"';
  const out = toDocBook({ title: words, meta: { lang: 'en" onload="x' }, blocks: [
    h(2, words, 'x" y'),
    p(t(words), t('link', [{ type: 'link', href: 'https://example.com/?a=1&b="2"' }])),
    { type: 'callout', tone: 'tip', title: words, content: [t(words)] },
    { type: 'image', src: 'https://example.com/a.png', alt: words },
    { type: 'image', src: 'javascript:alert(1)', alt: 'unsafe' },
    { type: 'code', lang: 'x" y', value: words },
  ] });
  assert.ok(out.includes('a &lt; b &amp; c ]]&gt; d &lt;para&gt;e&lt;/para&gt; &amp;amp; &quot;f&quot;'), out);
  const article = parse(out);
  assert.equal(article.attrs['xml:lang'], undefined, 'a language that is no tag is left out');
  assert.equal(all(article, 'section')[0].attrs['xml:id'], undefined, 'an id that is no XML name is left out');
  for (const name of ['title', 'para', 'alt', 'programlisting']) assert.ok(all(article, name).some((el) => textOf(el) === words), name);
  assert.equal(all(article, 'link')[0].attrs['xlink:href'], 'https://example.com/?a=1&b="2"');
  assert.deepEqual(all(article, 'imagedata').map((i) => i.attrs.fileref), ['https://example.com/a.png']);
  assert.doesNotMatch(out, /javascript:/);
  assert.deepEqual(all(article, 'para').filter((el) => kids(el).length).map((el) => kids(el).map((c) => c.name)), [['link']], 'the only element in a paragraph is the link');
});

test('a 2 MB doc of markup, every heading level and footnote markers is written in under 1 s of CPU, and parses', () => {
  const evil = '<x a="1"> & ]]> "q" [1] ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 150) blocks.push(h((i % 6) + 1, `${evil}${i}`, `s${i}`), p(t(`${evil.repeat(3)} w${i}`)));
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toDocBook({ title: evil, blocks }));
  const article = parse(out);
  assert.equal(all(article, 'section').length, (blocks.length - 1) / 2);
  assert.equal(all(article, 'footnote').length, 1);
});

test('a title, heading, alt, cell or note holding a long run of spaces is written in linear time, the run kept', () => {
  const text = (s) => [{ type: 'text', value: s }];
  const doc = (s) => ({
    title: s,
    meta: { author: s },
    blocks: [
      { type: 'heading', level: 1, content: text(s) },
      { type: 'image', src: 'https://x.test/a.png', alt: s },
      { type: 'table', rows: [[s]] },
      { type: 'footnote', notes: [{ text: s }] },
    ],
  });
  // A run of white space holding a line break is one space; a run without one is kept as written.
  const small = toDocBook(doc('a  b \n\t c'));
  assert.equal(small.split('a  b c').length - 1, 6, small);
  parse(small);
  // 200k spaces read once each, not once per space (on the old /\s*\n\s*/g, seconds).
  const spaces = ' '.repeat(200_000);
  const out = underBudget(300, () => toDocBook(doc(`a${spaces}b`)));
  assert.equal(out.split(`a${spaces}b`).length - 1, 6);
  parse(out);
});

test('code, a code tab or a diff holding a long run of line ends is written in linear time, only its last ones cut', () => {
  const doc = (s) => ({
    blocks: [
      { type: 'code', value: s, lang: 'js' },
      { type: 'code-tabs', tabs: [{ label: 'T', value: s }] },
      { type: 'diff', diff: s },
    ],
  });
  const listings = (s) => all(parse(toDocBook(doc(s))), 'programlisting').map((el) => el.children.filter((c) => typeof c === 'string').join(''));
  // Only the last line ends go; a carriage return before them is kept, as &#13;.
  assert.deepEqual(listings('a\n\nb\n\n\n'), ['a\n\nb', 'a\n\nb', 'a\n\nb']);
  assert.deepEqual(listings('a\r\n\r\n'), ['a\r\n\r', 'a\r\n\r', 'a\r\n\r']);
  assert.equal(toDocBook(doc('\n\n\n')), toDocBook(doc('')));
  // 100k line ends with no end after them: each read once, not once per line end (on the old /\n+$/, seconds).
  const run = '\n'.repeat(100_000);
  const out = underBudget(250, () => toDocBook(doc(`a${run}b${run}`)));
  assert.equal(out.split(`a${run}b</programlisting>`).length - 1, 3);
  parse(out);
});
