// SPDX-License-Identifier: Apache-2.0
// readHtml's office pass: pages saved by Google Docs and Word, their style marks, class headings
// and list markup read as marks, headings and nested lists. The pages are trimmed, synthetic exports.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { OFFICE_HTML_READ, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (blocks) => {
  const r = validate({ blocks });
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const GOOGLE = `<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><title>field-notes</title><style type="text/css">ol.lst-kix_ab12-0{list-style-type:none}.c1{font-weight:400;font-style:normal}.c4{font-style:italic}.title{padding-top:0pt;font-size:26pt}</style></head>
<body class="c5 doc-content">
<p class="c2 title" id="h.t1"><span class="c1">Field notes</span></p>
<p class="c2 subtitle"><span class="c1">Spring survey</span></p>
<h2 class="c6" id="h.s1"><span class="c1">Sites</span></h2>
<p class="c2"><span class="c1">The </span><span style="font-weight:700">north</span><span class="c1"> plot and the </span><span class="c4">east</span><span class="c1"> one.</span></p>
<ul class="c7 lst-kix_ab12-0 start"><li class="c2 li-bullet-0"><span class="c1">Birch</span></li></ul>
<ul class="c7 lst-kix_ab12-1 start"><li class="c2 li-bullet-0"><span class="c1">Silver birch</span></li></ul>
<ul class="c7 lst-kix_ab12-0"><li class="c2 li-bullet-0"><span class="c1">Oak</span></li></ul>
</body></html>
`;

test('a Google Docs export: Title and Subtitle classes as headings, marks by style and class, a two-level list', () => {
  const { blocks, notices, title } = readHtml(GOOGLE);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Field notes')] },
    { type: 'heading', level: 2, content: [t('Spring survey')] },
    { type: 'heading', level: 2, content: [t('Sites')] },
    {
      type: 'paragraph',
      content: [t('The '), { type: 'strong', children: [t('north')] }, t(' plot and the '), { type: 'em', children: [t('east')] }, t(' one.')],
    },
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Birch')], children: [{ type: 'list', ordered: false, items: [[t('Silver birch')]] }] }, [t('Oak')]],
    },
  ]);
  valid(blocks);
  assert.equal(title, 'Field notes');
  assert.deepEqual(notices, [{ code: OFFICE_HTML_READ, path: '/blocks', line: 1, lines: 1, generator: 'google_docs' }]);
});

test("Google Docs' copied HTML: its font-weight:normal wrapper marks nothing, a list in a list nests in the item before it", () => {
  const page = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><p dir="ltr"><span style="font-weight:700">Bold</span><span style="font-weight:400"> plain</span></p><ol><li aria-level="1"><p><span>One</span></p></li><ol><li aria-level="2"><p><span>Inner</span></p></li></ol></ol></b>';
  const { blocks, notices } = readHtml(page);
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [{ type: 'strong', children: [t('Bold')] }, t(' plain')] },
    { type: 'list', ordered: true, items: [{ content: [t('One')], children: [{ type: 'list', ordered: true, items: [[t('Inner')]] }] }] },
  ]);
  valid(blocks);
  assert.deepEqual(notices.map((n) => n.generator), ['google_docs']);
});

const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office">
<head><meta name=Generator content="Microsoft Word 15 (filtered)"><title>Report</title>
<style><!--
p.MsoNormal, li.MsoNormal {font-family:"Calibri"}
span.Code {font-family:"Courier New"}
--></style></head>
<body lang=EN-US><div class=WordSection1>
<p class=MsoTitle>Survey report<o:p></o:p></p>
<p class=MsoHeading2>Method</p>
<p class=MsoNormal>We walked <b>each</b> plot and <span class=Code>logged</span> it.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<!--[if gte mso 9]><xml><o:shapedefaults v:ext="edit" spidmax="1026"/></xml><![endif]-->
<p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span><![endif]>Mark the plot<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:1.0in;text-indent:-.25in;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>a.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span><![endif]>Use <i>blue</i> tape<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>2.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span><![endif]>Count the trees<o:p></o:p></p>
</div></body></html>
`;

test('a Word export: MsoTitle and MsoHeading2 as headings, a monospace class as code, an mso-list numbered list with a level-2 item', () => {
  const { blocks, notices, title } = readHtml(WORD);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [t('Survey report')] },
    { type: 'heading', level: 2, content: [t('Method')] },
    {
      type: 'paragraph',
      content: [t('We walked '), { type: 'strong', children: [t('each')] }, t(' plot and '), { type: 'code', value: 'logged' }, t(' it.')],
    },
    {
      type: 'list',
      ordered: true,
      items: [
        { content: [t('Mark the plot')], children: [{ type: 'list', ordered: true, items: [[t('Use '), { type: 'em', children: [t('blue')] }, t(' tape')]] }] },
        [t('Count the trees')],
      ],
    },
  ]);
  valid(blocks);
  assert.equal(title, 'Survey report');
  assert.deepEqual(notices, [{ code: OFFICE_HTML_READ, path: '/blocks', line: 2, lines: 1, generator: 'word' }]);
});

test('a page from neither generator keeps its styles and classes unread, with no notice', () => {
  const { blocks, notices } = readHtml('<p class="title"><span style="font-weight:700">Plain</span> page</p>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('Plain page')] }]);
  assert.deepEqual(notices, []);
});
