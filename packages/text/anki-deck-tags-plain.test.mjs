// toAnki writes the deck and tags columns as plain text, since Anki reads them as written and only the
// fields as HTML: a deck named Q&A <draft> is that deck, not Q&amp;A &lt;draft&gt;, and a tag R&D is R&D.
// A deck or tags column holding a " is a quoted CSV field, as Anki's own export writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/anki.js';

const anki = (doc) => writer.format.write(doc);
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const card = (meta = {}, title = undefined) => ({ ...(title === undefined ? {} : { title }), meta, blocks: [{ type: 'paragraph', content: [t('Tide every '), t('12 hours', ['highlight'])] }] });
const cols = (out) => out.trimEnd().split('\n').at(-1).split('\t');

test('a deck name keeps & < > \' { } as written', () => {
  const [, , , kind, deck] = cols(anki(card({}, "Q&A <draft> {it's}")));
  assert.equal(kind, 'Cloze');
  assert.equal(deck, "Q&A <draft> {it's}");
});

test('a tag keeps & and < > as written, spaces still as underscores', () => {
  const [, , , , , tags] = cols(anki(card({ tags: ['R&D', 'a <b>', "o'clock"] }, 'Sea')));
  assert.equal(tags, "R&D a_<b> o'clock");
});

test('a deck or tags column holding a " is one quoted field', () => {
  const row = anki(card({ tags: ['say "hi"'] }, '"Q" deck')).trimEnd().split('\n').at(-1);
  assert.equal(row, 'Tide every {{c1::12 hours}}\t\t\tCloze\t"""Q"" deck"\t"say_""hi"""');
});

test('the fields are still HTML: a field never holds a bare < or &', () => {
  const out = anki({ title: 'A&B', blocks: [{ type: 'paragraph', content: [t('x & <y> '), t('z', ['highlight'])] }] });
  assert.equal(cols(out)[0], 'x &amp; &lt;y&gt; {{c1::z}}');
});
