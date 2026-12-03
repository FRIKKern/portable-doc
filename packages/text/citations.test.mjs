// citeDoc turns [@key] citations into numbered or author–year references with a References section,
// toLatex's bibliography option writes \cite{key}, and what comes from doc or references text stays
// words in every format.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { citeDoc, toDocBook, toLatex, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const c = (value) => ({ type: 'code', value });
const REFS = { title: 'References', blocks: [
  { type: 'paragraph', id: 'a', content: [t('Knuth (1984). The TeXbook. Addison-Wesley.')] },
  { type: 'paragraph', id: 'b', content: [t('Lamport (1994). LaTeX.')] },
] };
const DOC = { title: 'Paper', blocks: [
  { type: 'paragraph', content: [t('One '), c('[@a]'), t(', two '), c('[@b; @a]'), t(', three '), c('[-@b]'), t('.')] },
  { type: 'code', value: '[@a]' },
] };
const lines = (doc) => toPlainText(doc).split('\n').filter(Boolean);

test('numeric: [1] by first use, [2, 1], the year alone, and a References list of the two', () => {
  const r = citeDoc(DOC, REFS, { style: 'numeric' });
  assert.deepEqual(lines(r.doc), ['One [1], two [2, 1], three 1994.', '[@a]', 'References', '[1] Knuth (1984). The TeXbook. Addison-Wesley.', '[2] Lamport (1994). LaTeX.']);
  assert.deepEqual([...r.keys], ['a', 'b']);
  assert.deepEqual(r.missing, []);
  // Each label links to its entry's id; the code block is code, not a citation.
  assert.match(toMarkdown(r.doc), /\\\[\[2\]\(#ref-b\), \[1\]\(#ref-a\)\\\]/);
  assert.deepEqual(r.doc.blocks.slice(-2).map((b) => b.id), ['ref-a', 'ref-b']);
  assert.deepEqual(DOC.blocks[0].content[1], c('[@a]'), 'the doc given is not changed');
});

test('author-year: (Knuth 1984) and the references sorted, whatever the order of first use', () => {
  const doc = { blocks: [{ type: 'paragraph', content: [c('[@b]'), t(' and '), c('[see @a, p. 4]')] }] };
  const r = citeDoc(doc, REFS, { style: 'author-year' });
  assert.deepEqual(lines(r.doc), ['(Lamport 1994) and (see Knuth 1984, p. 4)', 'References', 'Knuth (1984). The TeXbook. Addison-Wesley.', 'Lamport (1994). LaTeX.']);
});

test('an unknown key keeps [@x] as written and is named once, with its path', () => {
  const doc = [{ type: 'paragraph', content: [c('[@x]'), t(' '), c('[@x; @a]')] }];
  const r = citeDoc(doc, REFS);
  assert.deepEqual(r.missing, [{ key: 'x', path: '/blocks/0/content' }]);
  assert.deepEqual(lines(r.doc), ['[@x] [@x; @a]']);
  assert.equal(r.doc, doc, 'with nothing cited, the doc is given back');
  assert.throws(() => citeDoc(doc, REFS, { style: 'apa' }), TypeError);
});

test('LaTeX with a bibliography writes \\cite{a} and the \\bibliography line; an unsafe key stays escaped', () => {
  const out = toLatex(DOC, { bibliography: { name: 'refs', keys: ['a', 'b'] } });
  assert.match(out, /One \\cite\{a\}, two \\cite\{b\}; \\cite\{a\}, three \\cite\{b\}\./);
  assert.match(out, /\\bibliographystyle\{plain\}\n\\bibliography\{refs\}\n\\end\{document\}/);
  const odd = toLatex([{ type: 'paragraph', content: [c('[@a%b]')] }], { body: true, bibliography: { name: '../x', keys: ['a%b'] } });
  assert.equal(odd, '\\texttt{[@a\\%b]}\n\n\\bibliographystyle{plain}\n\\bibliography{references}\n');
});

test('markup in the doc and the references stays words in every format', () => {
  const evil = '<script>x</script> *b* \\input{/etc/passwd} ]]> & $y$';
  const refs = { blocks: [{ type: 'paragraph', id: 'k', content: [t(`${evil} (2001). Title.`)] }] };
  const doc = { blocks: [{ type: 'paragraph', content: [c('[<b> @k, p. 4 & </b>]')] }] };
  const r = citeDoc(doc, refs, { style: 'author-year' });
  const latex = toLatex(r.doc);
  assert.doesNotMatch(latex, /\\input\{/);
  assert.match(latex, /\\textbackslash\{\}input\\\{\/etc\/passwd\\\}/);
  const md = toMarkdown(r.doc);
  assert.doesNotMatch(md, /(?<!\\)<(?:script|b)>/);
  assert.match(md, /\\<script>x\\<\/script> \\\*b\\\*/);
  const xml = toDocBook(r.doc);
  assert.doesNotMatch(xml, /<script>|<b>|]]>/);
  assert.match(xml, /&lt;b&gt; /);
});

test('a 2 MB doc of citations finishes under 1 s', () => {
  const para = { type: 'paragraph', content: [t('Words and words '), c('[@a]'), t(' more '), c('[@b; @a, p. 9]'), t(' and '), c('[@nope]')] };
  const blocks = Array.from({ length: 2_000_000 / JSON.stringify(para).length }, () => para);
  assert.ok(JSON.stringify(blocks).length >= 1_900_000);
  const r = underBudget(1000, () => citeDoc({ blocks }, REFS, { style: 'numeric' }));
  assert.equal(r.doc.blocks.length, blocks.length + 3);
  assert.deepEqual(r.missing.map((m) => m.key), ['nope']);
});
