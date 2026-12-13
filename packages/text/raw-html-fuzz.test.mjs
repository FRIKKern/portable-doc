// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';

const browserMarkdown = new MarkdownIt({ html: true });
const rawTags = [
  { opens: ['<script>', '<script type=x>', '<script>/*'], closes: ['</script>', '</SCRIPT>', '</script >', '</script\u00a0>'] },
  { opens: ['<style>', '<STYLE>', '<style>`'], closes: ['</style>', '</STYLE>', '</style >'] },
  { opens: ['<!--'], closes: ['-->'] },
];

const wrappedRawLabel = '![[<script>![<style>]</style>](x)]()w7x';
const commentLikeDestination = '[[<script>]</script>]("<!--)w3x-->';
const backtickWithoutCode = 'w0x <style>`*x</style>w2x*</style> w4x';
const backtickRunsUnlike = 'w0x <script>/*``</SCRIPT>w1x`*</script>';
const pinnedSources = [
  // #3099
  commentLikeDestination,
  '[![<script>/*][</script>](javascript:)](u "<!--")w3x-->',
  wrappedRawLabel,
  // #3100
  '[[<STYLE>][</style>]()w4x](/<style>)<script></style>',
  '[![[<script>/*][</script>]()]()](<script>)w3x</script>',
  '[<script>*</SCRIPT>w3x[<style>]</style>](*)</script>',
  '[![[<script>][</script>]()]()](<script>)w7x',
  '[<script>]</script>](/<!--)w6x-->',
  '[<script>_</script>[<script>]</script\u00a0>](_)w2x</script\u00a0>',
  // #3100: a raw close inside a mark opened in the raw body ends the raw text.
  'w0x <script>*</script>w1x*</script>',
  'w0x <STYLE>_</STYLE>w1x_</style >',
  'w0x <script>/*</SCRIPT>w1x/*</script\u00a0>',
  'w0x <style>~~</style>w1x~~</style>',
  // The later close stays where the import reads the text between unlike a
  // browser: in image alt text, after a raw tag a link cut short or one that
  // ended at a recovered close or kept its later close, past a close in a link
  // or another raw tag, across backtick text, past a recovered close, and
  // where a raw tag the earlier close uncovers could hide more.
  'w0x <script></script\u00a0>![<script type=x>/*</script >w1x[/*</script\u00a0>]]()',
  'w0x [<style>]()<script>/*</script>w1x*</script>',
  'w0x <script>/*/*</script\u00a0><style>/*</style>w1x*</STYLE>',
  'w0x <script type=x>_</script ><style>_</script ><script>/*</script >w1x/*</script>',
  'w0x <script>[</SCRIPT>]()<STYLE>_</script>w1x_</script>',
  'w0x ![[<script>/*]</STYLE>]()<STYLE></script>w1x*</script >',
  'w0x <script>/*`</SCRIPT><style>`*</script>w1x',
  'w0x <script>/*`</SCRIPT>w1x`*</script>',
  'w0x <STYLE>/*</style ><script>/*</script\u00a0>w1x</STYLE>',
  'w0x <script type=x>*</script><style>/*[</STYLE>]()</script >w1x',
  'w0x <script type=x>*</SCRIPT><style>[</STYLE>]()<script>/*`<style>`</style>w1x</script\u00a0>',
  'w0x <style>/*</style><script>/*`</script >w1x`</style>',
  'w0x [![<script>/*</script><style>*</script\u00a0>w1x]()]()</style>',
  'w0x <script>/*</script>[<style>]()w1x/*</script\u00a0>',
  // #3109: a backtick run with no closing run opens no code, but the import
  // still keeps the later close past any backtick text (expectedLosses).
  backtickWithoutCode,
  backtickRunsUnlike,
  // #3109: a mark opened in raw text, then a later close in a nested label's
  // destination. The browser ends the raw text at that later close, so w3x
  // stays hidden. The backtick in the raw body must not let the import end
  // the raw text at the earlier close.
  'w0x <style>*`</style>[[<style>]](</style>)w3x*</style> w4x',
  // label-raw-tag.test.mjs's closes in a mark opened inside raw text, with words.
  'w0x <style> *w1x</style>w2x* w3x </style> w4x',
  'w0x <style> **w1x</style>w2x** w3x </style> w4x',
  'w0x <style> ~~w1x</style>w2x~~ w3x </style> w4x',
  // #3107: a raw tag's first close in the label of a link opened in its body
  // ends the raw text, as in a browser, which reads that anchor as raw text.
  'w0x [a [<style>][</style>]() w1x](<style>) [a [<style>][</style>]() w2x](<style>) [a [<style>][</style>]() w3x](<style>) w4x',
  'w0x [a [<style>][</style>]() w1x](<style>) [b [<style>][</style>]() w2x](/u) w3x',
  'w0x [a [<script>][</SCRIPT>]() w1x](<script type=x>) [a [<script>][</script >]() w2x](/<script>) w3x',
  'w0x <style>) [b [<style>][</style>]() w1x](/u) w2x',
  'w0x <STYLE>[w1x</style>w2x](/u) w3x [w4x] `w5x` w6x',
  // The import keeps skipping such a link whole unless a browser provably
  // reads the same: a later raw tag that a mark bounds, a later close the
  // import recovers at, a link a browser does not form.
  'w0x <style>[</style>]()w1x *<style>* w2x',
  'w0x <script>[</SCRIPT>]()w1x <style></style\u00a0>w2x',
  'w0x <script>[</script>](javascript:<style>)w1x',
  // A raw tag a browser opens where the import ended a link, or inside one
  // only the import forms.
  'w0x [[<STYLE>][</STYLE>]()](/<STYLE>)<script>[</SCRIPT>]()w1x',
  'w0x <STYLE>[[]</STYLE>[<style>][</style >]()](/<style>)w1x',
  'w0x *<script>*<style>[</STYLE>]()w1x',
  // A browser does not form a javascript: link, so a comment opened in its
  // destination or title hides the text after it up to the comment's end.
  'w0x [![[<style>][</style>]()](/image.png)w2x](javascript: (<!--))-->w5x',
  'w0x [w1x](javascript: (<!--))w2x-->w3x',
  'w0x [w1x](vbscript:x "<!--") w2x **w3x** --> w4x',
  // #3109: parse5 ends raw text at a close inside a tag's attribute or a
  // comment (rendered as written), and at the first close in the label of a
  // link opened in the raw body, though a later close follows.
  'w0x <script>w1x<b title="</script>">w2x</b> w3x</script> w4x',
  'w0x <script>w1x<!-- </script> -->w2x</script> w3x',
  'w0x <style>w1x<!-- </style> -->w2x</style> w3x',
  'w0x <script>*[x</script>w1x*](u) w2x</script> w3x',
  'w0x <script>*w1x<!-- </script> -->w2x* w3x</script> w4x',
  'w0x <script><!--<script></script>--><b title="</script>">w1x</script> w2x',
  // A close in the label of a link opened in the raw body; an end tag with an
  // attribute; a bare tag right after the close (#3109).
  'w0x <script>[w1x<!-- </script> -->w2x](u) w3x</script> w4x',
  'w0x <script><b title="</script><i>">w1x</script> w2x',
  'w0x <script><b title="</script x>">w1x</script> w2x',
  // The import keeps the later close where it cannot read the rest as a
  // browser does (expectedLosses).
  'w0x  <script><!-- </script> --><!-- </script> -->]<b title="</style>">] w1x <style><b title="</style>"><script>*](u)</style> w2x',
  'w0x </i><!-- </script> --><script> w1x w2x<b title="</script>"><i>[</script></script >w3x*</i><style>**](u) w4x',
  // Each leaked a word without a guard: a later raw tag a browser reads on
  // past its close (double-escaped) or ends in an attribute, a mark or link
  // the shown text opens past the later close, a comment markdown-it reads
  // as text once an unended one was seen.
  'w0x <style>**](u)**</script ><b title="</style>"><!--<script> w1x <style><b title="</script>"><style>**<span title="<!--<script>"><script></script> w2x',
  'w0x </style><style></i><b title="</style>">***~~<!--<script><span title="<!--<script>">]<span title="<!--<script>"></script>~~ w1x',
  'w0x <script><span title="<!--<script>">]w1x</script>**<SCRIPT><i title=\'</script>\'><!-- w2x',
  'w0x --><script><i title=\'</script>\'>[**_</script ><script>**</b>" w1x',
  'w0x <b title="</script>"><SCRIPT><!-- </script> -->*<b title="<!--"></b>-->](/<script>)</script >[<SCRIPT>* w1x',
  'w0x <script><b title="<!--<script>"></script> <script><b title="</script>">w1x <!-- c -->',
  'w0x [` <!--<script></script\u00a0><span title="<!--<script>"><!--<script><b title="</script>"> w1x <!-- w2x --><!--<script></i>w3x w4x <b title="</script>"> w5x',
  // A double-escaped script (<!--<script> in an attribute) reads past the
  // close in a link it opened, to a close in a later comment: on main these
  // leaked the link's words.
  'w0x <!-- </script> --><b title="<!--">[w1x<!-- w2x -->](u)<b title="<!--<script>"><script><b title="<!--<script>">[x</script>w3x](u)<!-- </script> --> w4x',
  'w0x ]<script><b title="<!--<script>">w1x[x</script>w2x](u)w3x<!-- </script> -->] w4x',
  'w0x <b title="-->"><script><b title="-->">-->--><b title="<!--<script>">w1x[[x</script>w2x](u)<!-- </script> --><!-- </script> --><!-- </script> --> w3x',
  'w0x ![a<b title="w1x">](i)<b title="</script>"><script><b title="<!--<script>">[x</script>w2x](u)<!-- </script> --> w3x',

  'w0x <script>[x</script>w1x](u)<script><script>[<script>](u)<script><script>[w2x<!-- w3x -->](u)<b title="<!--<script>">[x</script>w4x](u) w5x',
  'w0x <b title="</script>">![w1x<script>w2x](i)<script>[w3x<!-- w4x -->](u)[[w5x<!-- w6x -->](u)*</style>[x</script>w7x](u)<script>![a<b title="w8x">](i)<b title="<!--<script>"><b title="<!--<script>">[x</script>w9x](u) w10x',
  'w0x ![a<b title="w1x">](i)<b title="-->">w2x<script><b title="<!--<script>"><style><style>[x</script>w3x](u)<!-- </script> --> w4x',
  'w0x <b title="-->"><script><script><b title="<!--<script>">[x</script>w1x](u) w2x w3x<!-- </script> --> w4x',
  // A raw tag the import opens where a browser reads image alt or style text:
  // the browser's own reading must end the raw text at the same close.
  'w0x <b title="-->"><!-- </script> --></style>![w1x<script>w2x](i)![a<b title="w3x">](i)</script>![w4x<script>w5x](i)<style><!-- </script> -->w6x</script ></style>--> w7x',
  'w0x [[w1x<!-- w2x -->](u)[-->--><!-- </script> -->![w3x<script>w4x](i)</style>![w5x<script>w6x](i)<style>]</script><script><b title="</script>"> w7x',
  'w0x *![a<b title="w1x">](i)[[<script>](u)<b title="<!--<script>">[x</script>w2x](u)![a<b title="w3x">](i)<script><b title="-->">-->[x</script>w4x](u) w5x',
  // #3109 review: the raw text is not ended early where the browser reads
  // the rest unlike the import: a link it does not form, whose title opens a
  // comment that hides w2x; a comment parse5 ends at --!>, before a style.
  'w0x <style>*<!-- </style> -->[w1x](javascript:x "<!--") w2x --> w3x',
  'w0x<script type=x><b e="</script >"><!-- w3x --!><Style><!-->*w6x',
  // A comment that opens in a rejected link's title inside a browser's raw
  // text still hides the text after that link (#3107), as on main.
  'w0x <Script><b title="<!--<script>">[w1x](javascript:x "</scr\nipt>") w2x w3x w4x ]<b title=</Script>>**[w5x](javascript:x \'<!--\') w6x --> w7x',
  'w0x ![w1x<script>w2x](i)<script>[x</script>w3x](u)<script><b title="<!--">] w4x <b title="-->">![w5x<script>w6x](i)[<b title="<!--<script>">[x</script>w7x](u) w8x',
  'w0x <script>*[x</script>w1x](u)<script>![w2x<script>w3x](i)<b title="<!--<script>">![a<b title="w4x">](i)</style>-->[</style>[x</script>w5x](u)[</style> w6x',
  // #3109: an image's alt shows its HTML as written, as a browser shows it.
  'w0x ![w1x<script>w2x</script>w3x](/i.png) w4x',
  'w0x ![w1x<!-- w2x -->](/i.png) w3x',
  'w0x ![<b title="w1x">](/i.png) w2x',
  'w0x [![w1x<style>w2x](/i.png) w3x](/u) w4x',
  'w0x ![w1x<script>]</script>](/i.png) w2x',
  // label-raw-tag.test.mjs's inputs, with words (#3109).
  'w0x [<style>](/u) w1x </style> w2x',
  'w0x [<script>](/u) w1x',
  'w0x [w1x<script>w2x](/u) w3x',
  'w0x [*<style>* w1x](/u) w2x </style> w3x',
  'w0x *<style>* w1x </style> w2x',
  'w0x **<style>** w1x </style> w2x',
  'w0x ~~<style>~~ w1x </style> w2x',
  'w0x *w1x<script>w2x* w3x',
  'w0x **w1x<script>w2x** w3x',
  'w0x ~~w1x<script>w2x~~ w3x',
  'w0x <style>[w1x](/u)</style> w2x',
  'w0x <style> [w1x</style>w2x](/u) w3x </style> w4x',
  'w0x <script> *[w1x</script>w2x*](/u) w3x </script> w4x',
];

// A recovered word changes this exact-input list, just as a newly lost word does.
// Both lists count against what a browser shows (markdown-it, then parse5), not
// against an older import: a word an older import kept that a browser hides is
// a leak fixed, not a loss.
const expectedLosses = new Map([
  [commentLikeDestination, ['w3x']],
  [wrappedRawLabel, ['w7x']],
  // #3109: a browser shows these words, but ending the raw text at the earlier
  // close past backtick text also ends it before a later close in a nested
  // label's destination, which leaks style or script text (the
  // destination-close shapes below). The import keeps the later close instead.
  [backtickWithoutCode, ['w2x']],
  [backtickRunsUnlike, ['w1x']],
  // #3107: a browser shows w1x, but the import keeps skipping the link whole
  // when a later raw tag ends unlike a browser's (at a mark, or at a close it
  // recovers at), as ending the raw text earlier would leak w2x.
  ['w0x <style>[</style>]()w1x *<style>* w2x', ['w1x']],
  ['w0x <script>[</SCRIPT>]()w1x <style></style\u00a0>w2x', ['w1x']],
  ['w0x [<STYLE>[w3x</style > w2x ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<STYLE>[w3x</style> ![**w1x**](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[w3x</SCRIPT> ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[w3x</SCRIPT> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[w3x</SCRIPT> ![w1x](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</SCRIPT> ![**w1x**](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</SCRIPT> ![**w1x**](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</SCRIPT> ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</script > ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</STYLE> w2x ![w1x](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style > ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style > ![w1x](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style > [w2x] ![w1x](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style> w2x ![w1x](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[w3x</STYLE> ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[w3x</STYLE> [w2x] ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[w3x</STYLE> w2x ![**w1x**](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  // #3109: a browser shows these words, but the import keeps the later close:
  // a later style ends in an attribute; a link the shown text opens holds the
  // later close.
  // A link a browser does not form follows, its title a comment: the import
  // keeps the later close (here none), as main does.
  ['w0x <style>*<!-- </style> -->[w1x](javascript:x "<!--") w2x --> w3x', ['w1x', 'w3x']],
  ['w0x  <script><!-- </script> --><!-- </script> -->]<b title="</style>">] w1x <style><b title="</style>"><script>*](u)</style> w2x', ['w1x']],
  ['w0x </i><!-- </script> --><script> w1x w2x<b title="</script>"><i>[</script></script >w3x*</i><style>**](u) w4x', ['w3x']],
  // #3109: a browser ends the raw text at a close in a link opened in its
  // body, but a later script reads past a close in a double-escaped comment
  // (<!--<script> in an attribute). The import no longer unwraps that link
  // (#3107): main did, and leaked the later script's words.
  // An image the import does not form (#146), or a later <script> a browser
  // reads as script text: the import keeps its old reading, without the leak
  // ending such a raw text early would bring. Main also loses w5x and w4x-w6x;
  // it shows the third input's w4x and w5x through #3107's reading of a script
  // a browser never opens.
  ['w0x <b title="-->"><!-- </script> --></style>![w1x<script>w2x](i)![a<b title="w3x">](i)</script>![w4x<script>w5x](i)<style><!-- </script> -->w6x</script ></style>--> w7x', ['w5x']],
  ['w0x [[w1x<!-- w2x -->](u)[-->--><!-- </script> -->![w3x<script>w4x](i)</style>![w5x<script>w6x](i)<style>]</script><script><b title="</script>"> w7x', ['w4x', 'w5x', 'w6x']],
  ['w0x *![a<b title="w1x">](i)[[<script>](u)<b title="<!--<script>">[x</script>w2x](u)![a<b title="w3x">](i)<script><b title="-->">-->[x</script>w4x](u) w5x', ['w4x', 'w5x']],
  ['w0x ![w1x<script>w2x](i)<script>[x</script>w3x](u)<script><b title="<!--">] w4x <b title="-->">![w5x<script>w6x](i)[<b title="<!--<script>">[x</script>w7x](u) w8x', ['w2x', 'w3x']],
  ['w0x <script>*[x</script>w1x](u)<script>![w2x<script>w3x](i)<b title="<!--<script>">![a<b title="w4x">](i)</style>-->[</style>[x</script>w5x](u)[</style> w6x', ['w1x']],
  ['w0x <script>[x</script>w1x](u)<script><script>[<script>](u)<script><script>[w2x<!-- w3x -->](u)<b title="<!--<script>">[x</script>w4x](u) w5x', ['w1x']],
  ['w0x <b title="</script>">![w1x<script>w2x](i)<script>[w3x<!-- w4x -->](u)[[w5x<!-- w6x -->](u)*</style>[x</script>w7x](u)<script>![a<b title="w8x">](i)<b title="<!--<script>"><b title="<!--<script>">[x</script>w9x](u) w10x', ['w2x', 'w7x']],
  // Without a confirmed HTML close the importer keeps the body hidden.
  ['w0x [![<script>/*</script><style>*</script\u00a0>w1x]()]()</style>', ['w1x']],
]);

// A browser-hidden word carried into PortableDoc is also an exact-input exception.
const expectedLeaks = new Map([
  ['w0x [![**w1x**](/image.png) `w2x` <script type=x>w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <script>/* ` */w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <script>/*[ ]w3x</script\u00a0> w4x](#tail) w5x', ['w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <script>/*{}w3x</script\u00a0> w4x](x) w5x', ['w5x']],
  ['w0x [![`w1x`](/image.png) `w2x` <script>/*[w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [![w1x](/image.png) [w2x] <script type=x>xw3x</script\u00a0> w4x](x) w5x', ['w5x']],
  ['w0x [![w1x](/image.png) [w2x] <script>xw3x</script\u00a0> w4x](x) w5x', ['w5x']],
  ['w0x [![w1x](/image.png) `w2x` <script type=x>[x]w3x</script\u00a0> w4x](x) w5x', ['w5x']],
  ['w0x [![w1x](/image.png) `w2x` <script>]w3x</script\u00a0> w4x](#tail) w5x', ['w5x']],
  ['w0x [[[<script type=x>][</script\u00a0>]()]w2x](/<script>)w5x', ['w5x']],
  ['w0x [[[<script type=x>][</script\u00a0>]()]w2x](/u "<!--") w5x', ['w5x']],
  ['w0x [[[<script type=x>][</script\u00a0>]()]w2x](#tail "<script>")</script\u00a0>w5x', ['w5x']],
  ['w0x [[[<script>][</script >]()]w2x](#tail "<style>") w5x', ['w5x']],
  ['w0x [[[<script>][</SCRIPT>]()]w2x](/<style>)w5x', ['w5x']],
  ['w0x [[[<script>/*][</script\u00a0>]()]w2x](#tail \'<script>\') w5x', ['w5x']],
  ['w0x [[[<script>/*][</script\u00a0>]()]w2x](#tail "<script>")w5x', ['w5x']],
  ['w0x [[[<script>/*][</script>]()]w2x](/<script>)w5x', ['w5x']],
  ['w0x [[[<style>][</style >]()]w2x](/<script>) w5x', ['w5x']],
  ['w0x [[[<style>][</style >]()]w2x](#tail \'<style>\')w5x', ['w5x']],
  ['w0x [[[<STYLE>][</style>]()]w2x](/u \'<script>\')w5x', ['w5x']],
  ['w0x [[<script type=x>[x]w3x</script\u00a0>] w2x ![w1x](/image.png)](/u) w5x', ['w5x']],
  ['w0x [[<script type=x>]w3x</script\u00a0>] ![w1x](/image.png) [w2x]](x) w5x', ['w5x']],
  ['w0x [[<script type=x>]w3x</script\u00a0>] w2x ![**w1x**](/image.png)](x) w5x', ['w5x']],
  ['w0x [[<script type=x>]w3x</script\u00a0>] w2x ![w1x](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [[<script type=x>{}w3x</script\u00a0>] ![w1x](/image.png) [w2x]](/u) w5x', ['w5x']],
  ['w0x [[<script type=x>/* ` */w3x</script\u00a0>] ![w1x](/image.png) `w2x`](/u) w5x', ['w5x']],
  ['w0x [[<script type=x>/* ` */w3x</script >] w2x ![`w1x`](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] w2x ![`w1x`](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>xw3x</script\u00a0>] ![`w1x`](/image.png) [w2x]](x) w5x', ['w5x']],
  ['w0x [[<script>[ ]w3x</script\u00a0>] ![w1x](/image.png) [w2x]](/u) w5x', ['w5x']],
  ['w0x [[<script>]w3x</script\u00a0>] w2x ![`w1x`](/image.png)](/u) w5x', ['w5x']],
  ['w0x [[<script>/* ` */w3x</script\u00a0>] ![**w1x**](/image.png) [w2x]](/u) w5x', ['w5x']],
  ['w0x [[<script>/* ` */w3x</script\u00a0>] [w2x] ![**w1x**](/image.png)](/u) w5x', ['w5x']],
  ['w0x [[<script>/* ` */w3x</script\u00a0>] w2x ![`w1x`](/image.png)](x) w5x', ['w5x']],
  ['w0x [[<script>/* ` */w3x</script>] ![`w1x`](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</script>] [w2x] ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</SCRIPT>] [w2x] ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*[x]w3x</script\u00a0>] w2x ![**w1x**](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [[<script>/*]w3x</script\u00a0>] ![`w1x`](/image.png) [w2x]](x) w5x', ['w5x']],
  ['w0x [[<script>/*]w3x</script\u00a0>] [w2x] ![**w1x**](/image.png)](/u) w5x', ['w5x']],
  ['w0x [[<script>/*{}w3x</script\u00a0>] [w2x] ![w1x](/image.png)](x) w5x', ['w5x']],
  ['w0x [[<script>/*/* ` */w3x</SCRIPT>] ![w1x](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*/* ` */w3x</script>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*w3x</script\u00a0>] [w2x] ![**w1x**](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [[<script>xw3x</script\u00a0>] ![**w1x**](/image.png) [w2x]](x) w5x', ['w5x']],
  ['w0x [[<script>xw3x</script\u00a0>] ![**w1x**](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [[<STYLE>][</style >]()w2x](/<script>)w5x', ['w5x']],
  ['w0x [[<style>][</STYLE>]()w2x](/u "<script>") w5x', ['w5x']],
  ['w0x [[<STYLE>/* ` */w3x</STYLE>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<style>`[ ]w3x</style>] ![**w1x**](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [[<style>`[ ]w3x</style>] ![`w1x`](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [[<style>`[x]w3x</style>] ![w1x](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [[<style>`][</style>]()w2x](/u \'<style>\') w5x', ['w5x']],
  ['w0x [[w2x] ![**w1x**](/image.png) <script>/*[ ]w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [[w2x] ![**w1x**](/image.png) <script>/*[x]w3x</script\u00a0> w4x](#tail) w5x', ['w5x']],
  ['w0x [[w2x] ![w1x](/image.png) <script>[ ]w3x</script\u00a0> w4x](#tail) w5x', ['w5x']],
  ['w0x [[w2x] ![w1x](/image.png) <script>/*]w3x</script\u00a0> w4x](#tail) w5x', ['w5x']],
  ['w0x [<script type=x>[x]w3x</script\u00a0> ![w1x](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<script type=x>[x]w3x</script\u00a0> w2x ![**w1x**](/image.png)](x) w5x', ['w5x']],
  ['w0x [<script type=x>/* ` */w3x</script > ![`w1x`](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>/* ` */w3x</script > ![`w1x`](/image.png) `w2x`](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>/* ` */w3x</script\u00a0> [w2x] ![w1x](/image.png)](x) w5x', ['w5x']],
  ['w0x [<script type=x>w3x</script\u00a0> w2x ![w1x](/image.png)](x) w5x', ['w5x']],
  ['w0x [<script type=x>xw3x</script\u00a0> ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<script>[x]w3x</script\u00a0> [w2x] ![**w1x**](/image.png)](/u) w5x', ['w5x']],
  ['w0x [<script>[x]w3x</script\u00a0> [w2x] ![**w1x**](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [<script>/* ` */w3x</script\u00a0> ![**w1x**](/image.png) [w2x]](/u) w5x', ['w5x']],
  ['w0x [<script>/* ` */w3x</script\u00a0> ![`w1x`](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [<script>/* ` */w3x</script> ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/* ` */w3x</SCRIPT> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> ![`w1x`](/image.png) [w2x]](/u) w5x', ['w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> w2x ![**w1x**](/image.png)](/u) w5x', ['w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> w2x ![`w1x`](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [<script>/*[w3x</script\u00a0> [w2x] ![`w1x`](/image.png)](x) w5x', ['w5x']],
  ['w0x [<script>/*]w3x</script\u00a0> ![w1x](/image.png) [w2x]](/u) w5x', ['w5x']],
  ['w0x [<script>/*{}w3x</script\u00a0> [w2x] ![**w1x**](/image.png)](x) w5x', ['w5x']],
  ['w0x [<script>/*{}w3x</script\u00a0> [w2x] ![w1x](/image.png)](x) w5x', ['w5x']],
  ['w0x [<script>/*/* ` */w3x</script > ![w1x](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*w3x</script\u00a0> ![**w1x**](/image.png) [w2x]](x) w5x', ['w5x']],
  ['w0x [<script>w3x</script\u00a0> ![**w1x**](/image.png) [w2x]](x) w5x', ['w5x']],
  ['w0x [<script>w3x</script\u00a0> ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<script>w3x</script\u00a0> [w2x] ![`w1x`](/image.png)](/u) w5x', ['w5x']],
  ['w0x [<STYLE>/* ` */w3x</style > [w2x] ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<STYLE>/* ` */w3x</STYLE> ![**w1x**](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>/* ` */w3x</style> ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[ ]w3x</STYLE> [w2x] ![`w1x`](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [<style>`[w3x</STYLE> ![**w1x**](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<style>`[w3x</STYLE> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w2x', 'w5x']],
  ['w0x [<style>`[w3x</style> ![w1x](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<style>`[x]w3x</style > ![**w1x**](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [<style>`[x]w3x</style > w2x ![`w1x`](/image.png)](#tail) w5x', ['w5x']],
  ['w0x [<style>`[x]w3x</STYLE> ![**w1x**](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [<style>`[x]w3x</style> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w2x', 'w5x']],
  ['w0x [<style>`[x]w3x</STYLE> ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<style>`]w3x</STYLE> ![`w1x`](/image.png) [w2x]](/u) w5x', ['w2x', 'w5x']],
  ['w0x [<style>`]w3x</style> ![`w1x`](/image.png) `w2x`](/u) w5x', ['w5x']],
  ['w0x [<style>`{}w3x</STYLE> ![**w1x**](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [<style>`w3x</style > ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<style>`w3x</style> ![w1x](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [<style>`xw3x</style > ![`w1x`](/image.png) [w2x]](x) w5x', ['w2x', 'w5x']],
  ['w0x [<style>`xw3x</style > w2x ![`w1x`](/image.png)](/u) w5x', ['w5x']],
  ['w0x [w2x ![**w1x**](/image.png) <script>[ ]w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [w2x ![**w1x**](/image.png) <script>/* ` */w3x</script\u00a0> w4x](x) w5x', ['w5x']],
  ['w0x [w2x ![**w1x**](/image.png) <script>/*[x]w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <script type=x>[x]w3x</script\u00a0> w4x](#tail) w5x', ['w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <script>/*{}w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <script>/*w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [w2x ![w1x](/image.png) <script type=x>w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  ['w0x [w2x ![w1x](/image.png) <script>[ ]w3x</script\u00a0> w4x](/u) w5x', ['w5x']],
  // As on main: the import ends the script at a close a browser reads past.
  ['w0x <Script><b title="<!--<script>">[w1x](javascript:x "</scr\nipt>") w2x w3x w4x ]<b title=</Script>>**[w5x](javascript:x \'<!--\') w6x --> w7x', ['w5x', 'w7x']],
  // As on main.
  ['w0x *![a<b title="w1x">](i)[[<script>](u)<b title="<!--<script>">[x</script>w2x](u)![a<b title="w3x">](i)<script><b title="-->">-->[x</script>w4x](u) w5x', ['w2x']],
  // #3109, as on main: label-raw-tag.test.mjs's kept shape ends a raw tag
  // opened in a link's label or a mark with it, where a browser's runs on.
  ['w0x [<style>](/u) w1x </style> w2x', ['w1x']],
  ['w0x [<script>](/u) w1x', ['w1x']],
  ['w0x [w1x<script>w2x](/u) w3x', ['w3x']],
  ['w0x [*<style>* w1x](/u) w2x </style> w3x', ['w1x', 'w2x']],
  ['w0x *<style>* w1x </style> w2x', ['w1x']],
  ['w0x **<style>** w1x </style> w2x', ['w1x']],
  ['w0x ~~<style>~~ w1x </style> w2x', ['w1x']],
  ['w0x *w1x<script>w2x* w3x', ['w3x']],
  ['w0x **w1x<script>w2x** w3x', ['w3x']],
  ['w0x ~~w1x<script>w2x~~ w3x', ['w3x']],
]);

// Vary raw-element boundaries, suffixes and bracket placement independently,
// with an ambiguous raw-only label like the review generator's in some cases.
function generate(next) {
  const pick = (choices) => choices[next(choices.length)];
  const { opens, closes } = pick(rawTags);
  const open = pick(opens);
  const close = pick(closes);
  const altMark = pick(['', '**', '`']);
  const image = `![${altMark}w1x${altMark}](/image.png)`;
  const nested = pick([`[w2x] ${image}`, `${image} [w2x]`, `w2x ${image}`, `${image} \`w2x\``]);
  const address = pick(['/u', 'x', '#tail']);
  const suffixTag = pick(['<script>', '<style>', '<!--']);
  const title = pick([`"${suffixTag}"`, `'${suffixTag}'`, `(${suffixTag})`]);
  const position = next(16);

  let label = nested;
  let destination = address;
  let tail = ' ';
  if (position === 0) {
    const rawOnly = `[${open}][${close}]()`;
    label = pick([rawOnly, `![${rawOnly}](/image.png)`, `[${rawOnly}]`]) + 'w2x';
    destination = pick([suffixTag, `/${suffixTag}`, `${address} ${title}`]);
    tail = pick(['', ' ', close]);
  } else if (position < 7) {
    const body = pick(['[', ']', '[x]', '[ ]', '/* ` */', '{}', 'x', '']);
    const raw = `${open}${body}w3x${close}`;
    label = pick([`${raw} ${nested}`, `${nested} ${raw} w4x`, `[${raw}] ${nested}`]);
  } else if (position < 12) {
    const tag = pick(['<script>', '<STYLE>', '<!--', '</style>']);
    destination = pick([tag, `/${tag}`]);
  } else {
    destination = `${address} ${title}`;
  }
  return `w0x [${label}](${destination})${tail}w5x`;
}

function browserText(node) {
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'script' || node.tagName === 'style') return '';
  // Count an image's fallback text. Link titles, URLs and comments contribute
  // no text. parse5 applies HTML tokenization to raw text and malformed tags.
  if (node.tagName === 'img') return node.attrs.find((attr) => attr.name === 'alt')?.value ?? '';
  return (node.childNodes ?? []).map(browserText).join('');
}

function importedText(nodes) {
  return nodes.map((node) => {
    if (node.type === 'text' || node.type === 'code') return node.value;
    if (node.type === 'image') return node.alt;
    return importedText(node.content ?? node.children ?? []);
  }).join('');
}

const words = (text) => text.match(/w[0-9]+x/g) ?? [];
const visibleWords = (source) => words(browserText(parseFragment(browserMarkdown.render(source))));

test('the raw HTML oracle counts visible text and image alt words', () => {
  const source = 'w0x [![w1x](/w2x)](/u "w3x") <script>w4x</script> <style>w5x</style> <!-- w6x --> w7x';
  assert.deepEqual(visibleWords(source), ['w0x', 'w1x', 'w7x']);
});

test('only HTML whitespace delimits a script or style end tag', () => {
  for (const name of ['script', 'style']) {
    const before = `w0x <${name}>w1x`;
    for (const space of ['\u00a0', '\u2003', '\u3000', '\ufeff']) {
      const fake = `</${name}${space}>`;
      for (const [source, shown] of [
        [`${before}${fake} w2x`, ['w0x']],
        [`<div>${before}${fake} w2x</div>`, ['w0x']],
        [`${before}<!-- ${fake} --> w2x</${name}\t> w3x`, ['w0x', 'w3x']],
      ]) {
        assert.deepEqual(visibleWords(source), shown, source);
        assert.deepEqual(words(importedText(fromMarkdown(source))), shown, source);
      }
    }
    for (const space of ['\t', '\n', '\f', '\r', ' ']) {
      const source = `<div>${before}</${name}${space}> w2x</div>`;
      assert.deepEqual(visibleWords(source), ['w0x', 'w2x'], source);
      assert.deepEqual(words(importedText(fromMarkdown(source))), ['w0x', 'w2x'], source);
    }
  }
});

test('nested raw HTML labels match the fixed-seed baselines for lost and leaked words', () => {
  const { losses, leaks } = underBudget(1500, () => {
    const next = seeded(61803398);
    const sources = Array.from({ length: 2048 }, () => generate(next));
    // Put a word before and after a later close. The label's close can use
    // Unicode whitespace, and the outside suffix can open a different tag.
    for (const open of ['<script>', '<script>/*', '<script type=x>']) {
      for (const close of rawTags[0].closes) {
        for (const destination of ['<script>', '<style>', '/<style>', '/u "<script>"']) {
          for (const tail of ['', '</script>']) {
            sources.push(`w0x [![[${open}][${close}]()](/image.png)w2x](${destination})w7x${tail}w8x`);
          }
        }
      }
    }
    const losses = new Map();
    const leaks = new Map();
    for (const source of sources.concat(pinnedSources)) {
      const visible = visibleWords(source);
      if (source.startsWith('w0x ')) assert.equal(visible[0], 'w0x', source);
      const visibleSet = new Set(visible);
      const imported = new Set(words(importedText(fromMarkdown(source))));
      const missing = visible.filter((word) => !imported.has(word)).sort();
      const extra = [...imported].filter((word) => !visibleSet.has(word)).sort();
      if (missing.length) losses.set(source, missing);
      if (extra.length) leaks.set(source, extra);
    }
    return { losses, leaks };
  });
  assert.deepEqual(losses, expectedLosses);
  assert.deepEqual(leaks, expectedLeaks);
});

// #3109: a mark opened in raw text, a backtick run, an earlier close, then a
// nested label with a later close in its destination. A browser ends the raw
// text at that later close, so the words before it stay hidden.
function generateDestinationClose(next) {
  const pick = (choices) => choices[next(choices.length)];
  const opener = (name) => pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name}>/*`]);
  const closer = (name) => pick([`</${name}>`, `</${name} >`, `</${name.toUpperCase()}>`, `</${name}\u00a0>`]);
  const name = pick(['script', 'style']);
  const open = opener(name);
  const mark = pick(['*', '**', '_', '~~']);
  const ticks = pick(['', '`', '``', '```', 'x`', '`x', '\\`']);
  const inner = pick(['script', 'style']);
  const innerOpen = opener(inner);
  const label = pick([`[[${innerOpen}]]`, `[[${innerOpen}])]`, `[[${innerOpen}]`, `[${innerOpen}]`, `![[${innerOpen}]]`, `[[${innerOpen}][x]]`]);
  const destination = pick([`(${closer(inner)})`, `(/${closer(inner)})`, `(u "${closer(inner)}")`, `(<${closer(inner)}>)`]);
  const tail = pick(['', ` w5x ${closer(name)} w6x`, closer(name), ' `', '`']);
  return `w0x ${open}${pick(['', ' '])}${mark}${ticks}${pick(['', 'w1x'])}${closer(name)}${pick(['', 'w2x'])}${label}${destination}w3x${mark}${pick(['', '`', '``', ' `'])}${closer(name)} w4x${tail}`;
}

// Main leaks and loses words in this shape already (#3109). The maps pin them,
// so a new leak or loss fails here, and a fix updates them.
const destinationCloseLosses = new Map([
  ['w0x <script>/*~~```</script >w2x[[<style>/*](<</style >>)w3x~~</script > w4x w5x </SCRIPT> w6x', ['w2x', 'w3x']],
  ['w0x <style>/***</style >w2x[<style>/*](u "</style\u00a0>")w3x**``</style\u00a0> w4x `', ['w2x']],
  ['w0x <script>**`w1x</script>w2x[[<script>/*])](/</SCRIPT>)w3x**``</SCRIPT> w4x w5x </script> w6x', ['w2x']],
  ['w0x <script>**\\`w1x</script>w2x[<script>/*](</script >)w3x**``</script> w4x`', ['w2x']],
  ['w0x <script>/***```w1x</SCRIPT>w2x[[<script>/*])](<</script>>)w3x** `</script\u00a0> w4x', ['w2x', 'w3x']],
  ['w0x <STYLE> ~~`w1x</STYLE>[<script>/*](<</SCRIPT>>)w3x~~</STYLE> w4x</style>', ['w3x']],
  ['w0x <script> _`xw1x</script\u00a0>![[<script>]](<</script>>)w3x_``</script > w4x w5x </script > w6x', ['w3x']],
  ['w0x <SCRIPT>_```w1x</SCRIPT>w2x![[<SCRIPT>]](</script >)w3x_ `</script> w4x', ['w2x', 'w3x']],
  ['w0x <SCRIPT>*`x</script>w2x[[<SCRIPT>][x]](</script >)w3x*</SCRIPT> w4x w5x </script> w6x', ['w2x']],
  ['w0x <style>/* ~~`x</style >w2x[<script>](</script >)w3x~~</style\u00a0> w4x</style\u00a0>', ['w2x']],
  ['w0x <script>**``w1x</SCRIPT>w2x![[<style>]](</style>)w3x** `</script > w4x w5x </script > w6x', ['w2x', 'w3x']],
  ['w0x <style>/*~~``</style >w2x[[<STYLE>](u "</style>")w3x~~</style > w4x w5x </style\u00a0> w6x', ['w2x']],
  ['w0x <SCRIPT> **```w1x</SCRIPT>w2x[[<style>/*][x]](u "</style>")w3x**</SCRIPT> w4x `', ['w2x']],
  ['w0x <STYLE> ~~```</style >w2x[[<SCRIPT>][x]](</script >)w3x~~`</STYLE> w4x', ['w2x']],
  ['w0x <style>~~x`</STYLE>[[<script>/*](/</script >)w3x~~</style\u00a0> w4x</style >', ['w3x', 'w4x']],
  ['w0x <style> *`x</STYLE>w2x[[<style>/*]](u "</style\u00a0>")w3x*</STYLE> w4x w5x </STYLE> w6x', ['w2x']],
  ['w0x <script> *`</script >w2x![[<style>/*]](/</STYLE>)w3x*</script > w4x w5x </script > w6x', ['w2x', 'w3x']],
  // Without a confirmed HTML close the importer keeps the body hidden.
  ['w0x <style>/* ~~`</style\u00a0>[<script>](u "</script\u00a0>")w3x~~ `</STYLE> w4x `', ['w4x']],
]);

const destinationCloseLeaks = new Map([
  ['w0x <style> *</style>w2x[[<SCRIPT>][x]](</script >)w3x*`</style > w4x `', ['w3x', 'w4x']],
  ['w0x <style>/*~~x`w1x</STYLE>[[<style>/*])](u "</STYLE>")w3x~~``</style\u00a0> w4x`', ['w3x', 'w4x']],
  ['w0x <style>**\\`</style >[<script>/*](</script\u00a0>)w3x**</style> w4x</style\u00a0>', ['w4x']],
  ['w0x <SCRIPT>~~```</script>w2x[[<script>](</SCRIPT>)w3x~~`</script\u00a0> w4x `', ['w3x', 'w4x']],
  ['w0x <style>/* _```w1x</style >[<script>](/</script>)w3x_</style > w4x</style >', ['w4x']],
  ['w0x <style> *\\`</STYLE>[[<script>][x]](</script>)w3x*</style> w4x</style>', ['w3x', 'w4x']],
  ['w0x <script>~~\\`w1x</SCRIPT>[[<style>/*])](</style >)w3x~~ `</script> w4x`', ['w3x', 'w4x']],
  ['w0x <script>~~```</script >[[<style>])](/</style>)w3x~~ `</SCRIPT> w4x w5x </script> w6x', ['w4x', 'w5x', 'w6x']],
  ['w0x <style>/* ~~\\`w1x</style >w2x[[<script>/*][x]](</SCRIPT>)w3x~~`</style> w4x', ['w3x', 'w4x']],
  ['w0x <script>/*_``w1x</SCRIPT>w2x[<STYLE>](u "</style\u00a0>")w3x_ `</SCRIPT> w4x`', ['w3x', 'w4x']],
  ['w0x <SCRIPT> **```w1x</SCRIPT>w2x[[<style>/*][x]](u "</style>")w3x**</SCRIPT> w4x `', ['w4x']],
  ['w0x <STYLE> ~~```</style >w2x[[<SCRIPT>][x]](</script >)w3x~~`</STYLE> w4x', ['w4x']],
  ['w0x <script>/* **```</SCRIPT>w2x![[<style>/*]](<</style\u00a0>>)w3x** `</script\u00a0> w4x `', ['w3x', 'w4x']],
  ['w0x <style>/***```w1x</style >[[<STYLE>])](</style >)w3x**`</style\u00a0> w4x `', ['w3x', 'w4x']],
]);

test('destination closes after a mark opened in raw text match their fixed-seed baselines (#3109)', () => {
  const { losses, leaks } = underBudget(400, () => {
    const next = seeded(20261213);
    const losses = new Map();
    const leaks = new Map();
    for (let n = 0; n < 64; n++) {
      const source = generateDestinationClose(next);
      const visible = visibleWords(source);
      assert.equal(visible[0], 'w0x', source);
      const visibleSet = new Set(visible);
      const imported = new Set(words(importedText(fromMarkdown(source))));
      const missing = visible.filter((word) => !imported.has(word)).sort();
      const extra = [...imported].filter((word) => !visibleSet.has(word)).sort();
      if (missing.length) losses.set(source, missing);
      if (extra.length) leaks.set(source, extra);
    }
    return { losses, leaks };
  });
  assert.deepEqual(losses, destinationCloseLosses);
  assert.deepEqual(leaks, destinationCloseLeaks);
});

// #3109: a raw text's close inside a tag's attribute or a comment, a link
// opened in the raw body with the first close in its label, and HTML in an
// image's alt. Each W is a word of its own.
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
function generateTagClose(next) {
  const pick = (choices) => choices[next(choices.length)];
  const name = pick(['script', 'style']);
  const other = name === 'script' ? 'style' : 'script';
  const open = pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name} type=x>`, `<${name}>/*`]);
  const close = (n) => pick([`</${n}>`, `</${n.toUpperCase()}>`, `</${n} >`, `</${n}\t>`, `</${n}/>`, `</${n} x>`]);
  const holder = (n) => pick([
    `<b title="${close(n)}">`, `<i title='${close(n)}'>`, `<!-- ${close(n)} -->`, `<!--<script>${close(n)}-->`,
    `<!--<script> ${close(n)} </script>-->`, `<b title="<!--<script>">`, `<b title="${close(n)}<i>">`, `<?x ${close(n)} ?>`,
    `<b title="${close(n)}" x="W">`, `<b title="${close(other)}">`,
  ]);
  const piece = () => pick([
    'W', ' W ', holder(name), holder(name), holder(other), '*', '**', '_', '`', '[', ']', '](u)', '[W](u)', '[W', 'W](u)',
    close(name), `</${name} >`, `<${other}>`, open, '<!-- W -->', '-->',
  ]);
  let source = `W ${open}`;
  for (let n = 1 + next(7); n > 0; n--) source += piece();
  return numbered(`${source}${pick(['', ` W ${close(name)} W`, close(name), ' W'])} W`);
}
function generateLinkInRaw(next) {
  const pick = (choices) => choices[next(choices.length)];
  const name = pick(['script', 'style']);
  const open = pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name}>/*`]);
  const close = () => pick([`</${name}>`, `</${name.toUpperCase()}>`, `</${name} >`, `</${name} >`]);
  const mark = pick(['', '*', '**', '_', '~~']);
  const before = pick(['', 'x', 'W', '`', '[', '<!-- -->']);
  const inLabel = pick(['x', 'W', '', '[x]', '`x`', '*W*', `<${name}>`]);
  const after = pick(['W', `W${mark}`, ' W `c` W', ' [W](v) ', ` <${name === 'script' ? 'style' : 'script'}>W`, '<!-- W -->', 'W ![W](/i.png)']);
  const destination = pick(['(u)', '(javascript:x)', '(u "t")', '()', '[r]', `(/${close()})`]);
  const tail = pick(['', ` W${close()} W`, ` W ${close()} W ${close()} W`, ` W [W](u) ${close()} W`, ` *W* ${close()} \`W\` W`]);
  return numbered(`W ${open}${before}${mark}[${inLabel}${close()}${after}${mark}]${destination}${tail} W\n\n[r]: /r`);
}
function generateAlt(next) {
  const pick = (choices) => choices[next(choices.length)];
  const piece = () => pick([
    'W', ' W ', '<script>W</script>', '<style>W</style>', '<script>W', '<!-- W -->', '<b title="W">', '<b>W</b>', '</script>',
    '`W`', '*W*', '[W](u)', '![W](/j.png)', '![<script>W](/j.png)', '\\<b>', '&amp;', '<script>]</script>', '<style>[</style>',
    '[<script>](u)', '<script>`</script>`', '<!--', '](x)',
  ]);
  let label = '';
  for (let n = 1 + next(5); n > 0; n--) label += piece();
  const image = `![${label}](${pick(['/i.png', '', '/i.png "t"'])})`;
  return numbered(`W ${pick([image, `[${image} W](u) W`, `<script>W</script>${image}W`, `${image}W</script> W`, `<style>${image}</style> W`, `*${image}* W`])} W`);
}
function generateMarks(next) {
  const pick = (choices) => choices[next(choices.length)];
  const parts = ['<script>', '<style>', '</script>', '</style>', '<!-- </script> -->', '<b title="</script>">', '<b title="</style>">',
    '<!--<script>', '<span title="<!--<script>">', '*', '**', '_', '~~', 'W', ' W ', '[', ']', '](u)', '[W](u)', '`', '</script >', '<i>'];
  let source = 'W ';
  for (let n = 3 + next(14); n > 0; n--) source += pick(parts);
  return numbered(`${source}${pick(['', '* W', '** W', '_ W'])} W`);
}

// Main loses and leaks words in these shapes already. The maps pin them, so a
// new leak or loss fails here, and a fix updates them.
const closesAndAltLosses = new Map([
  ['w0x <STYLE><?x </style/> ?><!--<script></style/>-->[w1x<b title="</script/>"><i title=\'</style x>\'> w2x </style> w3x w4x', ['w1x', 'w2x']],
  ['w0x <style>/*<!-- w1x -->[<b title="</style >"><!-- w2x --></style\u00a0></style\u00a0> w3x </STYLE> w4x w5x', ['w3x']],
  ['w0x <SCRIPT>[_`**<i title=\'</SCRIPT>\'>][w1x](u)</script > w2x', ['w1x']],
  ['w0x <script type=x><style> w1x `[w2x](u)<!--<script> </script x> </script>--><b title="<!--<script>"> w3x', ['w3x']],
  ['w0x <SCRIPT>w1x**[[x]</script> w2x `c` w3x**](/</SCRIPT>) *w4x* </script > `w5x` w6x w7x\n\n[r]: /r', ['w2x', 'w3x', 'w4x']],
  ['w0x <script>~~[[x]</script ><!-- w1x -->~~](u) w2x [w3x](u) </script\u00a0> w4x w5x\n\n[r]: /r', ['w2x', 'w3x']],
  ['w0x <SCRIPT><!-- -->*[[x]</script >w1x ![w2x](/i.png)*](u "t") w3x [w4x](u) </script > w5x w6x\n\n[r]: /r', ['w1x', 'w2x', 'w3x', 'w4x']],
  ['w0x <style>/*x_[`x`</STYLE><!-- w1x -->_]() *w2x* </STYLE> `w3x` w4x w5x\n\n[r]: /r', ['w2x']],
  ['w0x <style>/*w1x[<style></style>w2x ![w3x](/i.png)](u "t") w4x\n\n[r]: /r', ['w2x', 'w3x', 'w4x']],
  ['w0x <style><!-- -->**[x</style > w1x `c` w2x**](u "t") *w3x* </STYLE> `w4x` w5x w6x\n\n[r]: /r', ['w1x', 'w2x', 'w3x']],
  ['w0x <style>x[<style></STYLE>w1x ![w2x](/i.png)](javascript:x) w3x\n\n[r]: /r', ['w1x', 'w2x', 'w3x']],
  ['w0x <SCRIPT>`[x</script><!-- w1x -->][r] w2x</script> w3x w4x\n\n[r]: /r', ['w2x']],
  ['w0x <script>w1x*[*w2x*</script ><!-- w3x -->*](u) w4x </script > w5x </script > w6x w7x\n\n[r]: /r', ['w4x']],
  ['w0x <style>/*<!-- -->_[</STYLE><!-- w1x -->_](u) w2x</style> w3x w4x\n\n[r]: /r', ['w2x']],
  ['w0x <style>/*[**[w1x</style><!-- w2x -->**][r] w3x </style> w4x </style > w5x w6x\n\n[r]: /r', ['w3x']],
  ['w0x <style>*[</style ><!-- w1x -->*](u "t") w2x</style> w3x w4x\n\n[r]: /r', ['w2x']],
  ['w0x <script>x~~[w1x</script> w2x `c` w3x~~](javascript:x) *w4x* </SCRIPT> `w5x` w6x w7x\n\n[r]: /r', ['w2x', 'w3x', 'w4x']],
  ['w0x <script>x**[*w1x*</script > w2x `c` w3x**]() w4x</script\u00a0> w5x w6x\n\n[r]: /r', ['w2x', 'w3x', 'w4x']],
  ['w0x <script>/*w1x**[x</SCRIPT><!-- w2x -->**]() *w3x* </script\u00a0> `w4x` w5x w6x\n\n[r]: /r', ['w3x']],
  ['w0x <script>/*~~[w1x</script ><!-- w2x -->~~](/</SCRIPT>) w3x </script > w4x </script> w5x w6x\n\n[r]: /r', ['w3x']],
  ['w0x <style>/*x*[</STYLE>w1x ![w2x](/i.png)*](u) w3x </style\u00a0> w4x </style> w5x w6x\n\n[r]: /r', ['w1x', 'w2x', 'w3x', 'w4x']],
  ['w0x <STYLE><!-- -->**[x</style> w1x `c` w2x**](u) w3x\n\n[r]: /r', ['w1x', 'w2x', 'w3x']],
  ['w0x <script><!-- -->~~[x</script> w1x `c` w2x~~]() w3x [w4x](u) </SCRIPT> w5x w6x\n\n[r]: /r', ['w1x', 'w2x', 'w3x', 'w4x']],
  ['w0x <script><!-- -->*[<script></script>w1x ![w2x](/i.png)*](u) w3x </script> w4x </script\u00a0> w5x w6x\n\n[r]: /r', ['w1x', 'w2x', 'w3x']],
  ['w0x ![![<script>w1x](/j.png)<style>[</style>*w2x*<style>w3x</style>](/i.png) w4x', ['w2x', 'w4x']],
  ['w0x [![![w1x](/j.png)&amp;<script>w2x<!--\\<b>](/i.png "t") w3x](u) w4x w5x', ['w2x']],
  ['w0x <script>w1x</script>![ w2x <!--<script>w3x]()w4x w5x', ['w3x']],
  ['w0x ![![<script>w1x](/j.png)<style>w2x</style><script>]</script>](/i.png)w3x</script> w4x w5x', ['w1x']],
  ['w0x <span title="<!--<script>"><script><!--<script><b title="</style>">*_<i></style>*<b title="</script>"></style><b title="</script>"> w1x * w2x w3x', ['w1x', 'w2x', 'w3x']],
  // Without a confirmed HTML close the importer keeps the body hidden.
  ['w0x <script></script\u00a0><!-- </script x> --><b title="</style x>">[ w1x w2x', ['w1x', 'w2x']],
]);

const closesAndAltLeaks = new Map([
  ['w0x <script>/*<?x </style\t> ?>`<b title="<!--<script>"><script>/**</script\t> w1x', ['w1x']],
  ['w0x <style>/*`**[[x]</style >w1x ![w2x](/i.png)**](javascript:x) *w3x* </style> `w4x` w5x w6x\n\n[r]: /r', ['w4x', 'w5x', 'w6x']],
  ['w0x <script>/*[`x`</script > <style>w1x]() *w2x* </script> `w3x` w4x w5x\n\n[r]: /r', ['w3x', 'w4x', 'w5x']],
  ['w0x <script>x*[*w1x*</SCRIPT> <style>w2x*][r] w3x </script> w4x </SCRIPT> w5x w6x\n\n[r]: /r', ['w4x', 'w5x', 'w6x']],
  ['w0x <script>w1x</script>![](x)<script>`</script>`</script>[<script>](u)](/i.png "t")w2x w3x', ['w2x', 'w3x']],
  ['w0x *![<b>w1x</b><style>[</style>[<script>](u)](/i.png "t")* w2x w3x', ['w2x', 'w3x']],
  ['w0x [![![<script>w1x](/j.png)](x)<script>w2x](/i.png) w3x](u) w4x w5x', ['w3x', 'w4x', 'w5x']],
  ['w0x <b title="</script>">****_<!--<script><!--<script></script></style></script\u00a0>~~<b title="</style>"><span title="<!--<script>">_<!--<script>[w1x](u)* w2x w3x', ['w2x', 'w3x']],
  ['w0x ~~<script><span title="<!--<script>">](u)<span title="<!--<script>"><b title="</style>"><!--<script>~~</script>*** w1x w2x', ['w1x', 'w2x']],
  ['w0x ](u)~~<!-- </script> --> w1x <b title="</style>"><style>*<!-- </script> -->~~[w2x](u)<b title="</style>">`[w3x](u)** w4x w5x', ['w2x']],
  ['w0x </style>](u)<!-- </script> -->***<!--<script><i><script>]<b title="</script>">*[<i></script\u00a0><!--<script>* w1x w2x', ['w1x', 'w2x']],
  ['w0x <script><span title="<!--<script>"></script>[w1x](u)</script\u00a0>](u)</script\u00a0><b title="</script>">** w2x w3x', ['w1x']],
]);

test('closes in a tag, a comment or a label, and HTML in an alt, match their fixed-seed baselines (#3109)', () => {
  const { losses, leaks } = underBudget(600, () => {
    const next = seeded(3109);
    const losses = new Map();
    const leaks = new Map();
    for (const generate of [generateTagClose, generateLinkInRaw, generateAlt, generateMarks]) {
      for (let n = 0; n < 64; n++) {
        const source = generate(next);
        const visible = visibleWords(source);
        const visibleSet = new Set(visible);
        const imported = new Set(words(importedText(fromMarkdown(source))));
        const missing = visible.filter((word) => !imported.has(word)).sort();
        const extra = [...imported].filter((word) => !visibleSet.has(word)).sort();
        if (missing.length) losses.set(source, missing);
        if (extra.length) leaks.set(source, extra);
      }
    }
    return { losses, leaks };
  });
  assert.deepEqual(losses, closesAndAltLosses);
  assert.deepEqual(leaks, closesAndAltLeaks);
});

// #3109: the shapes #3116 kept as losses: a close in a tag or comment in the
// label of a link opened in the raw body, an end tag with attributes, a bare tag
// after the close, and #3107's link label close inside marks.
function generateSplits(next) {
  const pick = (choices) => choices[next(choices.length)];
  const name = pick(['script', 'style']);
  const open = pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name} type=x>`]);
  const close = () => pick([`</${name}>`, `</${name.toUpperCase()}>`, `</${name} >`]);
  const end = pick([close(), `</${name} x>`, `</${name} a=b c>`, `</${name}\ta='>'>`, `</${name} a="b">`]);
  const rest = pick(['', '<i>', '</b>', '<br>', '<i></i>', 'x<b>']);
  const holder = pick([`<b title="${end}${rest}">`, `<i title='${end}${rest}'>`, `<!-- ${end}${rest} -->`]);
  const mark = pick(['', '*', '**', '_', '~~']);
  const body = pick([
    `${holder}W`,
    `[W${holder}W](u)`,
    `[W${holder}*W*](/u "t")`,
    `[W${holder}W][r]`,
    `${mark}[W${holder}W${mark}](u)`,
    ` [a${close()}W](u)`,
    ` ${mark}[a${close()}W${mark}](u)`,
  ]);
  const tail = pick(['', ` W${close()} W`, ` W ${close()} W ${close()} W`, ` *W* ${close()} \`W\` W`]);
  let source = `W ${open}${body}${tail} W`;
  const outer = pick(['', '', '*', '**', '_', '~~']);
  if (outer) source = `${outer}W ${source} W${outer}`;
  return numbered(`${source}\n\n[r]: /r`);
}

// Main loses 86 of these 96 sources' words. The one left: an end tag whose quoted
// attribute runs past markdown-it's tag, so the browser's end is not in one token.
const splitLosses = new Map([
  ['~~w0x w1x <script>[w2x<i title=\'</script\ta=\'>\'>\'>*w3x*](/u "t") w4x </script> w5x </SCRIPT> w6x w7x w8x~~\n\n[r]: /r', ['w3x', 'w4x']],
]);

test('closes in a link opened in raw text, end tags with attributes, tags after a close and closes in marks match their fixed-seed baselines (#3109)', () => {
  const { losses, leaks } = underBudget(400, () => {
    const next = seeded(3109);
    const losses = new Map();
    const leaks = new Map();
    for (let n = 0; n < 96; n++) {
      const source = generateSplits(next);
      const visible = visibleWords(source);
      const visibleSet = new Set(visible);
      const imported = new Set(words(importedText(fromMarkdown(source))));
      const missing = visible.filter((word) => !imported.has(word)).sort();
      const extra = [...imported].filter((word) => !visibleSet.has(word)).sort();
      if (missing.length) losses.set(source, missing);
      if (extra.length) leaks.set(source, extra);
    }
    return { losses, leaks };
  });
  assert.deepEqual(losses, splitLosses);
  assert.deepEqual(leaks, new Map());
});

test('splitting raw text at closes in tags, labels and marks scales with the source length (#3109)', (t) => {
  const shapes = [
    (n) => 'w0x <script>[w1x<!-- </script> -->w2x](u) w3x</script> w4x '.repeat(n),
    (n) => 'w0x <style><b title="</style a=\'>\' b c=d>">w1x</style> w2x '.repeat(n),
    (n) => 'w0x <script><b title="</script><i></b><br>">w1x</script> w2x '.repeat(n),
    (n) => `w0x <script><b title="</script>${'<i>x</i>'.repeat(n)}">w1x</script> w2x`,
    (n) => `*m ${'x <style> [a</style>w1x](https://a.example) w2x </style> w3x '.repeat(n)}m*`,
    // A self-closed raw tag split in a tag, read open, then with each raw text whole.
    (n) => '<style/>w0x<b title="</style>"> w1x '.repeat(n),
    (n) => 'w0x <script/>w1x <textarea/> <script> <!-- </script> --> w2x '.repeat(n),
    // Unicode-space closes past a split, and one past a long run of raw texts the browser opens.
    (n) => 'w0x <style><b title="</style>"><style>w1x</style\u00a0> w2x '.repeat(n),
    (n) => `w0x <style><b title="</style>">${'<style>x<b title="</style>">'.repeat(n)}</style\u00a0> w1x`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    // Each shape is one long paragraph. 500 to 2000 repetitions straddled the step where its tokens outgrow the
    // young heap: GitHub's ubuntu runners read 6.01x there with no change to the code, a Mac 2.6x to 4.2x. At 2000
    // to 8000 a Mac reads 3.8x to 4.6x; a quadratic still reads 16x.
    measure(1000);
    const small = [];
    const large = [];
    for (let run = 0; run < 5; run++) {
      small.push(measure(2000));
      large.push(measure(8000));
    }
    // Linear is 4x; quadratic would be 16x. The medians leave room for a loaded runner.
    const ratio = large.sort((a, b) => a - b)[2] / small.sort((a, b) => a - b)[2];
    t.diagnostic(`${ratio.toFixed(2)}x: ${shape(1).slice(0, 40)}`);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

// Fixed-seed follow-ups where the browser sees a close the import cannot
// align with its Markdown tokens, or reads the apparent raw opener as text.
// Recovering the tail at the Unicode space without that proof can leak it.
const unicodeCloseLosses = new Map([
  ['w0x  w1x [[w2x](u)<!--<script></script\u00a0><b title="</style>"><b title="</script>">w3x* w4x w5x', ['w3x', 'w4x', 'w5x']],
  ['w0x **<!--<script></script\u00a0><i> w1x <b title="</script>">]~~</script\u00a0>*`_ w2x w3x', ['w2x', 'w3x']],
  ['w0x **<!--<script><script></script\u00a0><b title="</script>"> w1x', ['w1x']],
  ['w0x <!--<script> w1x ~~<script><style> w2x </script\u00a0>~~*</script>](u)_ w3x ~~* w4x w5x', ['w3x', 'w4x', 'w5x']],
  ['w0x </script\u00a0><!--<script></script\u00a0>_<b title="</script>"><b title="</script>">_w1x[w2x](u)w3x* w4x w5x', ['w1x', 'w2x', 'w3x', 'w4x', 'w5x']],
  ['w0x <SCRIPT></script\u00a0><b title="</style>">_[w1x](u)<!--<script></script x>--><i title=\'</script/>\'></script x> w2x', ['w2x']],
  ['w0x <SCRIPT><b title="</style/>"></script\u00a0><b title="</script/>"> w1x w2x', ['w1x', 'w2x']],
  ['w0x <SCRIPT>[w1x</script\u00a0> w2x <!--<script> </script > </script>-->][w3x](u)w4x w5x', ['w3x', 'w4x', 'w5x']],
  ['w0x <SCRIPT>[w1x<SCRIPT><style></script\u00a0>`]<!-- </script\t> --> w2x w3x', ['w2x', 'w3x']],
  ['w0x <STYLE></style\u00a0><b title="</style/>"></style\u00a0> w1x w2x', ['w1x', 'w2x']],
  ['w0x <b title="</style>"><script></script\u00a0>**<script>w1xw2xw3x<!-- </script> --></script>*](u)** w4x w5x', ['w4x', 'w5x']],
  ['w0x <script type=x><?x </script/> ?>_`<i title=\'</SCRIPT>\'><b title="</style/>" x="w1x"></script\u00a0>](u) w2x', ['w2x']],
  ['w0x <script type=x><b title="</script/><i>"><script type=x>[w1x</script\u00a0><?x </script > ?>]] w2x w3x', ['w2x', 'w3x']],
  ['w0x <script>/*</script\u00a0>_<i title=\'</SCRIPT>\'></script\u00a0>_** w1x  w2x', ['w1x', 'w2x']],
  ['w0x <script>/*<script>/*</script\u00a0> w1x <!--<script> </style x> </script>-->w2x<b title="</SCRIPT><i>"> w3x w4x', ['w3x', 'w4x']],
  ['w0x <style type=x>**[w1x](u)](u)]</style\u00a0><?x </style x> ?> w2x', ['w2x']],
  ['w0x <style type=x></style\u00a0><!--<script></style >--> w1x </style x> w2x w3x', ['w1x', 'w2x', 'w3x']],
  ['w0x <style>/***<!--<script> </STYLE> </script>--></style\u00a0>]<!-- w1x --> w2x w3x', ['w2x', 'w3x']],
  ['w0x <style>/*_</style\u00a0><i title=\'</style>\'>w1x w2x', ['w1x', 'w2x']],
  ['w0x <style>/*~~`w1x</style>[[<SCRIPT>][x]](/</script\u00a0>)w3x~~`</style> w4x`', ['w4x']],
  ['w0x [![[<script>][</script\u00a0>]()](/image.png)w2x](<script>)</script\u00a0>w5x', ['w5x']],
  ['w0x ` w1x ]</script>`<!--<script>[w2x](u)<b title="</style>"></script\u00a0><b title="</script>"></script\u00a0> w3x _ w4x w5x', ['w3x', 'w4x', 'w5x']],
  ['w0x `_[w1x*<!--<script></script\u00a0>**<script>**</style><b title="</script>"></style></script\u00a0> w2x ** w3x w4x', ['w2x', 'w3x', 'w4x']],
  // From the repo generators at seeds 3109, 9101, 4242 and 1234. Main showed
  // these only by ending the raw text at the Unicode-space close; the first
  // and third leaked a word there too (w1x; w2x and w3x).
  // Six rows here are gone: the raw text now ends at a close in a tag or a
  // comment, or at an end tag with attributes, as a browser's does (#3109).
  ['w0x <STYLE>*</style\u00a0>* w1x <i title=\'</style\t>\'> w2x w3x', ['w2x', 'w3x']],
  ['w0x <script></script\u00a0>**<script><script>*<b title="</script>">`]** w1x w2x', ['w1x', 'w2x']],
  ['w0x <script>/*~~x`w1x</script\u00a0>w2x[[<style>]](</style>)w3x~~ `</script > w4x`', ['w4x']],
  // From a gate generator that mixes Unicode-space closes with <template>, early comment ends,
  // <img alt> and <svg>/<math> (same seeds). A <script/> or <style/> in <svg> or <math> is
  // closed, but a quoted '>' after it makes visibleText read the block as if not known, so the
  // tag reads open; with no HTML close the rest hides. Main showed the new losses (w3x, w5x, w1x,
  // w1x) only by ending at the Unicode-space close, here inside an attribute. Main lost w1x and w2x
  // of the first too. No leak.
  ['w0x\n\n<div>\n--!><textarea a=x><template\u2003><math><script/></svg>[w1x](u)[w2x](u)<b title="</script\u3000>"></script\u3000> w3x', ['w1x', 'w2x', 'w3x']],
  ['w0x\n\n<div>\n<template\u00a0> w1x w2xw3x<math><script/><b title="</script\u00a0>">--!><img\u3000alt="w4x"> w5x <template>\n\n<div>\nw6x\n</div>', ['w5x']],
  ['w0x\n\n</math>\n<math><script/>--!><!--><b title="</script\ufeff>"></template><img alt="w1x\u3000">\n\n<div>\nw2x\n</div>', ['w1x']],
  ['w0x\n\n<div>\n<svg><style/>--!></style\u2003><div></math><b title="</math\ufeff>"><math>--\ufeff>![w1x](/i.png)</template>\n\n<div>\nw2x\n</div>', ['w1x']],
]);

// Checked by hand: the import ends a raw text at a Unicode-space close (</style >) where
// the browser ended it earlier, unless a raw text the browser opens after that end runs past the
// close and hides the words after it. Main leaked w2x in the first. [source, browser, import]
test('a raw text recovered at a Unicode-space close leaks no words a later raw text hides (#3109)', () => {
  for (const [source, shown, imported] of [
    ['w0x <style><b title="</style>"><style>w1x</style > w2x', ['w0x'], ['w0x']],
    ['w0x <style>/*<b title="</style><i>">*<style>/*[w1x](u)</style >** w2x', ['w0x'], ['w0x']],
    // The second <script> ends at the ASCII close in the destination: w4x shows, as on main.
    ['w0x <script>/***```w1x</SCRIPT>w2x[[<script>/*])](<</script>>)w3x** `</script > w4x', ['w0x', 'w2x', 'w3x', 'w4x'], ['w0x', 'w4x']],
  ]) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(words(importedText(fromMarkdown(source))), imported, source);
  }
});

// From a census of 520,000 inputs on main fe7343229: the words this branch loses that main
// showed. Each is lost to keep a leak out (#3109):
// - the first three: the browser ends the raw text early, then opens a raw text that runs past
//   the Unicode-space close the import would recover at; recovering there could show the words
//   between, so the import keeps the body hidden. Main showed these only because that stretch held
//   none (and leaked w3x in the first).
// - the last two: a self-closed raw tag whose open reading, split, shows more than the closed
//   reading; it reads open with each raw text whole, which hides from the tag on.
const censusLosses = new Map([
  ['w0x <i>w1x_<script>[w2x](u)</style><!-- </script> --><script></script\u00a0>[w3x](u)</style></script\u00a0>_<!-- </script> --> w4x ** w5x w6x', ['w4x', 'w5x', 'w6x']],
  ['w0x ](u)<!--<script><b title="</script>"><style>`~~</script\u00a0>_]*<b title="</style>">_ w1x w2x', ['w1x', 'w2x']],
  ['w0x `~~<script><!-- </script> -->[_<b title="</script>"><span title="<!--<script>"><!--<script><!--<script>~~</script\u00a0><b title="</script>">[*<b title="</script>">* w1x w2x', ['w1x', 'w2x']],
  ['w0x <b title="<style/>"><xmp/> \\<svg><style/></svg><style/>*w1x* <b title="</style>"> w2x', ['w1x']],
  ['w0x <xmp/>[w1x](u) w2x  <script/>/*\nw3x  w4x <!-- </script> --> w5x', ['w3x', 'w4x']],
]);

test('the census losses that keep a leak out stay pinned, and leak nothing (#3109)', () => {
  for (const [source, expected] of censusLosses) {
    const visible = visibleWords(source);
    const imported = new Set(words(importedText(fromMarkdown(source))));
    assert.deepEqual(visible.filter((word) => !imported.has(word)).sort(), expected, source);
    assert.deepEqual([...imported].filter((word) => !visible.includes(word)), [], source);
  }
});

test('losses at ambiguous raw boundaries with Unicode space stay pinned, and leak nothing', () => {
  for (const [source, expected] of unicodeCloseLosses) {
    const visible = visibleWords(source);
    const imported = new Set(words(importedText(fromMarkdown(source))));
    const missing = visible.filter((word) => !imported.has(word)).sort();
    assert.deepEqual(missing, expected, source);
    assert.deepEqual([...imported].filter((word) => !visible.includes(word)), [], source);
  }
});
