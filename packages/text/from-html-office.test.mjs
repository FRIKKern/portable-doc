// readHtml reads Word's Save as Web Page and Google Docs' Download as HTML by their styles and
// classes: marks set by style, Title and Heading classes as headings, their list markup as nested
// lists, with one notice naming the generator. Synthetic, trimmed pages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { OFFICE_HTML_READ, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (blocks) => assert.deepEqual(validate({ blocks }), { ok: true });

const DOCS = [
  '<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type">',
  '<style type="text/css">ol.lst-kix_a-0{list-style-type:none}.c1{font-weight:700}.c3{font-family:"Courier New";font-weight:400}.title{padding-top:0pt;font-size:26pt}</style></head>',
  '<body class="c4 doc-content">',
  '<p class="c5 title" id="h.t1"><span class="c6">Trip plan</span></p>',
  '<p class="c5 subtitle" id="h.t2"><span class="c6">For the weekend</span></p>',
  '<p class="c8"><span class="c0">Pack the </span><span class="c1">tent</span><span class="c0"> and the </span><span style="font-style:italic">map</span>',
  '<span class="c0">, then run </span><span class="c3">make</span><span class="c0">.</span></p>',
  '<ul class="c9 lst-kix_a-0 start"><li class="c10 li-bullet-0"><span class="c0">Water</span></li><li class="c10 li-bullet-0"><span class="c0">Food</span></li></ul>',
  '<ul class="c9 lst-kix_a-1 start"><li class="c10 li-bullet-1"><span class="c0">Bread</span></li></ul>',
  '<ul class="c9 lst-kix_a-0"><li class="c10 li-bullet-0"><span class="c0">Map</span></li></ul>',
  '</body></html>',
].join('');

const marker = (m) => `<![if !supportLists]><span style='mso-list:Ignore'>${m}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>`;
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta name=Generator content="Microsoft Word 15"><title>trip</title>
<!--[if gte mso 9]><xml><o:DocumentProperties><o:Author>Writer</o:Author></o:DocumentProperties></xml><![endif]-->
<style><!-- p.MsoNormal {margin:0in;} --></style></head>
<body lang=EN-US><div class=WordSection1>
<p class=MsoTitle>Trip plan<o:p></o:p></p>
<p class=MsoHeading2>Gear<o:p></o:p></p>
<p class=MsoNormal>Pack the <b>tent</b> and <span style='font-style:italic'>map</span>.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'>${marker('1.')}Water<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:1.0in;mso-add-space:auto;text-indent:-.25in;mso-list:l0 level2 lfo1'>${marker('a.')}Bottles<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-.25in;mso-list:l0 level1 lfo1'>${marker('2.')}Food<o:p></o:p></p>
</div></body></html>`;

test('a Google Docs export: title and subtitle classes as headings, marks by style and class, level lists nested', () => {
  const { blocks, notices, title } = readHtml(DOCS);
  assert.equal(title, 'Trip plan');
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Trip plan')], id: 'h.t1' },
    { type: 'heading', level: 2, content: [t('For the weekend')], id: 'h.t2' },
    {
      type: 'paragraph',
      content: [t('Pack the '), { type: 'strong', children: [t('tent')] }, t(' and the '), { type: 'em', children: [t('map')] }, t(', then run '), { type: 'code', value: 'make' }, t('.')],
    },
    { type: 'list', ordered: false, items: [[t('Water')], { content: [t('Food')], children: [{ type: 'list', ordered: false, items: [[t('Bread')]] }] }, [t('Map')]] },
  ]);
  assert.deepEqual(notices, [{ code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator: 'google-docs' }]);
  valid(blocks);
});

test('a Word page: MsoTitle and MsoHeading2 as headings, o:p dropped, mso-list paragraphs as a numbered list with a level-2 item', () => {
  const { blocks, notices, title } = readHtml(WORD);
  assert.equal(title, 'Trip plan');
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Trip plan')] },
    { type: 'heading', level: 2, content: [t('Gear')] },
    { type: 'paragraph', content: [t('Pack the '), { type: 'strong', children: [t('tent')] }, t(' and '), { type: 'em', children: [t('map')] }, t('.')] },
    { type: 'list', ordered: true, items: [{ content: [t('Water')], children: [{ type: 'list', ordered: true, items: [[t('Bottles')]] }] }, [t('Food')]] },
  ]);
  assert.deepEqual(notices, [{ code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator: 'word' }]);
  valid(blocks);
});

test('a page no office program wrote reads as before: a title class and a bold style say nothing, no notice', () => {
  const { blocks, notices } = readHtml('<p class="title"><span style="font-weight:700">Plain</span></p>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Plain')] }]);
  assert.deepEqual(notices, []);
});

test('a class named thousands of times in one class attribute is applied once per element, and its rule is never pasted per name: an 850 kB page reads within 1 s and never throws', () => {
  const page = (ruleBytes, names, spans) => `<meta name=Generator content="Microsoft Word 15"><style>.c{font-weight:bold;${'color:red;'.repeat(ruleBytes / 10)}}</style>${`<p><span class="${'c '.repeat(names)}">x</span></p>`.repeat(spans)}`;
  const { blocks, notices } = underBudget(1000, () => readHtml(page(50_000, 4000, 100)));
  assert.equal(blocks.length, 100);
  assert.deepEqual(blocks[0], { type: 'paragraph', content: [{ type: 'strong', children: [t('x')] }] });
  assert.deepEqual(notices.map((n) => n.code), [OFFICE_HTML_READ]);
  // A 200 kB rule named 10,000 times once threw RangeError: Invalid string length.
  const big = underBudget(1000, () => readHtml(page(200_000, 10_000, 3)));
  assert.equal(big.blocks.length, 3);
  // The same rule body under a selector list naming the class again and again is one rule too.
  const list = `<meta name=Generator content="Microsoft Word 15"><style>${'.c,'.repeat(20_000)}.c{font-style:italic;${'color:red;'.repeat(20_000)}}</style><p><span class="c">x</span></p>`;
  assert.deepEqual(underBudget(1000, () => readHtml(list)).blocks, [{ type: 'paragraph', content: [{ type: 'em', children: [t('x')] }] }]);
});

test('style blocks, comments and rules that never close are read in one pass', () => {
  const head = '<meta name=Generator content="Microsoft Word 15">';
  for (const tail of ['<style>'.repeat(50_000), `<style>${'/*'.repeat(100_000)}</style>`, `<style>${'a'.repeat(200_000)}}</style>`, `<style>${'.c{'.repeat(50_000)}</style>`, '<meta '.repeat(40_000), '<p class="mso-'.repeat(20_000)]) {
    const { blocks } = underBudget(1000, () => readHtml(`${head}${tail}<p><span style="font-weight:bold">x</span></p>`));
    valid(blocks);
  }
});
