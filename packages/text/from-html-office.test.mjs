// SPDX-License-Identifier: Apache-2.0
// readHtml on Word's Save as Web Page and Google Docs' HTML export: marks by style, headings by
// class and their list markup as nested lists, with one notice naming the generator.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { OFFICE_HTML_READ, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (blocks) => {
  const r = validate({ blocks });
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const GOOGLE = `<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><title>Trip plan.docx</title>
<style type="text/css">@import url('https://fonts.example.com/kit.css');.lst-kix_a-0 > li:before{content:"\\0025cf  "}.c1{font-weight:700}.c2{color:#000000;font-style:italic}ul{margin:0}</style></head>
<body class="c5 doc-content">
<p class="c3 title" id="h.t1"><span class="c4">Trip plan</span></p>
<p class="c3 subtitle" id="h.s1"><span>Spring, by train</span></p>
<p class="c0"><span>Pack </span><span class="c1">light</span><span>&nbsp;and </span><span class="c2">early</span><span style="text-decoration:line-through">late</span><span>.</span></p>
<ul class="c7 lst-kix_a-0 start"><li class="c0"><span>Bags</span></li></ul>
<ul class="c7 lst-kix_a-1 start"><li class="c0"><span>One </span><span style="font-weight:600">small</span></li></ul>
<ul class="c7 lst-kix_a-0"><li class="c0"><span>Tickets</span></li></ul>
</body></html>
`;

test('a Google Docs export reads its title, subtitle, style marks and flat lists as title, headings, marks and a nested list', () => {
  const { blocks, notices, title } = readHtml(GOOGLE);
  assert.equal(title, 'Trip plan');
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Trip plan')] },
    { type: 'heading', level: 2, content: [t('Spring, by train')] },
    {
      type: 'paragraph',
      content: [t('Pack '), { type: 'strong', children: [t('light')] }, t(' and '), { type: 'em', children: [t('early')] }, { type: 'strikethrough', children: [t('late')] }, t('.')],
    },
    {
      type: 'list',
      ordered: false,
      items: [
        { content: [t('Bags')], children: [{ type: 'list', ordered: false, items: [[t('One '), { type: 'strong', children: [t('small')] }]] }] },
        [t('Tickets')],
      ],
    },
  ]);
  assert.deepEqual(notices, [{ code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator: 'google-docs' }]);
  valid(blocks);
});

const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta name=Generator content="Microsoft Word 15 (filtered)"><title>notes</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->
<style><!-- p.MsoNormal {margin:0cm;} --></style></head>
<body lang=EN-US><div class=WordSection1>
<p class=MsoTitle>Field report<o:p></o:p></p>
<p class=MsoHeading2>Findings</p>
<p class=MsoNormal>Seen <b>twice</b>, <span style='font-family:"Courier New"'>x = 1</span>, <span style='font-style:italic'>both</span>.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Measure<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:72.0pt;text-indent:-18.0pt;mso-list:l0 level2 lfo1'><!--[if !supportLists]--><span style='mso-list:Ignore'>a.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><!--[endif]-->Twice<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>2.<span>&nbsp;</span></span><![endif]>Record<o:p></o:p></p>
<p class=MsoNormal style='mso-list:l1 level1 lfo2'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span>&nbsp;</span></span></span><![endif]>Loose end</p>
</div></body></html>
`;

test('a Word page reads MsoTitle, MsoHeading2 and mso-list paragraphs as title, headings and nested numbered and bullet lists', () => {
  const { blocks, notices, title } = readHtml(WORD);
  assert.equal(title, 'Field report');
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Field report')] },
    { type: 'heading', level: 2, content: [t('Findings')] },
    {
      type: 'paragraph',
      content: [t('Seen '), { type: 'strong', children: [t('twice')] }, t(', '), { type: 'code', value: 'x = 1' }, t(', '), { type: 'em', children: [t('both')] }, t('.')],
    },
    {
      type: 'list',
      ordered: true,
      items: [{ content: [t('Measure')], children: [{ type: 'list', ordered: true, items: [[t('Twice')]] }] }, [t('Record')]],
    },
    { type: 'list', ordered: false, items: [[t('Loose end')]] },
  ]);
  assert.deepEqual(notices, [{ code: OFFICE_HTML_READ, path: '/blocks', line: 1, generator: 'word' }]);
  valid(blocks);
});

test('a page from neither keeps its classes and styles as words, with no notice', () => {
  const { blocks, notices } = readHtml('<p class="title"><span style="font-weight:700">Hi</span></p>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Hi')] }]);
  assert.deepEqual(notices, []);
});
