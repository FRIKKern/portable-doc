// Word import keeps numbers and structure: a list that goes on after other words goes on with its next number, an
// equation is TeX or words that mean the same, raised and lowered text is marked, and quotes, checkboxes, fields that
// are links and signs from symbol fonts come in as what they are.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toDocx } from './docx.js';
import { readDocx } from './docx-import.js';
import { zip } from './zip.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
const text = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const r = (words, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${words}</w:t></w:r>`;
const p = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const li = (words, numId = 1, level = 0, more = '') => p(words && r(words), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>${more}`);
const table = (cell) => `<w:tbl><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>`;
const lvl = (level, format, words, more = '') => `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${more}<w:lvlText w:val="${words}"/></w:lvl>`;
const numbering = `<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0">${lvl(0, 'decimal', '%1.')}${lvl(1, 'lowerLetter', '%2.')}${lvl(2, 'decimal', '%3.', '<w:lvlRestart w:val="0"/>')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1">${lvl(0, 'bullet', '☐')}</w:abstractNum><w:abstractNum w:abstractNumId="2">${lvl(0, 'bullet', '•')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>
<w:num w:numId="4"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="5"><w:abstractNumId w:val="2"/></w:num></w:numbering>`;
const style = (id, name, more = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${more}</w:style>`;
const styles = `<w:styles ${W}>${style('Title', 'Title')}${style('Quote', 'Quote')}${style('Sterktsitat', 'Intense Quote')}${style('Mine', 'My words', '<w:basedOn w:val="Quote"/>')}${style('Heading1', 'heading 1', '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>')}</w:styles>`;
const read = (body, extra = []) => {
  const got = readDocx(zip([{ name: 'word/document.xml', data: `<w:document ${W}><w:body>${body}</w:body></w:document>` }, { name: 'word/styles.xml', data: styles }, { name: 'word/numbering.xml', data: numbering }, ...extra]));
  assert.equal(got.error, undefined);
  assert.deepEqual(validate(got.doc), { ok: true });
  return { blocks: got.doc.blocks, title: got.doc.title, said: got.notices.map((n) => n.fix) };
};
const plain = (content) => content.map((n) => n.value ?? plain(n.children)).join('');
// Each list as its number and words, 3 Take out, a list inside it in brackets; other blocks as their words.
const shape = (blocks) => blocks.map((b) => (b.type === 'list' ? b.items.map((item, i) => `${b.ordered ? (b.start ?? 1) + i : '-'} ${plain(item.content)}${item.children ? ` [${shape(item.children)}]` : ''}`).join(', ') : b.type === 'table' ? 'table' : plain(b.content))).join(' | ');

test('a numbered list goes on with its next number after a paragraph, a table, an equation and a sub-list', () => {
  assert.equal(shape(read(li('Close') + li('Open') + p(r('Wait.')) + li('Take out') + li('Rinse')).blocks), '1 Close, 2 Open | Wait. | 3 Take out, 4 Rinse');
  assert.equal(shape(read(li('A') + table(p(r('x'))) + li('B')).blocks), '1 A | table | 2 B');
  assert.equal(shape(read(li('A') + li('a', 1, 1) + p(r('Wait.')) + li('b', 1, 1) + li('B') + li('a', 1, 1)).blocks), '1 A [1 a] | Wait. | 2 b | 2 B [1 a]');
});

test('a list that starts again starts again: a new numId, a startOverride, a sub-list under a new item', () => {
  assert.equal(shape(read(li('A') + li('B') + p(r('Wait.')) + li('C', 2) + li('D', 3) + p(r('Wait.')) + li('E', 3)).blocks), '1 A, 2 B | Wait. | 1 C | 1 D | Wait. | 2 E');
  assert.equal(shape(read(li('A') + li('a', 1, 1) + li('B') + li('b', 1, 1)).blocks), '1 A [1 a], 2 B [1 b]');
  // Level 2 has lvlRestart 0: it never starts again.
  assert.equal(shape(read(li('A') + li('x', 1, 2) + li('B') + li('y', 1, 2)).blocks), '1 A [1 x], 2 B [2 y]');
});

test('an empty numbered paragraph and a numbered heading take a number, as in Word; one whose deletion is tracked does not', () => {
  assert.equal(shape(read(li('A') + li('') + li('C')).blocks), '1 A | 3 C');
  assert.equal(shape(read(li('A') + li('', 1, 0, '<w:rPr><w:del/></w:rPr>') + li('B')).blocks), '1 A, 2 B');
  const heading = (words) => p(r(words), '<w:pStyle w:val="Heading1"/>');
  assert.equal(shape(read(heading('One') + li('a', 1, 1) + li('b', 1, 1) + heading('Two') + li('c', 1, 1)).blocks), 'One | 1 a, 2 b | Two | 1 c');
});

test('a numbered list in a table cell keeps its words, is counted, and has a notice for its numbers', () => {
  const got = read(li('A') + table(li('B') + li('C')) + li('D'));
  assert.equal(shape(got.blocks), '1 A | table | 4 D');
  assert.deepEqual(got.said, ['2 × a list number in a table cell left out']);
});

const mr = (words, props = '') => `<m:r>${props ? `<m:rPr>${props}</m:rPr>` : ''}<m:t xml:space="preserve">${words}</m:t></m:r>`;
const m = (name, ...parts) => `<m:${name}>${parts.map(([k, inner]) => `<m:${k}>${inner}</m:${k}>`).join('')}</m:${name}>`;
const frac = (a, b, pr = '') => m('f', ['fPr', pr], ['num', a], ['den', b]);
const sup = (e, s) => m('sSup', ['e', e], ['sup', s]);
const math = (inner) => `<m:oMath>${inner}</m:oMath>`;
const chr = (name, value) => `<m:${name} m:val="${value}"/>`;

const EQUATIONS = [
  ['a half', frac(mr('1'), mr('2')), '1/2', '\\frac{1}{2}'],
  ['a power', mr('E=m') + sup(mr('c'), mr('2')), 'E=mc²', 'E=mc^{2}'],
  ['sums over and under a line', frac(mr('a+b'), mr('2') + mr('x')), '(a+b)/(2x)', '\\frac{a+b}{2x}'],
  ['a number before a half', mr('2') + frac(mr('1'), mr('2')) + mr('x'), '2(1/2)x', '2\\frac{1}{2}x'],
  ['a fraction in a fraction', frac(frac(mr('1'), mr('2')), mr('3')), '(1/2)/3', '\\frac{\\frac{1}{2}}{3}'],
  ['a power with a sum before it, and of a power', sup(mr('a+b'), mr('n')) + mr('=') + sup(sup(mr('x'), mr('2')), mr('k+1')), 'a+bⁿ=(x²)^(k+1)', '{a+b}^{n}={x^{2}}^{k+1}'],
  ['a low and a high sign', m('sSubSup', ['e', mr('x')], ['sub', mr('i')], ['sup', mr('2')]) + mr('+') + m('sSub', ['e', mr('H')], ['sub', mr('2')]), 'x_i²+H₂', 'x_{i}^{2}+H_{2}'],
  ['roots', m('rad', ['radPr', chr('degHide', 1)], ['deg', ''], ['e', mr('a+b')]) + mr('+') + m('rad', ['deg', mr('3')], ['e', mr('x')]) + mr('+') + m('rad', ['deg', mr('n')], ['e', mr('x')]), '√(a+b)+∛x+x^(1/n)', '\\sqrt{a+b}+\\sqrt[{3}]{x}+\\sqrt[{n}]{x}'],
  ['a sum', m('nary', ['naryPr', chr('chr', '∑')], ['sub', mr('i=1')], ['sup', mr('n')], ['e', m('sSub', ['e', mr('x')], ['sub', mr('i')])]), '∑_(i=1)ⁿ x_i', '\\sum_{i=1}^{n} x_{i}'],
  ['parentheses, and a system open to the right', m('d', ['e', frac(mr('1'), mr('2'))]) + mr('=') + m('d', ['dPr', chr('begChr', '{') + chr('endChr', '')], ['e', m('eqArr', ['e', mr('x&amp;=1')], ['e', mr('y&amp;=2')])]), '(1/2)={x=1; y=2', '\\left(\\frac{1}{2}\\right)=\\left\\{\\begin{aligned}x&=1 \\\\ y&=2\\end{aligned}\\right.'],
  ['a matrix', m('d', ['e', m('m', ['mr', m('e', ['r', '<m:t>1</m:t>']) + '<m:e><m:r><m:t>2</m:t></m:r></m:e>'], ['mr', '<m:e><m:r><m:t>3</m:t></m:r></m:e><m:e><m:r><m:t>4</m:t></m:r></m:e>'])]), '(1, 2; 3, 4)', '\\left(\\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix}\\right)'],
  ['a function and a limit', m('func', ['fName', mr('sin', chr('sty', 'p'))], ['e', mr('2x')]) + mr('+') + m('func', ['fName', m('limLow', ['e', mr('lim', chr('sty', 'p'))], ['lim', mr('x→0')])], ['e', mr('x')]), 'sin(2x)+lim_(x→0) x', '\\sin 2x+\\lim_{x\\to 0} x'],
  ['accents', m('acc', ['accPr', chr('chr', '\u20d7')], ['e', mr('v')]) + mr('=') + m('bar', ['barPr', chr('pos', 'top')], ['e', mr('x')]), 'v\u20d7=x\u0305', '\\vec{v}=\\overline{x}'],
  ['signs, Greek and words', mr('α≤50%×β, ') + mr('hvis x & y'.replace('&', '&amp;'), '<m:nor/>'), 'α≤50%×β, hvis x & y', '\\alpha \\leq 50\\%\\times \\beta , \\text{hvis x \\& y}'],
];

test('an equation among words is words that mean the same, and alone in its paragraph an equation block', () => {
  for (const [name, omml, words, tex] of EQUATIONS) {
    const among = read(p(r('Se: ') + math(omml) + r('.')));
    assert.equal(plain(among.blocks[0].content), `Se: ${words}.`, name);
    assert.deepEqual(among.said, [], name);
    for (const alone of [math(omml), `<m:oMathPara>${math(omml)}</m:oMathPara>`]) assert.deepEqual(read(p(alone)), { blocks: [{ type: 'equation', tex, display: true }], title: undefined, said: [] }, name);
  }
});

test('a number and the fraction after it do not run together; a list, a heading and a cell keep an equation as words', () => {
  const half = math(frac(mr('1'), mr('2')));
  assert.equal(plain(read(p(r('Vent 2') + half + r(' time'))).blocks[0].content), 'Vent 2 1/2 time');
  const numbered = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
  assert.equal(shape(read(p(half, numbered) + p(half, '<w:outlineLvl w:val="1"/>')).blocks), '1 1/2 | 1/2');
  assert.deepEqual(read(table(p(half))).blocks[0].rows, [[[text('1/2')]]]);
});

test('an equation that cannot be read whole keeps its words, with a notice', () => {
  const stack = math(mr('A') + frac(mr('n'), mr('k'), chr('type', 'noBar')));
  const among = read(p(r('Se ') + stack));
  assert.deepEqual([plain(among.blocks[0].content), among.said], ['Se An k', ['1 × part of an equation (its words kept) left out']]);
  const unknown = read(p(math(mr('a') + '<m:novel><m:e><m:r><m:t>b</m:t></m:r></m:e></m:novel>')));
  assert.deepEqual([unknown.blocks, unknown.said], [[{ type: 'paragraph', content: [text('ab')] }], ['1 × part of an equation (its words kept) left out']]);
});

// What a run of an equation holds besides its words: [name, the equation, its words, its TeX or null when it stays words, the notice].
const inRun = (inner) => `<m:r>${inner}</m:r>`;
const [TAB, BR, CR, HYPHEN, COMMENT] = ['<w:tab/>', '<w:br/>', '<w:cr/>', '<w:noBreakHyphen/>', '<w:commentReference w:id="0"/>'].map(inRun);
const LEFT_OUT = '1 × part of an equation (its words kept) left out';
const IN_RUNS = [
  ['a line break', mr('x=1') + BR + mr('2=y'), 'x=1 2=y', 'x=1\\;2=y'],
  ['a carriage return', mr('x=1') + CR + mr('2=y'), 'x=1 2=y', 'x=1\\;2=y'],
  ['a tab', mr('1') + TAB + mr('2'), '1 2', '1\\;2'],
  ['a tab within one run', inRun('<m:t>1</m:t><w:tab/><m:t>2</m:t>'), '1 2', '1\\;2'],
  ['a tab in a fraction', frac(mr('1') + TAB + mr('2'), mr('3')) + TAB + mr('4'), '(1 2)/3 4', '\\frac{1\\;2}{3}\\;4'],
  ['a tab in a raised part', sup(mr('x'), mr('1') + TAB + mr('2')), 'x^(1 2)', 'x^{1\\;2}'],
  ['a hyphen that does not break', mr('a') + HYPHEN + mr('b'), 'a-b', 'a-b'],
  ['a comment', mr('x=1') + COMMENT, 'x=1', 'x=1', '1 × a comment left out'],
  ['the mark of where a page ended', inRun('<w:lastRenderedPageBreak/><m:t>x=1</m:t>'), 'x=1', 'x=1'],
  ['a mark it has no reading for', mr('a') + inRun('<w:ptab/>') + mr('b'), 'ab', null, LEFT_OUT],
];

for (const [name, omml, words, tex, notice] of IN_RUNS) {
  test(`${name} in an equation's run is read, or has a notice, among words and alone`, () => {
    const said = notice ? [notice] : [];
    const among = read(p(r('Se: ') + math(omml) + r('.')));
    assert.deepEqual([among.blocks, among.said], [[{ type: 'paragraph', content: [text(`Se: ${words}.`)] }], said]);
    const alone = read(p(math(omml)));
    assert.deepEqual([alone.blocks, alone.said], [[tex === null ? { type: 'paragraph', content: [text(words)] } : { type: 'equation', tex, display: true }], said]);
  });
}

// White space at the edge of an equation or of a part of one, [name, the paragraph, its words]: one space, never two.
const [ONLY, BREAK] = [math(TAB), math(BR)];
const boxed = (inner) => m('box', ['e', inner]);
const matrix = (last) => `<m:m><m:mr><m:e>${mr('1')}</m:e><m:e>${mr(last)}</m:e></m:mr></m:m>`;
const EDGES = [
  ['a space last, before a number', r('Se ') + math(mr('x=5 ')) + r('7 dager'), 'Se x=5 7 dager'],
  ['a space alone', r('5') + math(mr(' ')) + r('7'), '5 7'],
  ['a tab alone', r('5') + ONLY + r('7'), '5 7'],
  ['a line break alone', r('5') + BREAK + r('7'), '5 7'],
  ['a space that does not break, alone', r('5') + math(mr('\u00a0')) + r('7'), '5 7'],
  ['a space that does not break, last', r('Se ') + math(mr('5\u00a0')) + r('7'), 'Se 5 7'],
  ['a space first, before a sign', r('fra 3') + math(mr(' -5')) + r(' til'), 'fra 3 -5 til'],
  ['a space last, before a word', r('Se ') + math(mr('x ')) + r('og'), 'Se x og'],
  ['a space first, after a word', r('Se') + math(mr(' x')) + r(' og'), 'Se x og'],
  ['a space in an equation of its own', r('hvor ') + math(mr('x')) + math(mr(' ')) + r('er'), 'hvor x er'],
  ['a space last in plain text', r('Se ') + math(mr('x for alle ', '<m:nor/>')) + r('n'), 'Se x for alle n'],
  ['a space where the text has one too', r('Se ') + math(mr(' x ')) + r(' og'), 'Se x og'],
  ['spaces in equations side by side', r('5') + math(mr('1 ')) + math(mr(' ')) + ONLY + math(mr(' 2')) + r('.'), '5 1 2.'],
  ['a space last in a box', r('Se ') + math(boxed(mr('1 ')) + mr('3')), 'Se 1 3'],
  ['a space alone in a box', r('Se ') + math(mr('1') + boxed(mr(' ')) + mr('3')), 'Se 1 3'],
  ['a tab alone in a box', r('Se ') + math(mr('1') + boxed(TAB) + mr('3')), 'Se 1 3'],
  ['a space last in a matrix', r('Se ') + math(matrix('2 ') + mr('3')), 'Se 1, 2 3'],
  ['a space last in a fraction that ends the equation', r('Se ') + math(frac(mr('1'), mr('2 '))) + r('7'), 'Se 1/2 7'],
];

for (const [name, inner, words] of EDGES) {
  test(`${name}, at the edge of an equation or a part of it, is one space`, () => {
    assert.deepEqual(read(p(inner)), { blocks: [{ type: 'paragraph', content: [text(words)] }], title: undefined, said: [] });
  });
}

test('a space last in an equation is a space in a table cell, a list item and a heading too, and after a note', () => {
  const inner = math(mr('5 ')) + r('7');
  assert.deepEqual(read(table(p(inner))).blocks[0].rows, [[[text('5 7')]]]);
  assert.deepEqual(read(p(inner, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')).blocks[0].items, [{ content: [text('5 7')] }]);
  assert.deepEqual(read(p(inner, '<w:outlineLvl w:val="1"/>')).blocks, [{ type: 'heading', level: 2, content: [text('5 7')] }]);
  const part = [{ name: 'word/footnotes.xml', data: `<w:footnotes ${W}><w:footnote w:id="2">${p(r('Words'))}</w:footnote></w:footnotes>` }];
  assert.equal(plain(read(p(math(mr('5 ') + inRun('<w:footnoteReference w:id="2"/>')) + r('7')), part).blocks[0].content), '5[1] 7');
});

test('a space between two numbers of an equation block is one TeX shows', () => {
  for (const [omml, tex] of [[boxed(mr('1 ')) + mr('3'), '1 \\ 3'], [mr('1 ') + mr('3'), '1 \\ 3'], [mr('1 ', chr('sty', 'b')) + mr('3'), '\\mathbf{1} \\ 3'], [mr('1') + boxed(TAB) + mr('3'), '1 \\ 3'], [mr('a ') + mr('≤') + mr(' b'), 'a \\leq b']]) {
    assert.deepEqual(read(p(math(omml))).blocks, [{ type: 'equation', tex, display: true }]);
  }
});

for (const kind of ['footnote', 'endnote']) {
  test(`${kind}: a reference in an equation's run is [n] after the equation, and the note keeps its words, among words and alone`, () => {
    const part = [{ name: `word/${kind}s.xml`, data: `<w:${kind}s ${W}><w:${kind} w:id="2">${p(r('All its ') + r('words', '<w:b/>'))}</w:${kind}></w:${kind}s>` }];
    const noted = math(mr('x=1') + inRun(`<w:${kind}Reference w:id="2"/>`));
    const note = { type: 'footnote', notes: [{ text: 'All its words', content: [text('All its '), { type: 'strong', children: [text('words')] }] }] };
    for (const [body, words] of [[r('Se: ') + noted + r('.'), 'Se: x=1[1].'], [noted, 'x=1[1]']]) {
      const got = read(p(body), part);
      assert.deepEqual([got.blocks, got.said], [[{ type: 'paragraph', content: [text(words)] }, note], []]);
    }
  });
}

test('a break at the end of an equation keeps the words after it apart, and an equation of nothing readable has a notice', () => {
  assert.equal(plain(read(p(r('Se ') + math(mr('x=1') + BR) + r('og'))).blocks[0].content), 'Se x=1 og');
  assert.deepEqual(read(p(r('Se') + math(inRun('<w:drawing/>')))).said, [LEFT_OUT]);
  const deep = read(p(r('Se ') + math('<m:rad><m:e>'.repeat(70) + mr('1') + TAB + mr('2') + '</m:e></m:rad>'.repeat(70))));
  assert.match(plain(deep.blocks[0].content), /1 2/);
});

test('equations nested deep, and many of them, are read within a second', () => {
  const deep = math('<m:rad><m:e>'.repeat(50_000) + mr('x') + '</m:e></m:rad>'.repeat(50_000));
  const got = underBudget(1000, () => read(p(r('a ') + deep)));
  assert.match(plain(got.blocks[0].content), /x/);
  assert.equal(got.said.length, 1);
  const many = underBudget(1500, () => read(p(math(frac(mr('1'), mr('2'))).repeat(10_000))));
  assert.equal(many.blocks.length, 10_000);
});

test('one equation with many parts is read in time that grows evenly with its length', () => {
  const half = frac(mr('1'), mr('2'));
  const got = underBudget(3000, () => read(p(r('Se ') + math(half.repeat(200_000)))));
  assert.ok(plain(got.blocks[0].content) === `Se ${'(1/2)'.repeat(200_000)}`, 'the words of every fraction');
  assert.deepEqual(got.said, []);
});

test('a name every JavaScript object has is a name like any other: as a raise, a symbol font or the degree of a root', () => {
  for (const name of ['constructor', 'toString', '__proto__']) {
    assert.deepEqual(read(p(r('words', `<w:vertAlign w:val="${name}"/>`))).blocks[0].content, [text('words')], name);
    assert.deepEqual(read(p(r('words ') + `<w:r><w:sym w:font="${name}" w:char="00B5"/></w:r>`)).blocks[0].content, [text('words µ')], name);
    const root = m('rad', ['deg', mr(name)], ['e', mr('x')]);
    assert.equal(plain(read(p(r('Se ') + math(root))).blocks[0].content), `Se x^(1/(${name}))`, name);
  }
});

test('raised and lowered text has the marks sup and sub; a title and code keep it in the signs there are for it', () => {
  const up = '<w:vertAlign w:val="superscript"/>';
  assert.deepEqual(read(p(r('Area 10') + r('5', up) + r(' m') + r('2', up) + r(', H') + r('2', '<w:vertAlign w:val="subscript"/>') + r('O') + r(' ', up) + r('here', '<w:vertAlign w:val="baseline"/>'))).blocks[0].content, [text('Area 10'), text('5', 'sup'), text(' m'), text('2', 'sup'), text(', H'), text('2', 'sub'), text('O here')]);
  assert.deepEqual(read(p(r('1') + r('st', `<w:b/>${up}`))).blocks[0].content, [text('1'), { type: 'strong', children: [text('st', 'sup')] }]);
  assert.equal(read(p(r('From 10') + r('5', up) + r(' to the 1') + r('st', up), '<w:pStyle w:val="Title"/>')).title, 'From 10⁵ to the 1st');
});

test('Quote, Intense Quote and a style based on one are quotes, also in the file our own export writes', () => {
  const quoted = (words, id) => p(r(words), `<w:pStyle w:val="${id}"/>`);
  assert.deepEqual(read(quoted('One', 'Quote') + quoted('Two', 'Sterktsitat') + quoted('Three', 'Mine')).blocks, ['One', 'Two', 'Three'].map((words) => ({ type: 'blockquote', content: [text(words)] })));
  const doc = { blocks: [{ type: 'blockquote', content: [text('Ship small.')] }] };
  assert.deepEqual(readDocx(toDocx(doc).data).doc.blocks, doc.blocks);
});

const box = (state, sign) => `<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="${state}"/></w14:checkbox></w:sdtPr><w:sdtContent>${sign}</w:sdtContent></w:sdt>`;
const checks = (blocks) => blocks.map((b) => (b.task ? b.items.map((i) => `${i.checked ? 'x' : 'o'} ${plain(i.content)}`).join(', ') : plain(b.content ?? b.items[0].content)));

test('checkbox controls, lines with a box and box bullets are checklists', () => {
  assert.deepEqual(checks(read(p(box(1, r('☒')) + r(' Done')) + p(box(0, r('☐')) + r(' Not done'))).blocks), ['x Done, o Not done']);
  // The control's own sign may be any; its state says which it is.
  assert.deepEqual(checks(read(p(box(1, r('✓')) + r(' Done')) + p(r('Words')) + p(box('false', r('✗')) + r('Not', '<w:b/>'))).blocks), ['x Done', 'Words', 'o Not']);
  assert.deepEqual(checks(read(p(r('☐ Milk')) + p(r('☑ Bread')) + li('Call', 4) + li('Write', 4)).blocks), ['o Milk, x Bread', 'o Call, o Write']);
  assert.deepEqual(checks(read(li('☐ Milk', 5) + li('☒ Bread', 5)).blocks), ['o Milk, x Bread']);
});

test('a line of choices, a box alone and a list with boxes on some items stay as written', () => {
  assert.deepEqual(read(p(r('☐ Yes ☒ No')) + p(r('☐'))).blocks, [text('☐ Yes ☒ No'), text('☐')].map((t) => ({ type: 'paragraph', content: [t] })));
  assert.deepEqual(read(li('☐ Milk', 5) + li('Bread', 5)).blocks, [{ type: 'list', items: [{ content: [text('☐ Milk')] }, { content: [text('Bread')] }] }]);
  assert.equal(shape(read(li('☐ Milk') + p(r('Wait.')) + li('☐ Bread')).blocks), '1 ☐ Milk | Wait. | 2 ☐ Bread');
});

const char = (kind) => `<w:r><w:fldChar w:fldCharType="${kind}"/></w:r>`;
const field = (instr, words) => `${char('begin')}<w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r>${char('separate')}${words}${char('end')}`;

test('a HYPERLINK field keeps its address, across runs and with another field in it; other fields are their words', () => {
  const link = (href, ...children) => ({ type: 'link', href, children });
  const body = r('See ') + field(' HYPERLINK "https://example.com/a?b=1&amp;c" \\o "Tip" ', r('the ') + r('page', '<w:b/>') + field(' PAGE ', r(' 4'))) + r(' now') + field(' DATE ', r(' today'));
  assert.deepEqual(read(p(body)).blocks[0].content, [text('See '), link('https://example.com/a?b=1&c', text('the '), { type: 'strong', children: [text('page')] }, text(' 4')), text(' now today')]);
  assert.deepEqual(read(p(`<w:fldSimple w:instr=" HYPERLINK &quot;https://example.com/b&quot; \\l &quot;top&quot; ">${r('b')}</w:fldSimple>`)).blocks[0].content, [link('https://example.com/b#top', text('b'))]);
  assert.deepEqual(read(p(field(' HYPERLINK \\l "here" ', r('Go')) + r('.')) + p(`<w:bookmarkStart w:id="0" w:name="here"/>${r('Tides')}`, '<w:outlineLvl w:val="1"/>')).blocks[0].content, [link('#tides', text('Go')), text('.')]);
});

test('a field to an address that is no web address keeps its words, with a notice, and never closes over the next paragraph', () => {
  const got = read(p(field(' HYPERLINK "javascript:alert(1)" ', r('bad'))) + p(`${char('begin')}<w:r><w:instrText>HYPERLINK "https://example.com"</w:instrText></w:r>${char('separate')}${r('open')}`) + p(r('after')));
  assert.deepEqual(got.blocks[0].content, [text('bad')]);
  assert.deepEqual(got.blocks[2].content, [text('after')]);
  assert.deepEqual(got.said, ['1 × a link that is not http, https or mailto (its words kept) left out']);
});

test('a sign from Wingdings or Symbol is its character, and one that cannot be named has a notice', () => {
  const sym = (font, code) => `<w:r><w:sym w:font="${font}" w:char="${code}"/></w:r>`;
  const got = read(p(sym('Wingdings', 'F0FC') + r(' yes, ') + sym('Symbol', 'F0B3') + r(' 5 ') + sym('Arial', '00B5') + sym('Webdings', 'F021')) + p(sym('Wingdings 2', 'F052') + r(' Done')));
  assert.deepEqual(got.blocks[0].content, [text('✓ yes, ≥ 5 µ')]);
  assert.deepEqual(checks(got.blocks.slice(1)), ['x Done']);
  assert.deepEqual(got.said, ['1 × a sign from a symbol font left out']);
});

test('the numbers still stand when the doc is written as Markdown', () => {
  assert.match(toMarkdown({ blocks: read(li('A') + p(r('Wait.')) + li('B')).blocks }), /1\. A\n\nWait\.\n\n2\. B/);
});

test('a field with a thousand separators, checkbox controls nested deep and an inserted equation are read once each', () => {
  const instr = `<w:r><w:instrText>HYPERLINK ${'\\x '.repeat(100_000)}</w:instrText></w:r>`;
  underBudget(1000, () => read(p(char('begin') + instr + char('separate').repeat(1_000) + r('words') + char('end'))));
  let deep = r('long words');
  for (let k = 0; k < 5_000; k++) deep = box(0, deep);
  assert.equal(plain(underBudget(1000, () => read(p(deep))).blocks[0].content), 'long words');
  assert.deepEqual(read(p(`<m:oMathPara><w:ins>${math(mr('x'))}</w:ins></m:oMathPara>`)).blocks, [{ type: 'equation', tex: 'x', display: true }]);
});
