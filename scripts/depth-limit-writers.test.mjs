// Every writer here, the text writers and React's reader, nests as deep as validate's MAX_DEPTH:
// a doc MAX_DEPTH blocks deep (a list in each list item, or a callout in each callout's body)
// is written whole, and one level more, a doc validate refuses, keeps the MAX_DEPTH levels above
// and writes the one past them as the too-deep notice, once. The round-trip writer's Markdown of
// the deepest valid doc reads back as the same blocks. The editor's writers are Barkpark's,
// copied by the sync (decision 0012), and are held there. The chat messages are left out: they
// drop a level past MAX_DEPTH with no too-deep notice, and chat.test.mjs holds them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DEPTH, MAX_VALUE_DEPTH, validate, walkDepth } from '@portable-doc/validate';
import { TOO_DEEP } from '../packages/text/util.js';
import { WRITERS, chunkText } from './lib/writers.mjs';

const OURS = WRITERS.filter((w) => !w.package.includes('editor') && w.export !== 'toChatMessages');
const t = (value) => [{ type: 'text', value }];
const chains = {
  lists: (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'list', ordered: false, items: [{ content: t(`w${n - 1 - i}`), children: [b] }] }), { type: 'list', ordered: false, items: [t(`w${n}`)] }),
  callouts: (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'callout', tone: 'info', content: t(`w${n - 1 - i}`), slots: { body: [b] } }), { type: 'callout', tone: 'info', content: t(`w${n}`) }),
};
const count = (s, part) => s.split(part).length - 1;
// What a writer's output says: search chunks' JSON lines are read as their texts.
const said = (writer, output) => (writer.writes === 'jsonl' ? chunkText(output) : output);

test('each text writer and React write a doc MAX_DEPTH deep whole, and one level more as that, then the too-deep notice once', () => {
  // The writers this test walked when the registry was a hand-kept list, in that order; a writer added since
  // (its own file) is walked too, anywhere among them.
  const was = ['readable Markdown', 'plain text', 'LaTeX', 'Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc', 'DocBook', 'OPML', 'Jira', 'Typst', 'DITA', 'Textile', 'BBCode', 'RTF', 'SSML', 'MJML', 'reveal.js', 'search chunks', 'round-trip Markdown', 'HTML', 'HTML page', 'HTML with field and embed blocks'];
  assert.deepEqual(OURS.map((w) => w.name).filter((name) => was.includes(name)), was);
  for (const [shape, chain] of Object.entries(chains)) {
    const at = [chain(MAX_DEPTH)];
    const past = [chain(MAX_DEPTH + 1)];
    assert.deepEqual([validate(at).ok, validate(past).errors.map((e) => e.code)], [true, ['too_deep']], shape);
    for (const writer of OURS) {
      const label = `${writer.name}, ${shape}`;
      const whole = writer.write(at);
      const words = new Set(said(writer, whole.output).match(/\bw\d+\b/g));
      assert.equal(words.size, MAX_DEPTH, `${label} ${MAX_DEPTH} deep: every level's word`);
      assert.equal(count(whole.output, TOO_DEEP), 0, `${label} ${MAX_DEPTH} deep: no notice`);
      if (whole.readBack) assert.deepEqual(whole.readBack, at, `${label} ${MAX_DEPTH} deep: reads back`);
      const cut = said(writer, writer.write(past).output);
      assert.deepEqual([new Set(cut.match(/\bw\d+\b/g)).size, cut.includes(`w${MAX_DEPTH + 1}`), count(cut, TOO_DEEP)], [MAX_DEPTH, false, 1], `${label} ${MAX_DEPTH + 1} deep`);
    }
  }
});

// The text writers' flat text of an inline tree (inlineText in packages/text/inline.js: a
// wikilink's children, and an inline code node's old-named children, also read through the
// text-from-inline alias) counts one level for each list and each node, as validate counts a
// value's levels, against MAX_VALUE_DEPTH. The deepest valid doc of nested em under a wikilink,
// or under an inline code node's old children, is MAX_VALUE_DEPTH levels deep by walkDepth: each
// writer keeps every word of it. A doc deeper than validate allows keeps every word above the cap
// and the too-deep notice once. The marks path (flatten, inline.js), below, counts the same way.
// React's reader draws nested inline down to MAX_DEPTH; past it, it keeps the words flat and
// writes the notice once after them (its rows are below the marks path's).
const ems = (k) => [{ type: 'em', children: Array.from({ length: k - 1 }).reduce((kids, _, i) => [{ type: 'text', value: `w${k - 1 - i} ` }, { type: 'em', children: kids }], [{ type: 'text', value: `w${k}` }, { type: 'text', value: ' end' }]) }];
const flat = {
  'a wikilink': (k) => [{ type: 'paragraph', content: [{ type: 'wikilink', target: 'page', children: ems(k) }] }],
  "an inline code node's old children": (k) => [{ type: 'paragraph', content: [{ type: 'code', children: ems(k) }] }],
};
const wordsOf = (s) => new Set(Array.from(s.matchAll(/w(\d+)/g), (m) => Number(m[1])));
const textWriters = OURS.filter((w) => w.package === '@portable-doc/text' && w.name !== 'round-trip Markdown');
// The doc's own levels above the nested em: doc, paragraph, content, the wikilink or code node,
// its children, and the deepest em's text leaves at the bottom; two more for each em.
const DEEPEST_EM = (MAX_VALUE_DEPTH - 6) / 2;

test('the deepest valid doc of nested em under a wikilink or old code children is MAX_VALUE_DEPTH deep, and one em more is refused', () => {
  // The writers this test walked when the registry was a hand-kept list, in that order; a writer added since
  // (its own file) is walked too, anywhere among them.
  const was = ['readable Markdown', 'plain text', 'LaTeX', 'Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc', 'DocBook', 'OPML', 'Jira', 'Typst', 'DITA', 'Textile', 'BBCode', 'RTF', 'SSML', 'MJML', 'reveal.js', 'search chunks'];
  assert.deepEqual(textWriters.map((w) => w.name).filter((name) => was.includes(name)), was);
  for (const [shape, doc] of Object.entries(flat)) {
    assert.equal(walkDepth(doc(DEEPEST_EM)), MAX_VALUE_DEPTH, shape);
    assert.deepEqual([validate(doc(DEEPEST_EM)).ok, validate(doc(DEEPEST_EM + 1)).errors.map((e) => e.code)], [true, ['too_deep']], shape);
  }
});

for (const [shape, doc] of Object.entries(flat)) {
  for (const k of [51, DEEPEST_EM]) {
    test(`the text writers keep every word of ${shape} over ${k} nested em${k === DEEPEST_EM ? ', the deepest a valid doc has' : ''}`, () => {
      for (const writer of textWriters) {
        const out = said(writer, writer.write(doc(k)).output);
        assert.deepEqual([wordsOf(out).size, out.includes(`w${k}`), count(out, TOO_DEEP)], [k, true, 0], writer.name);
      }
    });
  }
  // The round-trip writer keeps a block in its own Markdown when that reads back as the same
  // blocks, compared through the import's old-name fold, which reads old code children as their
  // flat text. So such a doc is written as a code span, and every word reads back.
  if (shape.includes('old children')) {
    for (const k of [51, DEEPEST_EM]) {
      test(`the round-trip writer writes ${shape} over ${k} nested em as a code span, and every word reads back`, () => {
        const roundTrip = OURS.find((w) => w.name === 'round-trip Markdown');
        const { output, lost, readBack } = roundTrip.write(doc(k));
        const back = readBack[0].content[0];
        assert.deepEqual([output.startsWith('`'), output.includes('```portabledoc'), lost, readBack.length, back.type, wordsOf(back.value).size], [true, false, [], 1, 'code', k]);
      });
    }
  }
  test(`past MAX_VALUE_DEPTH, a doc validate refuses, the text writers keep every word of ${shape} above it and write the too-deep notice once`, () => {
    // The em holding word i has its children at level 2i of the flat text's count: the cap stops the
    // em holding word MAX_VALUE_DEPTH / 2. That em holds two text leaves, one level below its
    // children, so a cap one level deeper writes two notices, and one level shallower drops a word.
    const k = MAX_VALUE_DEPTH / 2;
    for (const writer of textWriters) {
      const out = said(writer, writer.write(doc(k)).output);
      assert.deepEqual([wordsOf(out).size, out.includes(`w${k}`), count(out, TOO_DEEP)], [k - 1, false, 1], writer.name);
    }
  });
}

// The marks path: a paragraph's own inline content, read by flatten (inline.js), counts one level
// for each list and each node against MAX_VALUE_DEPTH too. The deepest valid doc of nested em in a
// paragraph is MAX_VALUE_DEPTH levels deep by walkDepth: doc, paragraph, content and the deepest
// em's text leaves at the bottom, two more for each em.
const inParagraph = (k) => [{ type: 'paragraph', content: ems(k) }];
const DEEPEST_EM_IN_PARAGRAPH = (MAX_VALUE_DEPTH - 4) / 2;

test('the deepest valid doc of nested em in a paragraph is MAX_VALUE_DEPTH deep, and one em more is refused', () => {
  assert.equal(walkDepth(inParagraph(DEEPEST_EM_IN_PARAGRAPH)), MAX_VALUE_DEPTH);
  assert.deepEqual([validate(inParagraph(DEEPEST_EM_IN_PARAGRAPH)).ok, validate(inParagraph(DEEPEST_EM_IN_PARAGRAPH + 1)).errors.map((e) => e.code)], [true, ['too_deep']]);
});

for (const k of [60, DEEPEST_EM_IN_PARAGRAPH]) {
  test(`the text writers keep every word of a paragraph over ${k} nested em${k === DEEPEST_EM_IN_PARAGRAPH ? ', the deepest a valid doc has' : ''}`, () => {
    for (const writer of textWriters) {
      const out = said(writer, writer.write(inParagraph(k)).output);
      assert.deepEqual([wordsOf(out).size, out.includes(`w${k}`), count(out, TOO_DEEP)], [k, true, 0], writer.name);
    }
  });
}

// React's HTML: down to MAX_DEPTH nested em every em is drawn and there is no notice. Past it, down to
// the deepest valid doc, every word is kept and the notice is written once, after them.
const react = OURS.find((w) => w.name === 'HTML');
for (const k of [60, MAX_DEPTH, DEEPEST_EM_IN_PARAGRAPH]) {
  test(`React's HTML keeps every word of a paragraph over ${k} nested em${k > MAX_DEPTH ? ', then the too-deep notice once, after them' : ', with no notice'}`, () => {
    const html = react.write(inParagraph(k)).output;
    const notices = count(html, TOO_DEEP);
    assert.deepEqual([wordsOf(html).size, html.includes(`w${k}`), notices], [k, true, k > MAX_DEPTH ? 1 : 0]);
    if (notices) assert.ok(html.indexOf(TOO_DEEP) > html.indexOf(`w${k} end`), 'the notice comes after the words');
  });
}

test('past MAX_VALUE_DEPTH, a doc validate refuses, the text writers keep every word of a paragraph above it and write the too-deep notice once', () => {
  // As above: the cap stops the em holding word MAX_VALUE_DEPTH / 2, whose children sit at that level.
  const k = MAX_VALUE_DEPTH / 2;
  for (const writer of textWriters) {
    const out = said(writer, writer.write(inParagraph(k)).output);
    assert.deepEqual([wordsOf(out).size, out.includes(`w${k}`), count(out, TOO_DEEP)], [k - 1, false, 1], writer.name);
  }
});
