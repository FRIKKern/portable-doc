// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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
]);

// A browser-hidden word carried into PortableDoc is also an exact-input exception.
const expectedLeaks = new Map([
  ['w0x [![**w1x**](/image.png) `w2x` <script type=x>w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <script>/* ` */w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <script>/*[ ]w3x</script\u00a0> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <script>/*{}w3x</script\u00a0> w4x](x) w5x', ['w4x', 'w5x']],
  ['w0x [![`w1x`](/image.png) `w2x` <script>/*[w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [![w1x](/image.png) [w2x] <script type=x>xw3x</script\u00a0> w4x](x) w5x', ['w4x', 'w5x']],
  ['w0x [![w1x](/image.png) [w2x] <script>xw3x</script\u00a0> w4x](x) w5x', ['w4x', 'w5x']],
  ['w0x [![w1x](/image.png) `w2x` <script type=x>[x]w3x</script\u00a0> w4x](x) w5x', ['w4x', 'w5x']],
  ['w0x [![w1x](/image.png) `w2x` <script>]w3x</script\u00a0> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [[[<script type=x>][</script\u00a0>]()]w2x](/<script>)w5x', ['w2x', 'w5x']],
  ['w0x [[[<script type=x>][</script\u00a0>]()]w2x](/u "<!--") w5x', ['w2x', 'w5x']],
  ['w0x [[[<script type=x>][</script\u00a0>]()]w2x](#tail "<script>")</script\u00a0>w5x', ['w2x', 'w5x']],
  ['w0x [[[<script>][</script >]()]w2x](#tail "<style>") w5x', ['w5x']],
  ['w0x [[[<script>][</SCRIPT>]()]w2x](/<style>)w5x', ['w5x']],
  ['w0x [[[<script>/*][</script\u00a0>]()]w2x](#tail \'<script>\') w5x', ['w2x', 'w5x']],
  ['w0x [[[<script>/*][</script\u00a0>]()]w2x](#tail "<script>")w5x', ['w2x', 'w5x']],
  ['w0x [[[<script>/*][</script>]()]w2x](/<script>)w5x', ['w5x']],
  ['w0x [[[<style>][</style >]()]w2x](/<script>) w5x', ['w5x']],
  ['w0x [[[<style>][</style >]()]w2x](#tail \'<style>\')w5x', ['w5x']],
  ['w0x [[[<STYLE>][</style>]()]w2x](/u \'<script>\')w5x', ['w5x']],
  ['w0x [[<script type=x>[x]w3x</script\u00a0>] w2x ![w1x](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>]w3x</script\u00a0>] ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>]w3x</script\u00a0>] w2x ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>]w3x</script\u00a0>] w2x ![w1x](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>{}w3x</script\u00a0>] ![w1x](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</script\u00a0>] ![w1x](/image.png) `w2x`](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</script >] w2x ![`w1x`](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] w2x ![`w1x`](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>/* ` */w3x</SCRIPT>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script type=x>xw3x</script\u00a0>] ![`w1x`](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>[ ]w3x</script\u00a0>] ![w1x](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>]w3x</script\u00a0>] w2x ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</script\u00a0>] ![**w1x**](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</script\u00a0>] [w2x] ![**w1x**](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</script\u00a0>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</script>] ![`w1x`](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</script>] [w2x] ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/* ` */w3x</SCRIPT>] [w2x] ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*[x]w3x</script\u00a0>] w2x ![**w1x**](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*][</script\u00a0>]()w2x](<script>)w5x', ['w2x']],
  ['w0x [[<script>/*]w3x</script\u00a0>] ![`w1x`](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*]w3x</script\u00a0>] [w2x] ![**w1x**](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*{}w3x</script\u00a0>] [w2x] ![w1x](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*/* ` */w3x</SCRIPT>] ![w1x](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*/* ` */w3x</script>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>/*w3x</script\u00a0>] [w2x] ![**w1x**](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>xw3x</script\u00a0>] ![**w1x**](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<script>xw3x</script\u00a0>] ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<STYLE>][</style >]()w2x](/<script>)w5x', ['w5x']],
  ['w0x [[<style>][</STYLE>]()w2x](/u "<script>") w5x', ['w5x']],
  ['w0x [[<STYLE>/* ` */w3x</STYLE>] w2x ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[<style>`[ ]w3x</style>] ![**w1x**](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [[<style>`[ ]w3x</style>] ![`w1x`](/image.png) `w2x`](x) w5x', ['w5x']],
  ['w0x [[<style>`[x]w3x</style>] ![w1x](/image.png) `w2x`](#tail) w5x', ['w5x']],
  ['w0x [[<style>`][</style>]()w2x](/u \'<style>\') w5x', ['w5x']],
  ['w0x [[w2x] ![**w1x**](/image.png) <script>/*[ ]w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [[w2x] ![**w1x**](/image.png) <script>/*[x]w3x</script\u00a0> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [[w2x] ![w1x](/image.png) <script>[ ]w3x</script\u00a0> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [[w2x] ![w1x](/image.png) <script>/*]w3x</script\u00a0> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [<script type=x>[x]w3x</script\u00a0> ![w1x](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[x]w3x</script\u00a0> w2x ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>/* ` */w3x</script > ![`w1x`](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>/* ` */w3x</script > ![`w1x`](/image.png) `w2x`](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>/* ` */w3x</script\u00a0> [w2x] ![w1x](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>w3x</script\u00a0> w2x ![w1x](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>xw3x</script\u00a0> ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[x]w3x</script\u00a0> [w2x] ![**w1x**](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[x]w3x</script\u00a0> [w2x] ![**w1x**](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/* ` */w3x</script\u00a0> ![**w1x**](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/* ` */w3x</script\u00a0> ![`w1x`](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/* ` */w3x</script> ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/* ` */w3x</SCRIPT> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> ![`w1x`](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> w2x ![**w1x**](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*[ ]w3x</script\u00a0> w2x ![`w1x`](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*[w3x</script\u00a0> [w2x] ![`w1x`](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*]w3x</script\u00a0> ![w1x](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*{}w3x</script\u00a0> [w2x] ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*{}w3x</script\u00a0> [w2x] ![w1x](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*/* ` */w3x</script > ![w1x](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>/*w3x</script\u00a0> ![**w1x**](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>w3x</script\u00a0> ![**w1x**](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>w3x</script\u00a0> ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>w3x</script\u00a0> [w2x] ![`w1x`](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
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
  ['w0x [w2x ![**w1x**](/image.png) <script>[ ]w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![**w1x**](/image.png) <script>/* ` */w3x</script\u00a0> w4x](x) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![**w1x**](/image.png) <script>/*[x]w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <script type=x>[x]w3x</script\u00a0> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <script>/*{}w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <script>/*w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![w1x](/image.png) <script type=x>w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![w1x](/image.png) <script>[ ]w3x</script\u00a0> w4x](/u) w5x', ['w4x', 'w5x']],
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
]);

const destinationCloseLeaks = new Map([
  ['w0x <style>/***</style >w2x[<style>/*](u "</style\u00a0>")w3x**``</style\u00a0> w4x `', ['w4x']],
  ['w0x <style> *</style>w2x[[<SCRIPT>][x]](</script >)w3x*`</style > w4x `', ['w3x', 'w4x']],
  ['w0x <style>/*~~x`w1x</STYLE>[[<style>/*])](u "</STYLE>")w3x~~``</style\u00a0> w4x`', ['w3x', 'w4x']],
  ['w0x <style>**\\`</style >[<script>/*](</script\u00a0>)w3x**</style> w4x</style\u00a0>', ['w4x']],
  ['w0x <SCRIPT>~~```</script>w2x[[<script>](</SCRIPT>)w3x~~`</script\u00a0> w4x `', ['w3x', 'w4x']],
  ['w0x <style>/* _```w1x</style >[<script>](/</script>)w3x_</style > w4x</style >', ['w4x']],
  ['w0x <style>_``w1x</STYLE>[[<script>])](</script>)w3x_``</style\u00a0> w4x `', ['w4x']],
  ['w0x <style> *\\`</STYLE>[[<script>][x]](</script>)w3x*</style> w4x</style>', ['w3x', 'w4x']],
  ['w0x <script>~~\\`w1x</SCRIPT>[[<style>/*])](</style >)w3x~~ `</script> w4x`', ['w3x', 'w4x']],
  ['w0x <script>~~```</script >[[<style>])](/</style>)w3x~~ `</SCRIPT> w4x w5x </script> w6x', ['w4x', 'w5x', 'w6x']],
  ['w0x <style>/* ~~\\`w1x</style >w2x[[<script>/*][x]](</SCRIPT>)w3x~~`</style> w4x', ['w3x', 'w4x']],
  ['w0x <script>/*_``w1x</SCRIPT>w2x[<STYLE>](u "</style\u00a0>")w3x_ `</SCRIPT> w4x`', ['w3x', 'w4x']],
  ['w0x <script>/*_``</SCRIPT>w2x[[<script>/*])](<</script\u00a0>>)w3x_``</SCRIPT> w4x w5x </script> w6x', ['w3x']],
  ['w0x <style>/* ~~`x</style >w2x[<script>](</script >)w3x~~</style\u00a0> w4x</style\u00a0>', ['w4x']],
  ['w0x <script>*x`</script >[[<script>]](/</script>)w3x*</script\u00a0> w4x', ['w4x']],
  ['w0x <STYLE>*x`</style\u00a0>w2x[[<script>/*][x]](u "</SCRIPT>")w3x*`</style\u00a0> w4x `', ['w4x']],
  ['w0x <SCRIPT>_``w1x</script>w2x[[<SCRIPT>][x]](u "</script\u00a0>")w3x_``</script\u00a0> w4x w5x </script\u00a0> w6x', ['w4x', 'w5x', 'w6x']],
  ['w0x <SCRIPT> **```w1x</SCRIPT>w2x[[<style>/*][x]](u "</style>")w3x**</SCRIPT> w4x `', ['w4x']],
  ['w0x <STYLE> _```</style\u00a0>![[<SCRIPT>]](u "</SCRIPT>")w3x_ `</STYLE> w4x `', ['w3x', 'w4x']],
  ['w0x <STYLE> ~~```</style >w2x[[<SCRIPT>][x]](</script >)w3x~~`</STYLE> w4x', ['w4x']],
  ['w0x <script>/* **```</SCRIPT>w2x![[<style>/*]](<</style\u00a0>>)w3x** `</script\u00a0> w4x `', ['w3x', 'w4x']],
  ['w0x <style>/* ~~`</style\u00a0>[<script>](u "</script\u00a0>")w3x~~ `</STYLE> w4x `', ['w3x']],
  ['w0x <style>/***```w1x</style >[[<STYLE>])](</style >)w3x**`</style\u00a0> w4x `', ['w3x', 'w4x']],
  ['w0x <style>~~```</style>[[<script>])](u "</script\u00a0>")w3x~~ `</style > w4x `', ['w3x', 'w4x']],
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
