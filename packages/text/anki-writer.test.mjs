// render --format anki writes a doc's flashcards as Anki's import text: the header lines, then a row a
// card (Front, Back, Section, Note type, Deck, Tags) from definition list items, headings that end in
// "?" and paragraphs with highlights as cloze cards. Doc text goes through one escape, so < > { } stay
// text and a tab or a line break never ends a row.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/anki.js';

const anki = (doc) => writer.format.write(doc, {});
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const terms = (...pairs) => ({ type: 'list', items: pairs.map(([term, def]) => ({ content: [t(term, ['bold'])], children: [p(...def)] })) });
const HEADER = '#separator:tab\n#html:true\n#notetype column:4\n#deck column:5\n#tags column:6\n';
const rows = (out) => out.split('\n').filter((l) => l !== '' && !l.startsWith('#'));

const DOC = {
  title: 'Harbour words',
  meta: { tags: ['sea words', 'harbour'] },
  blocks: [
    h(1, 'Harbour'),
    h(2, 'Fittings'),
    terms(['Bollard', [t('A short '), t('post', ['italic'])]], ['Cleat', [t('A fitting with '), t('two horns', ['bold'])]]),
    h(2, 'Why tie a spring line?'),
    p(t('To stop the boat moving fore and aft.')),
    p(t('See '), t('the guide', [{ type: 'link', href: 'https://example.com/a?b=1&c=2' }]), t('.')),
    h(2, 'Tides'),
    p(t('High water comes every '), t('12 hours', ['highlight']), t(', low water '), { type: 'highlight', children: [t('6 hours')] }, t(' after.')),
    p(t('A paragraph with no highlight makes no card.')),
    { type: 'divider' },
  ],
};

test('a definition list, a question heading and a paragraph with two highlights write the header and five rows', () => {
  const tags = 'Harbour words\tsea_words harbour';
  assert.equal(anki(DOC), `${HEADER}${[
    `Bollard\t<div>A short <i>post</i></div>\tHarbour › Fittings\tBasic\t${tags}`,
    `Cleat\t<div>A fitting with <b>two horns</b></div>\tHarbour › Fittings\tBasic\t${tags}`,
    `Why tie a spring line?\t<div>To stop the boat moving fore and aft.</div><div>See <a href="https://example.com/a?b=1&amp;c=2">the guide</a>.</div>\tHarbour\tBasic\t${tags}`,
    `High water comes every {{c1::12 hours}}, low water {{c2::6 hours}} after.\t\tHarbour › Tides\tCloze\t${tags}`,
  ].join('\n')}\n`);
  assert.equal(rows(anki(DOC)).length, 4);
  const more = { ...DOC, blocks: [...DOC.blocks, terms(['Fender', [t('A cushion')]])] };
  assert.equal(rows(anki(more)).length, 5);
  assert.ok(rows(anki(more)).every((r) => r.split('\t').length === 6));
});

test('a definition holding a tab, a line break, {{ }} and < > stays one escaped row', () => {
  const out = anki({ title: 'T <b>', blocks: [terms(['Sign {{c1::x}}', [t('a\tb\nc {{c1::x}} <script>alert(1)</script> "q"')]]), p(t('{{c9::no}} '), t('<i>', ['highlight']))] });
  const [def, cloze] = rows(out);
  assert.equal(def, 'Sign &#123;&#123;c1::x&#125;&#125;\t<div>a b c &#123;&#123;c1::x&#125;&#125; &lt;script&gt;alert(1)&lt;/script&gt; &quot;q&quot;</div>\t\tBasic\tT &lt;b&gt;\t');
  assert.equal(cloze, '&#123;&#123;c9::no&#125;&#125; {{c1::&lt;i&gt;}}\t\t\tCloze\tT &lt;b&gt;\t');
  assert.equal(out.split('\n').length, HEADER.split('\n').length + 2);
  assert.doesNotMatch(out, /<script|<i>/);
});

test('a doc with no cards writes the header and a notice', () => {
  const out = anki({ title: 'Plain', blocks: [h(2, 'Not a question'), p(t('Just words.'))] });
  assert.equal(out, `${HEADER}# No cards in this doc. Cards come from definition lists (a bold term over its definition), headings that end in ? and paragraphs with highlights\n`);
  assert.equal(anki({ blocks: [] }), out);
});

test('the deck falls back to the slug, and a row never starts with #', () => {
  const [row] = rows(anki({ slug: 'harbour-words', blocks: [h(2, '#1 rule?'), p(t('Safety'))] }));
  assert.equal(row, '&#35;1 rule?\t<div>Safety</div>\t\tBasic\tharbour-words\t');
});

test('render-only: it has no registry writer, so the writers-keep tests walk none of it', () => {
  assert.equal(writer.registry, undefined);
  assert.equal(writer.format.name, 'anki');
});

test('output is identical across two runs', () => {
  assert.equal(anki(DOC), anki(structuredClone(DOC)));
});
