// SPDX-License-Identifier: Apache-2.0
// readHtml reads Google Docs and Word saved pages: bold, italic, line-through and monospace set by
// style as marks, Title, Subtitle and Heading classes as the title and headings, and their flat
// list markup as nested lists, with one notice naming the generator; the blocks pass validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { OFFICE_HTML_READ, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (html) => {
  const out = readHtml(html);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
  return out;
};
const notice = (generator) => [{ code: OFFICE_HTML_READ, generator, path: '/blocks', line: 1, lines: 1 }];

// Google Docs' Download as HTML, trimmed: marks in class rules and inline styles, a lst-kix_ list
// flat at two levels.
const GOOGLE = `<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><style type="text/css">ol.lst-kix_ab12-0.start{counter-reset:lst-ctn-kix_ab12-0 0}.lst-kix_cd34-0>li:before{content:"\\0025cf   "}.c1{font-weight:700}.c3{padding-top:0pt;font-family:"Arial"}.c4{font-size:26pt}</style><title>Untitled document</title></head><body class="c5 doc-content">
<p class="c3 title" id="h.t1"><span class="c4">Launch plan</span></p>
<p class="c3 subtitle" id="h.s1"><span>Goals</span></p>
<p class="c3"><span>Ship the </span><span class="c1">beta</span><span> by </span><span style="font-style:italic">Friday</span><span>.</span></p>
<ul class="c8 lst-kix_cd34-0 start"><li class="c3 li-bullet-0"><span>Write docs</span></li><li class="c3 li-bullet-0"><span>Test</span></li></ul>
<ul class="c8 lst-kix_cd34-1 start"><li class="c3 li-bullet-0"><span>On </span><span class="c1">every</span><span> browser</span></li></ul>
<ul class="c8 lst-kix_cd34-0"><li class="c3 li-bullet-0"><span>Release</span></li></ul>
</body></html>`;

// Word's Save as Web Page, trimmed: MsoTitle, MsoHeading2, styled spans, an empty o:p paragraph,
// an mso-list numbered list with a level-2 item, and comments, conditional ones too.
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta name=Generator content="Microsoft Word 15 (filtered)"><title>report</title>
<!--[if gte mso 9]><xml><o:DocumentProperties><o:Author>Writer</o:Author></o:DocumentProperties></xml><![endif]-->
<style>p.MsoNormal{margin:0in;font-family:"Calibri",sans-serif;}</style></head>
<body lang=EN-US><div class=WordSection1>
<p class=MsoTitle>Quarterly report<o:p></o:p></p>
<p class=MsoHeading2>Results</p>
<p class=MsoNormal>Revenue was <span style='font-weight:bold'>up</span> and costs <span style='font-style:italic'>flat</span>.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Hire<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:1.0in;text-indent:-.25in;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>a.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Two engineers<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>2.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Ship<o:p></o:p></p>
<!-- a reviewer's note -->
</div></body></html>`;

test('a Google Docs export reads its Title as the title, Subtitle as an h2, style marks and a two-level list, with one notice', () => {
  const { blocks, notices, title } = read(GOOGLE);
  assert.equal(title, 'Launch plan');
  assert.deepEqual(notices, notice('google_docs'));
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Launch plan')] },
    { type: 'heading', level: 2, content: [t('Goals')] },
    { type: 'paragraph', content: [t('Ship the '), { type: 'strong', children: [t('beta')] }, t(' by '), { type: 'em', children: [t('Friday')] }, t('.')] },
    { type: 'list', ordered: false, items: [[t('Write docs')], { content: [t('Test')], children: [{ type: 'list', ordered: false, items: [[t('On '), { type: 'strong', children: [t('every')] }, t(' browser')]] }] }, [t('Release')]] },
  ]);
});

test("a Google Docs paste's docs-internal-guid <b> is no bold: its paragraphs stay apart, line-through and monospace are marks", () => {
  const html = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><p dir="ltr"><span style="font-weight:700">Bold</span><span> plain</span></p><p dir="ltr"><span style="text-decoration:line-through">gone</span> <span style="font-family:'Courier New'">x = 1</span></p></b>`;
  const { blocks, notices } = read(html);
  assert.deepEqual(notices, notice('google_docs'));
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: [t('Bold')] }, t(' plain')] },
    { type: 'paragraph', content: [{ type: 'strikethrough', children: [t('gone')] }, t(' '), { type: 'code', value: 'x = 1' }] },
  ]);
});

test('a Word export reads MsoTitle, MsoHeading2, style marks and an mso-list numbered list with a level-2 item, with one notice', () => {
  const { blocks, notices, title } = read(WORD);
  assert.equal(title, 'Quarterly report');
  assert.deepEqual(notices, notice('word'));
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Quarterly report')] },
    { type: 'heading', level: 2, content: [t('Results')] },
    { type: 'paragraph', content: [t('Revenue was '), { type: 'strong', children: [t('up')] }, t(' and costs '), { type: 'em', children: [t('flat')] }, t('.')] },
    { type: 'list', ordered: true, items: [{ content: [t('Hire')], children: [{ type: 'list', ordered: true, items: [[t('Two engineers')]] }] }, [t('Ship')]] },
  ]);
});

test('a Word bullet list keeps its bullets out of the words, and a level that jumps nests one list deeper', () => {
  const item = (level, marker, words) => `<p class=MsoListParagraph style='mso-list:l1 level${level} lfo2'><span style='font-family:Symbol'><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp; </span></span></span>${words}</p>`;
  const { blocks } = read(`<meta name=Generator content="Microsoft Word 15">${item(1, '&middot;', 'Top')}${item(999, 'o', 'Deep')}`);
  assert.deepEqual(blocks, [{ type: 'list', ordered: false, items: [{ content: [t('Top')], children: [{ type: 'list', ordered: false, items: [[t('Deep')]] }] }] }]);
});

test('a page from neither keeps its classes and styles as plain words, with no notice', () => {
  const { blocks, notices } = read('<p class="title">Hi</p><p><span style="font-weight:700">there</span></p>');
  assert.deepEqual(notices, []);
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Hi')] }, { type: 'paragraph', content: [t('there')] }]);
});
