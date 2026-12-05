// render --format anki writes a doc as an Anki import file: header lines, then one card a row of
// Front, Back, Section, Note type, Deck and Tags. A definition list's items, a heading that ends in "?"
// and a paragraph with highlighted words make cards; doc text is HTML-escaped, braces too, so only the
// writer's own {{c1::}} opens a cloze and a row stays one line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/anki.js';

const anki = (doc) => writer.format.write(doc, {});
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });
const HEADER = '#separator:tab\n#html:true\n#notetype column:4\n#deck column:5\n#tags column:6\n';
const rowsOf = (out) => out.slice(HEADER.length).split('\n').filter(Boolean).map((row) => row.split('\t'));

const DOC = {
  title: 'Harbour terms',
  meta: { tags: ['sailing', 'port rules'] },
  blocks: [
    h(2, 'Words'),
    { type: 'list', items: [
      { content: [t('Bollard', ['bold'])], children: [p(t('A short post to tie a line to.'))] },
      { content: [t('Fender', ['bold'])], children: [p(t('A cushion between hull and quay, see '), t('the guide', [{ type: 'link', attrs: { href: 'https://example.com/fenders' } }]), t('.'))] },
      { content: [t('Cleat', ['bold'])], children: [p(t('A '), t('two-horned', ['italic']), t(' fitting.'))] },
    ] },
    h(2, 'Why moor stern-to?'),
    p(t('It saves space on the quay.')),
    p(t('Run '), t('moor --stern', ['code']), t(' to log it.')),
    h(3, 'Recall'),
    p(t('High water comes every '), t('12 hours', ['highlight']), t(' and the pilot boards at '), t('the outer buoy', ['highlight']), t('.')),
    { type: 'paragraph', text: 'No highlight here, so no card.' },
  ],
};

test('a definition list, a question heading with two paragraphs and a paragraph with two highlights write the header and five rows', () => {
  const out = anki(DOC);
  assert.ok(out.startsWith(HEADER));
  assert.deepEqual(rowsOf(out), [
    ['Bollard', '<p>A short post to tie a line to.</p>', 'Words', 'Basic', 'Harbour terms', 'sailing port_rules'],
    ['Fender', '<p>A cushion between hull and quay, see <a href="https://example.com/fenders">the guide</a>.</p>', 'Words', 'Basic', 'Harbour terms', 'sailing port_rules'],
    ['Cleat', '<p>A <i>two-horned</i> fitting.</p>', 'Words', 'Basic', 'Harbour terms', 'sailing port_rules'],
    ['Why moor stern-to?', '<p>It saves space on the quay.</p><p>Run <code>moor --stern</code> to log it.</p>', '', 'Basic', 'Harbour terms', 'sailing port_rules'],
    ['High water comes every {{c1::12 hours}} and the pilot boards at {{c2::the outer buoy}}.', '', 'Why moor stern-to? › Recall', 'Cloze', 'Harbour terms', 'sailing port_rules'],
  ]);
});

test('a definition holding a tab, a line break, {{ }} and < > stays one escaped row', () => {
  const out = anki({ title: 'T', blocks: [{ type: 'list', items: [{ content: [t('<b>{{c9::x}}</b>', ['bold'])], children: [p(t('a\tb\nc {{c1::d}} <script>e</script> #f'))] }] }] });
  const rows = rowsOf(out);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].length, 6);
  assert.equal(rows[0][0], '&lt;b&gt;&#123;&#123;c9::x&#125;&#125;&lt;/b&gt;');
  assert.equal(rows[0][1], '<p>a b<br>c &#123;&#123;c1::d&#125;&#125; &lt;script&gt;e&lt;/script&gt; &#35;f</p>');
  assert.doesNotMatch(out, /\{\{|<script|<\/?b>/);
});

test('a doc with no cards writes the header and a notice, and an untitled doc goes to the Default deck', () => {
  const out = anki({ blocks: [h(2, 'Intro'), p(t('Tides turn twice a day.'))] });
  assert.equal(out, `${HEADER}# No cards: Anki cards come from definition lists (a bold term over its definition), headings that end in "?" and paragraphs with highlighted words\n`);
  assert.match(anki({ blocks: [{ type: 'heading', level: 2, text: 'Why?' }, p(t('Because.'))] }), /\tBasic\tDefault\t\n$/);
});

test('the output is the same over two runs', () => {
  assert.equal(anki(structuredClone(DOC)), anki(structuredClone(DOC)));
});
