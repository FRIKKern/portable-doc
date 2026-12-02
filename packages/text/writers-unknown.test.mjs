// A doc from a newer app carries block and inline types an older reader does not know. Every text
// writer this package owns writes such a block's words, from its title, text, items and children
// in that order, as a paragraph or inline text of its format, wherever the block sits: at the top,
// in a list item, in a table cell and in a callout's body. So does an unknown inline node with
// children. None drops the words, none writes the block as data, none throws. Round-trip Markdown
// keeps the block whole in a portabledoc fence and lists it as lost, since import cannot splice
// that type back. The one path all read it by is unknownPieces (inline.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toAsciiDoc, toConfluence, toLatex, toMan, toMarkdown, toOrg, toPlainText, toRst, toWikitext } from './index.js';

const UNKNOWN = {
  type: 'timeline-x',
  title: 'Alpha',
  text: 'Bravo',
  items: ['Charlie', { text: 'Delta' }],
  children: [{ type: 'paragraph', content: [{ type: 'text', value: 'Echo' }] }],
};
const BLOCK_WORDS = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];
const INLINE = { type: 'glint-x', children: [{ type: 'text', value: 'Foxtrot' }] };

const text = (value) => ({ type: 'text', value });
const PLACES = {
  'at the top': [UNKNOWN],
  'in a list item': [{ type: 'list', items: [{ content: [text('Item')], children: [UNKNOWN] }] }],
  'in a table cell': [{ type: 'table', head: ['Head'], rows: [[[UNKNOWN]]] }],
  "in a callout's body": [{ type: 'callout', tone: 'info', content: [text('Note')], slots: { body: [UNKNOWN] } }],
};

const roundTrip = (blocks) => toMarkdown(blocks, { mode: 'round-trip' });
const WRITERS = {
  'readable Markdown': (blocks) => toMarkdown(blocks),
  'round-trip Markdown': (blocks) => roundTrip(blocks).markdown,
  'plain text': (blocks) => toPlainText(blocks),
  LaTeX: (blocks) => toLatex(blocks, { body: true }),
  AsciiDoc: (blocks) => toAsciiDoc(blocks),
  reStructuredText: (blocks) => toRst(blocks),
  Org: (blocks) => toOrg(blocks),
  wikitext: (blocks) => toWikitext(blocks),
  Confluence: (blocks) => toConfluence(blocks),
  'man page': (blocks) => toMan(blocks),
};

/** Where each of `words` stands in `out`, each after the one before, or the first one missing. */
function inOrder(out, words) {
  let at = 0;
  for (const w of words) {
    const found = out.slice(at).search(new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, 'u'));
    if (found === -1) return `${w} missing after offset ${at}`;
    at += found + w.length;
  }
  return 'in order';
}

for (const [place, blocks] of Object.entries(PLACES)) {
  test(`every text writer writes an unknown block's words ${place}, in order, never as data`, () => {
    for (const [name, write] of Object.entries(WRITERS)) {
      let out;
      assert.doesNotThrow(() => (out = write(blocks)), name);
      assert.equal(typeof out, 'string', name);
      assert.equal(inOrder(out, BLOCK_WORDS), 'in order', `${name}: ${out}`);
      // A readable writer writes words, never the block's type or its fields as JSON.
      if (name !== 'round-trip Markdown') assert.doesNotMatch(out, /timeline-x|"title":/, `${name}: ${out}`);
    }
  });
}

test('every text writer writes an unknown inline node with children as its words, in place', () => {
  const blocks = [{ type: 'paragraph', content: [text('Before '), INLINE, text(' after')] }];
  for (const [name, write] of Object.entries(WRITERS)) {
    let out;
    assert.doesNotThrow(() => (out = write(blocks)), name);
    assert.equal(inOrder(out, ['Before', 'Foxtrot', 'after']), 'in order', `${name}: ${out}`);
    if (name !== 'round-trip Markdown') assert.doesNotMatch(out, /glint-x/, `${name}: ${out}`);
  }
});

test('an unknown block is one paragraph of its words in plain text and readable Markdown', () => {
  assert.equal(toPlainText([UNKNOWN]), 'Alpha Bravo Charlie Delta Echo\n');
  assert.equal(toMarkdown([UNKNOWN]), 'Alpha Bravo Charlie Delta Echo\n');
  // A block with none of those fields still writes nothing.
  assert.equal(toPlainText([{ type: 'timeline-x', data: { a: 1 } }]), '');
});

test('round-trip Markdown keeps an unknown block whole in its portabledoc fence and lists it lost', () => {
  const { markdown, lost } = roundTrip([UNKNOWN]);
  assert.match(markdown, /portabledoc/);
  assert.deepEqual(lost, [{ path: '/blocks/0', id: null, type: 'timeline-x', reason: 'type' }]);
  // Import keeps the fence as code, its source the block whole, for a reader that knows the type.
  const code = fromMarkdown(markdown).find((b) => b.type === 'code');
  assert.ok(code, markdown);
  assert.deepEqual(JSON.parse(code.value), [UNKNOWN]);
});
