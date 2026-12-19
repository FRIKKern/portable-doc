// SPDX-License-Identifier: Apache-2.0
// toMarkua: a link's words keep their marks. Bold, italic, strike and code inside a link are written
// inside its [ ], as Markua and fromMarkua read them, so a link to bold words reads back as a link to bold
// words, not to plain ones; code marked on a linked run is written `code` inside the link too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkua } from './markua-import.js';
import { toMarkua } from './markua.js';

const U = 'https://example.com/a';
const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const link = (...children) => ({ type: 'link', href: U, children });
const mark = (type, value) => ({ type, children: [t(value)] });
const back = (src) => fromMarkua(src).doc.blocks[0].content;

test('bold, italic, strike and code inside a link are written inside its brackets and read back', () => {
  const doc = p(link(mark('strong', 'b'), t(' '), mark('em', 'i'), t(' '), mark('strikethrough', 's'), t(' '), { type: 'code', value: 'c' }));
  const src = toMarkua(doc);
  assert.equal(src, `[**b** *i* ~~s~~ \`c\`](${U})\n`);
  assert.deepEqual(back(src), doc.blocks[0].content);
});

test('a link to one bold word reads back as a link to that bold word, not to plain words', () => {
  const doc = p(t('see '), link(mark('strong', 'this')), t(' now'));
  assert.equal(toMarkua(doc), `see [**this**](${U}) now\n`);
  assert.deepEqual(back(toMarkua(doc)), doc.blocks[0].content);
});

test('a run marked code and linked is written as code inside the link', () => {
  const doc = p({ type: 'text', value: 'npm test', marks: ['code', { type: 'link', attrs: { href: U } }] });
  assert.equal(toMarkua(doc), `[\`npm test\`](${U})\n`);
  assert.deepEqual(back(toMarkua(doc)), [{ type: 'link', href: U, children: [{ type: 'code', value: 'npm test' }] }]);
});

test('markup in a marked link\'s words stays escaped, and code holding ] stays in the link', () => {
  const doc = p(link(mark('em', 'a]*b'), t(' '), { type: 'code', value: 'x]' }));
  const src = toMarkua(doc);
  assert.equal(src, `[*a\\]\\*b* \`x]\`](${U})\n`);
  assert.deepEqual(back(src), doc.blocks[0].content);
});

test('a link inside a link is its words, an unsafe address keeps the marks without a link, no words write the address', () => {
  assert.equal(toMarkua(p(link(t('a '), { type: 'link', href: 'https://example.com/b', children: [mark('strong', 'b')] }))), `[a **b**](${U})\n`);
  assert.equal(toMarkua(p({ type: 'link', href: 'javascript:alert(1)', children: [mark('strong', 'go')] })), '**go**\n');
  assert.equal(toMarkua(p(link(mark('strong', '')))), `[${U}](${U})\n`);
});

test('a space at the edge of a link\'s words is written outside its brackets, so the words beside it stay apart', () => {
  const doc = p(link(t('see ')), t('next'));
  assert.equal(toMarkua(doc), `[see](${U}) next\n`);
});

test('an italic span beside a run marked italic is one italic, in a link and out of one', () => {
  const pair = [mark('em', 'a'), { type: 'text', value: 'b', marks: ['em'] }];
  assert.equal(toMarkua(p(link(...pair))), `[*ab*](${U})\n`);
  assert.deepEqual(back(toMarkua(p(link(...pair)))), [link(mark('em', 'ab'))]);
  assert.equal(toMarkua(p(...pair)), '*ab*\n');
  // The run first, then the span; and bold the same way.
  assert.equal(toMarkua(p(link({ type: 'text', value: 'a', marks: ['bold'] }, mark('strong', 'b')))), `[**ab**](${U})\n`);
  assert.deepEqual(back(toMarkua(p({ type: 'text', value: 'a', marks: ['em'] }, mark('em', 'b')))), [mark('em', 'ab')]);
});

test('an italic or bold span beside a run with that mark and a link, strike or code joins it, so no * leaks into the words', () => {
  const L = { type: 'link', attrs: { href: U } };
  const rows = [
    [mark('em', 'a'), { type: 'text', value: 'b', marks: ['em', L] }, `[*ab*](${U})`, [mark('em', 'ab')]],
    [mark('strong', 'a'), { type: 'text', value: 'b', marks: ['strong', L] }, `[**ab**](${U})`, [mark('strong', 'ab')]],
    [mark('em', 'a'), { type: 'text', value: 'b', marks: ['em', 'strike', L] }, `[*a~~b~~*](${U})`, [{ type: 'em', children: [t('a'), mark('strikethrough', 'b')] }]],
    [mark('em', 'a'), { type: 'text', value: 'b', marks: ['em', 'code', L] }, `[*a\`b\`*](${U})`, [{ type: 'em', children: [t('a'), { type: 'code', value: 'b' }] }]],
  ];
  for (const [a, b, src, words] of rows) {
    assert.equal(toMarkua(p(link(a, b))), `${src}\n`);
    assert.deepEqual(back(toMarkua(p(link(a, b)))), [link(...words)]);
  }
  // Outside a link the run's own link sits inside the span.
  assert.equal(toMarkua(p(mark('em', 'a'), { type: 'text', value: 'b', marks: ['em', L] })), `*a[b](${U})*\n`);
  // The run first, then the span.
  assert.equal(toMarkua(p(link({ type: 'text', value: 'a', marks: ['em', 'strike'] }, mark('em', 'b')))), `[*~~a~~b*](${U})\n`);
});

test('italic, then italic and bold, then bold read back as written, in a link and out of one, with no * as words', () => {
  const run = (value, ...marks) => ({ type: 'text', value, marks });
  const em = mark('em', 'a');
  const strong = mark('strong', 'c');
  const want = [{ type: 'em', children: [t('a'), mark('strong', 'b')] }, strong];
  // Run together, the closer *** and the opener ** read as *a**b*****c**; the italic is written _…_.
  assert.equal(toMarkua(p(em, run('b', 'em', 'strong'), strong)), '_a**b**_**c**\n');
  assert.deepEqual(back(toMarkua(p(em, run('b', 'em', 'strong'), strong))), want);
  assert.equal(toMarkua(p(link(em, run('b', 'em', 'strong'), strong))), `[_a**b**_**c**](${U})\n`);
  assert.deepEqual(back(toMarkua(p(link(em, run('b', 'em', 'strong'), strong)))), [link(...want)]);
  // Bold first: the italic after it is the one written _…_.
  assert.deepEqual(back(toMarkua(p(mark('strong', 'a'), run('b', 'em', 'strong'), mark('em', 'c')))), [{ type: 'strong', children: [t('a'), mark('em', 'b')] }, mark('em', 'c')]);
  // Words on either side: the letter beside an _ is a character reference, so the _ still opens and closes.
  const src = toMarkua(p(t('x'), em, run('b', 'em', 'strong'), strong, t('y')));
  assert.equal(src, '&#120;_a**b**_**c**y\n');
  assert.deepEqual(back(src), [t('x'), ...want, t('y')]);
  // Italic then bold holding an italic: *a***b*c*d** would pair the wrong stars.
  const inner = { type: 'strong', children: [t('b'), mark('em', 'c'), t('d')] };
  assert.equal(toMarkua(p(em, inner)), '_a_**b*c*d**\n');
  assert.deepEqual(back(toMarkua(p(em, inner))), [em, inner]);
  assert.deepEqual(back(toMarkua(p(mark('strong', 'a'), mark('em', 'c'), t('y')))), [mark('strong', 'a'), mark('em', 'c'), t('y')]);
});

test('a run marked italic and linked to an unsafe address keeps its spaces, as any run does', () => {
  const unsafe = { type: 'text', value: ' b', marks: ['em', { type: 'link', attrs: { href: 'javascript:alert(1)' } }] };
  assert.equal(toMarkua(p(mark('em', 'a'), unsafe)), '*a b*\n');
  assert.deepEqual(back(toMarkua(p(mark('em', 'a'), unsafe))), [mark('em', 'a b')]);
  assert.equal(toMarkua(p(t('a'), { type: 'text', value: ' b ', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }, t('c'))), 'a b c\n');
});

test('a [1] in words written as code or a link counts no note, so no [^1]: is written that nothing names', () => {
  const note = { type: 'footnote', notes: [{ text: 'Seen at dawn.' }] };
  const doc = (run) => ({ blocks: [{ type: 'paragraph', content: [run] }, note] });
  // A note nothing names is written as a numbered line, never as a [^1]: definition.
  assert.equal(toMarkua(doc({ type: 'text', value: 'x[1]', marks: ['code'] })), '`x[1]`\n\n1\\. Seen at dawn.\n');
  assert.equal(toMarkua(doc({ type: 'text', value: 'x[1]', marks: [{ type: 'link', attrs: { href: U } }] })), `[x\\[1\\]](${U})\n\n1\\. Seen at dawn.\n`);
  assert.equal(toMarkua(doc({ type: 'text', value: 'x[1]', marks: ['code', { type: 'link', attrs: { href: U } }] })), `[\`x[1]\`](${U})\n\n1\\. Seen at dawn.\n`);
  // Plain words still name the note.
  assert.equal(toMarkua(doc(t('x[1]'))), 'x[^1]\n\n[^1]: Seen at dawn.\n');
});

test('50,000 links to bold words are written in linear time and read back as 50,000 links', () => {
  const n = 50_000;
  const content = [];
  for (let i = 0; i < n; i++) {
    if (i) content.push(t(' '));
    content.push(link(mark('strong', 'w')));
  }
  const out = underBudget(600, () => toMarkua(p(...content)));
  const one = `[**w**](${U})`;
  assert.ok(out === `${Array.from({ length: n }, () => one).join(' ')}\n`, 'each link keeps its bold');
  const read = underBudget(3000, () => back(out));
  const links = read.filter((x) => x.type === 'link');
  assert.equal(links.length, n);
  assert.ok(links.every((x) => x.href === U && x.children.length === 1 && x.children[0].type === 'strong' && x.children[0].children[0].value === 'w'), 'each reads back a link to bold w');
});

test('100,000 italic spans and italic linked runs side by side join in linear time', () => {
  const n = 100_000;
  const L = { type: 'link', attrs: { href: U } };
  const content = Array.from({ length: n }, (_, i) => (i % 2 ? { type: 'text', value: 'b', marks: ['em', L] } : mark('em', 'a')));
  const out = underBudget(600, () => toMarkua(p(link(...content))));
  assert.ok(out === `[*${'ab'.repeat(n / 2)}*](${U})\n`, 'one italic holds every word');
});

test('100,000 italic and bold spans by turns are parted in linear time and read back', () => {
  const n = 100_000;
  const content = Array.from({ length: n }, (_, i) => mark(i % 2 ? 'strong' : 'em', 'a'));
  const out = underBudget(800, () => toMarkua(p(...content)));
  assert.ok(out === `${'_a_**a**'.repeat(n / 2)}\n`, 'each italic is written _a_');
  const read = underBudget(3000, () => back(out));
  assert.equal(read.length, n);
  assert.ok(read.every((x, i) => x.type === (i % 2 ? 'strong' : 'em') && x.children[0].value === 'a'), 'each reads back as written');
});

test('only a piece written as one italic is written _…_: an underline holding an italic and words keeps every letter', () => {
  const under = (...children) => ({ type: 'underline', children });
  // Bold x, then underline round italic a and b: Markua writes an underline as its words, so the italic a
  // beside the bold is the one written _a_, and b stays its own word.
  const one = p(mark('strong', 'x'), under(mark('em', 'a'), t('b')));
  assert.equal(toMarkua(one), '**x**_a_&#98;\n');
  assert.deepEqual(back(toMarkua(one)), [mark('strong', 'x'), mark('em', 'a'), t('b')]);
  // Underline round italic a, a space and italic b, then bold c: the two italics are not one.
  const two = p(under(mark('em', 'a'), t(' '), mark('em', 'b')), mark('strong', 'c'));
  assert.equal(toMarkua(two), '*a* _b_**c**\n');
  assert.deepEqual(back(toMarkua(two)), [mark('em', 'a'), t(' '), mark('em', 'b'), mark('strong', 'c')]);
});

test('a bold holding italic b, x and italic c writes those italics _…_, so x reads back bold alone', () => {
  const bold = { type: 'strong', children: [mark('em', 'b'), t('x'), mark('em', 'c')] };
  assert.equal(toMarkua(p(bold)), '**_b_&#120;_c_**\n');
  assert.deepEqual(back(toMarkua(p(bold))), [bold]);
  // Beside an italic, and inside a link.
  assert.deepEqual(back(toMarkua(p(bold, mark('em', 'd')))), [bold, mark('em', 'd')]);
  assert.deepEqual(back(toMarkua(p(mark('em', 'd'), bold))), [mark('em', 'd'), bold]);
  assert.deepEqual(back(toMarkua(p(link(bold, mark('em', 'd'))))), [link(bold, mark('em', 'd'))]);
});

test('italics at the touching edges of two underlines join, so no __ is written between them', () => {
  const under = (...children) => ({ type: 'underline', children });
  const doc = [under(mark('strong', 'a'), mark('em', 'b')), under(mark('em', 'c'), mark('strong', 'd'))];
  const want = [mark('strong', 'a'), mark('em', 'bc'), mark('strong', 'd')];
  assert.equal(toMarkua(p(...doc)), '**a**_bc_**d**\n');
  assert.deepEqual(back(toMarkua(p(...doc))), want);
  assert.deepEqual(back(toMarkua(p(link(...doc)))), [link(...want)]);
});

test('10,000 underlines side by side, each round an italic and a bold, are written in linear time', () => {
  const n = 10_000;
  const doc = Array.from({ length: n }, () => ({ type: 'underline', children: [mark('em', 'a'), mark('strong', 'b')] }));
  const out = underBudget(400, () => toMarkua(p(...doc)));
  assert.ok(out === `${'_a_**b**'.repeat(n)}\n`, 'each italic is written _a_');
});

test('an italic holding bold a, b and bold c is written _…_, so the bold on c reads back and no ** is left as words', () => {
  const under = (...children) => ({ type: 'underline', children });
  const italic = { type: 'em', children: [mark('strong', 'a'), t('b'), mark('strong', 'c')] };
  assert.equal(toMarkua(p(italic)), '_**a**b**c**_\n');
  assert.deepEqual(back(toMarkua(p(italic))), [italic]);
  assert.equal(toMarkua(p(link(italic))), `[_**a**b**c**_](${U})\n`);
  assert.deepEqual(back(toMarkua(p(link(italic)))), [link(italic)]);
  // The same words through underlines, which Markua writes as their words.
  const wrapped = [{ type: 'em', children: [under(mark('strong', 'a')), t('b')] }, under({ type: 'em', children: [under(mark('strong', 'c'))] })];
  assert.equal(toMarkua(p(...wrapped)), '_**a**b**c**_\n');
  assert.deepEqual(back(toMarkua(p(...wrapped))), [italic]);
  assert.deepEqual(back(toMarkua(p(link(...wrapped)))), [link(italic)]);
  // Words on either side, and a bold beside it.
  assert.deepEqual(back(toMarkua(p(t('x'), italic, t('y')))), [t('x'), italic, t('y')]);
  assert.deepEqual(back(toMarkua(p(mark('strong', 'z'), italic))), [mark('strong', 'z'), italic]);
});

test('a bold or italic nested in one of its own kind is that one mark, at any depth, so no **** or __ is written', () => {
  // Bold round italic round bold a, then b: a is bold and italic, b bold.
  const one = p({ type: 'strong', children: [{ type: 'em', children: [mark('strong', 'a')] }, t('b')] });
  assert.equal(toMarkua(one), '**_a_&#98;**\n');
  assert.deepEqual(back(toMarkua(one)), [{ type: 'strong', children: [mark('em', 'a'), t('b')] }]);
  // Italic in italic, and a run marked italic inside an italic.
  assert.equal(toMarkua(p({ type: 'em', children: [mark('em', 'a'), t('b')] })), '*ab*\n');
  assert.equal(toMarkua(p({ type: 'em', children: [{ type: 'text', value: 'a', marks: ['em', 'strong'] }, t('b')] })), '_**a**b_\n');
  // Bold round a, then italic round b and bold c: c is bold already, so it is written inside the italic as words.
  assert.equal(toMarkua(p({ type: 'strong', children: [t('a'), { type: 'em', children: [t('b'), mark('strong', 'c')] }] })), '**&#97;_bc_**\n');
});

test('10,000 italics each holding bold a, b and bold c, and a bold and italic 400 levels deep, are written in linear time', () => {
  const n = 10_000;
  const italic = () => ({ type: 'em', children: [mark('strong', 'a'), t('b'), mark('strong', 'c')] });
  const wide = [];
  for (let i = 0; i < n; i++) {
    if (i) wide.push(t(' '));
    wide.push(italic());
  }
  const out = underBudget(600, () => toMarkua(p(...wide)));
  assert.ok(out === `${Array.from({ length: n }, () => '_**a**b**c**_').join(' ')}\n`, 'each italic is written _…_');
  let deep = t('w');
  for (let i = 0; i < 400; i++) deep = { type: i % 2 ? 'em' : 'strong', children: [deep, t('x')] };
  const written = underBudget(400, () => toMarkua(p(deep)));
  assert.ok(!written.includes('****') && !written.includes('__'), 'no stars or _ run together');
});
