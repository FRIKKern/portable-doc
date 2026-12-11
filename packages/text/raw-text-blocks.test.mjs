// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';
import { browserStream } from './raw-text-blocks.js';
import { fastestRatio, threadMicros } from './test/thread-cpu.mjs';

// #3109: a <style>, <script> or comment a block leaves open runs on, in a browser,
// through the blocks after it, to its close or to the end of the page.

const browserMarkdown = new MarkdownIt({ html: true });
function browserText(node) {
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'script' || node.tagName === 'style') return '';
  if (node.tagName === 'img') return node.attrs.find((attr) => attr.name === 'alt')?.value ?? '';
  return (node.childNodes ?? []).map(browserText).join('');
}
// Every text the import shows, in every block's shape (a list's items, a table's cells too).
function importedText(value) {
  if (Array.isArray(value)) return value.map(importedText).join(' ');
  if (!value || typeof value !== 'object') return '';
  let text = '';
  for (const [key, inner] of Object.entries(value)) {
    if ((key === 'value' || key === 'alt') && typeof inner === 'string') text += ` ${inner}`;
    else if (typeof inner === 'object') text += ` ${importedText(inner)}`;
  }
  return text;
}
const words = (text) => text.match(/w[0-9]+x|secret/g) ?? [];
const visibleWords = (source) => words(browserText(parseFragment(browserMarkdown.render(source))));
const importedWords = (source) => words(importedText(fromMarkdown(source)));
const t = (value) => ({ type: 'text', value });
const paragraph = (...content) => ({ type: 'paragraph', content });
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};

test('a raw text one block leaves open hides the blocks after it, as a browser does (#3109)', () => {
  // The #3114 and #3116 reviews' inputs: words and a comment a browser hides.
  assert.deepEqual(fromMarkdown('w0x <style>\n\nw1x <script>w2x</script> w3x'), [paragraph(t('w0x '))]);
  assert.deepEqual(fromMarkdown('w0x <style> x\n\n![w1x<!-- secret -->](i)'), [paragraph(t('w0x '))]);
  // After a blank line, a quote, a list item, a heading, code, a table, an HTML block or a rule.
  const opens = ['<style>', '<STYLE>', '<style type=x>', '<script>', '<script>/*', '<SCRIPT >', '<style/>'];
  const after = ['\n\nw1x', '\n> w1x', '\n- w1x', '\n1. w1x', '\n# w1x', '\n```\nw1x\n```', '\n\n    w1x', '\n\n| w1x | a |\n| - | - |\n| w2x | b |',
    '\n<div>\nw1x\n</div>', '\n\n***\n\nw1x', '\n\n> - w1x', '\n\n[r]: /r\n\n[w1x][r]'];
  for (const open of opens) {
    for (const rest of after) {
      const source = `w0x ${open}${rest}`;
      assert.deepEqual(visibleWords(source), ['w0x'], source);
      assert.deepEqual(importedWords(source), ['w0x'], source);
    }
  }
  // In a list item, the items after it.
  assert.deepEqual(fromMarkdown('- w0x <style>\n- w1x\n- w2x'), [{ type: 'list', ordered: false, items: [[t('w0x ')]] }]);
});

test('the block a raw text closes in shows its text from the close on (#3109)', () => {
  const cases = [
    ['w0x <style>\n\nw1x </style> w2x', ['w0x', 'w2x']],
    ['w0x <style>\n\n> w1x </style> w2x\n\n# w3x', ['w0x', 'w2x', 'w3x']],
    ['- w0x <style>\n- w1x\n\nw2x </style> w3x', ['w0x', 'w3x']],
    ['w0x <style>\n\nw1x </style> w2x <style>\n\nw3x </style> w4x', ['w0x', 'w2x', 'w4x']],
    // A close in an attribute or a comment ends it, as parse5 reads it.
    ['w0x <style>\n\nw1x <b title="</style>"> w2x', ['w0x', 'w2x']],
    ['w0x <script>\n\nw1x <!-- </script> --> w2x', ['w0x', 'w2x']],
    ["w0x <script>\n\n- <i title='</script>'> w1x", ['w0x', 'w1x']],
    // A tag in the raw text is text to it: <script> in a <style> opens nothing.
    ['w0x <style>\n\nw1x <script> </style> w2x', ['w0x', 'w2x']],
    ['w0x <style>\n\n<div>\nw1x </style> w2x\n</div>\n\nw3x', ['w0x', 'w2x', 'w3x']],
    ['w0x <style>\n\n| a | b |\n| - | - |\n| w1x </style> w2x | w3x |', ['w0x', 'w2x', 'w3x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
  // Read on from the close as the import reads text, marks and all, where that shows the browser's words.
  assert.deepEqual(fromMarkdown('w0x <style>\n\nw1x </style> w2x *w3x*'), [
    paragraph(t('w0x ')), paragraph(t(' w2x '), { type: 'em', children: [t('w3x')] }),
  ]);
  // Else as the browser's text: here a quote mark and '>' after the close in the title.
  assert.deepEqual(fromMarkdown("w0x <script>\n\n- <i title='</script>'> w1x"), [
    paragraph(t('w0x ')), { type: 'list', ordered: false, items: [[t("'> w1x")]] },
  ]);
  // A table keeps its shape: the cells before the close are empty.
  const [, table] = fromMarkdown('w0x <style>\n\n| a | b |\n| - | - |\n| w1x </style> w2x | w3x |');
  assert.equal(table.type, 'table');
  assert.deepEqual(importedWords('w0x <style>\n\n| a | b |\n| - | - |\n| w1x </style> w2x | w3x |'), ['w0x', 'w2x', 'w3x']);
});

test('a comment or an escaped script an HTML block leaves open hides the blocks after it (#3109)', () => {
  const cases = [
    // An HTML block ends with its quote; its comment does not.
    ['> <!--\n> w0x\n\nw1x\n\n<b title="-->"> w2x', ['w2x']],
    ['- <!--\n- w0x\n\nw1x --> w2x\n\n<!-- -->w3x', ['w3x']],
    // A script's escaped comment: its close still ends it; in a double-escaped one, the second close does.
    ['> <script>\n> <!--\n\nw1x </script> w2x', ['w2x']],
    ['> <script>\n> <!--<script>\n\nw1x </script> w2x </script> w3x', ['w3x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
});

test('a tag a block leaves open reads on through the blocks after it, to its \'>\' or quote, as a browser reads it (census v2, J)', () => {
  // A browser reads such a tag on through the block tags and the blocks after it, as markdown-it
  // renders them, to a '>' or quote: the pass follows it there, and hides what it holds.
  const cases = [
    // The #3117 review's inputs: an attribute and a start tag left open (before: w1x w2x w3x).
    ['<div title="\n\na <style> b\n\nw1x\n\n<b title="x"> w2x\n\nw3x', ['w2x', 'w3x']],
    ['> <script\n\na <style> b\n\nw1x </script> w2x\n\nw3x', ['w2x', 'w3x']],
    ["- <div title='\n\na <script> b\n\nw1x\n\n<b title='x'> w2x", ['w2x']],
    // The end tag of a hidden raw text left open: the browser shows what follows its '>'.
    ['w0x <style>\n\n<div>\n</style a=\n\nw1x\n\nw2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <style>\n\n<div>\n</style\n\nw1x\n\nw2x', ['w0x', 'w1x', 'w2x']],
    // The census example: the quote runs to the end of the page.
    ['<div align="center>\n  w0x\n</div>\n\nw1x', []],
    // '"' in text is escaped (&quot;), so it closes nothing; "'" is not, nor a link's href, an
    // ordered list's start, a cell's align or a fence's class, which close a quote.
    ['<div title="w0x\n\nw1x " w2x\n\nw3x', []],
    ["<div title='w0x\n\nw1x it's w2x\n\nw3x", ['w3x']],
    ['<div title="w0x\n\n- w1x\n- w2x [w4x](u) w5x\n\nw3x', ['w4x', 'w5x', 'w3x']],
    ['<div title="w0x\n\nw1x\n\n3. w2x\n4. w3x', ['w2x', 'w3x']],
    ['<div title="w0x\n\n| w1x | w2x |\n| :- | - |\n| w3x | w4x |\n\nw5x', ['w1x', 'w2x', 'w3x', 'w4x', 'w5x']],
    ['<div title="w0x\n\n```js\nw1x\n```\n\nw3x', ['w1x', 'w3x']],
    // A tag or bogus comment left open ends at the next '>': a block's own tag.
    ['<div title=w0x\n\nw1x\n\nw3x', ['w1x', 'w3x']],
    ['<div><!x w0x\n\n# w1x\n\nw3x', ['w1x', 'w3x']],
    // In <svg>, a tag left open reads on as in HTML; a CDATA section is text.
    ['<svg><path d="w0x\n\nw1x\n\nw3x" />w4x</svg>\n\nw5x', ['w0x', 'w1x', 'w3x', 'w4x', 'w5x']],
    ['<div><svg><path d="w0x\n\nw1x\n\nw3x', []],
    ['<div><svg><![CDATA[w0x\n\nw1x\n\nw3x]]>w4x</svg>\n\nw5x', ['w0x', 'w1x', 'w3x', 'w4x', 'w5x']],
    // An <svg> <script> that no end tag closes (</noscript> is not its end) holds what follows the
    // '>': past it, the pass cannot tell the tree, so the block shows only what it knows shows, not
    // the rest read on its own (before: w1x). Week 52's gate, generateRS|1234|3056, minimised.
    ['w0x\n\n<svg>\n<g\n<noscript><script></noscript\n\n<!-->w1x\n\nw2x', ['w0x', 'w2x']],
    // The same without the comment: </noscript> closes nothing, as no <noscript> (raw text) can hold
    // an <svg>, so the <svg> <script> holds the next block (before, on main and since: w1x shown).
    ['w0x\n\n<svg>\n<w\n<noscript><script></noscript\n\nw1x', ['w0x']],
    ['w0x\n\n<svg>\n<w\n<style><script></style\n\nw1x\n\n<p></script>w2x</p>', ['w0x', 'w2x']],
    // So </title> is the <svg> <title>'s end, and the tree is known past it (week 52 had pinned w1x
    // lost here, generateRS|9101|3140 minimised).
    ['w0x\n\n<svg>\n<g\n\n<title></title><textarea>w1x\n\nw2x', ['w0x', 'w1x', 'w2x']],
    // Not on a stream that is not fed every block (here, past a <template> read only to follow the
    // tree): its stacks may be off, so </style> there still may pop below the <svg> (week 52's
    // census, generateTemplate|1000|3462: without this, w8x showed and w2x, w3x hid).
    ['w0x <template id=x>w1x\n1. </select><math><b title="</template\n>">\n   </template ></div><svg></style><style>\n\nw2x w3x<script>w4x w5x[w6x <template title="a>b"> w7x](u)\n\n</TEMPLATE>\n\nw8x', ['w0x', 'w2x', 'w3x']],
    // Past the close, a <select> the pass does not follow: the rest reads as on its own.
    ['<p>w0x <a href="u\n\n<img src="i.png" alt="w1x">\n<select><option>w2x</select> w3x', ['w0x', 'w2x', 'w3x']],
    ['<div>\n<?x w0x\n\nw1x it\'s w2x\n<select><option>w3x</select> w4x', ['w1x', 'w2x', 'w3x', 'w4x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(importedWords(source), shown, source);
    assert.deepEqual(visibleWords(source), shown, source);
  }
  // A <template> left open, which a later block's '>' ends: the block it ends in reads as before
  // (template-content.js reads what it opens), so the words in its tag still show (a known leak).
  const template = '<div>\n<template a="\n\nw0x [w1x](u) w2x\n\nw3x\n\n</template>\n\nw4x';
  assert.deepEqual(visibleWords(template), ['w4x']);
  assert.deepEqual(importedWords(template), ['w0x', 'w1x', 'w2x', 'w3x', 'w4x']);
});

test('an <img> left open across blocks shows its alt where its tag ends, as a browser does (census v2, J)', () => {
  for (const [source, shown] of [
    // The alt runs to the quote, through the tags and blocks between: their words are in it.
    ['<div>\n<img alt="w0x\n\nw1x [a](u "t") w2x\n\nw3x', ['w0x', 'w1x', 'w2x', 'w3x']],
    ["<div>\n<img src=x alt='w0x\n\nw1x it's w2x\n\nw3x", ['w0x', 'w1x', 'w3x']],
    // A value the tags between end: the alt is the first block's.
    ['<div>\n<img alt=w0x\n\nw1x\n\nw3x', ['w0x', 'w1x', 'w3x']],
    ['<div><img alt="w0x" src=x\n\nw1x\n\nw3x', ['w0x', 'w1x', 'w3x']],
    ['<div><img alt="w0x" src="x\n\nw1x\n\nw3x', []],
    // Ended before a rule, or by the tags that close the page's last block.
    ["<p>w0x <img src=x alt='w1x\nw2x\n\nw3x &#39; w4x\n\n---\n\nw5x", ['w0x', 'w1x', 'w2x', 'w3x', 'w5x']],
    ["<details>\n<img src=\"x\" alt=\"w2x\" title='w3x w4x\n\n---\n\nw7x it's w8x", ['w2x']],
  ]) {
    assert.deepEqual(new Set(importedWords(source)), new Set(shown), source);
    assert.deepEqual(new Set(visibleWords(source)), new Set(shown), source);
  }
});

test('where the import cannot render a block as a browser\'s markdown-it does, a tag left open hides the rest (census v2, J)', () => {
  // An admonition is the import's, a paragraph to the browser: what it gives the tag is not known.
  // A loss, not a leak: the browser shows nothing here, as the quote is never closed.
  assert.deepEqual(visibleWords('<div title="w0x\n\n!!! note\n    w1x\n\nw3x'), []);
  assert.deepEqual(importedWords('<div title="w0x\n\n!!! note\n    w1x\n\nw3x'), []);
  // Pinned loss: the browser ends the quote at the second paragraph's "'"; the import cannot say so.
  assert.deepEqual(visibleWords("<div title='w0x\n\n!!! note\n    w1x\n\nw2x ' w3x\n\nw4x"), ['w4x']);
  assert.deepEqual(importedWords("<div title='w0x\n\n!!! note\n    w1x\n\nw2x ' w3x\n\nw4x"), []);
});

test('a bogus comment a block leaves open ends at the next \'>\', as a browser reads it (#3109)', () => {
  const cases = [
    // The #3117 review's input: the bogus comment ends at </blockquote>, so the <script> hides w3x.
    ['> <?x\n\nw1x <script> w2x\n\nw3x', ['w1x']],
    ['- <?x\n- w1x <style>\n- w2x', ['w1x']],
    ['<div>\n</1x\n\nw1x <style> w2x\n\nw3x', ['w1x']],
    // With no tag between the blocks, the next block's text up to a '>' is in the comment.
    ['- <!-- --> </1\n  w1x <style>\n\nw2x', ['w2x']],
    ['- <!-- --> </1\n  w1x *w2x* w3x <style>\n\nw4x', ['w2x', 'w3x']],
    ['<!-- --> <!x\n<div>\nw1x <style>\n\nw2x', ['w1x']],
    // In an HTML block known to start in plain HTML, a bogus comment or tag left open hides the rest.
    ['<div>\n</1\n\n> <!--> </1 w1x', []],
    ['<div>\n</1\n\nw1x\n\n<!--> <?x w2x\n\nw3x', ['w1x', 'w3x']],
    ['<div>\n</1\n\nw1x\n\n<!--> <b w2x\n\nw3x', ['w1x', 'w3x']],
    // In <svg>, a CDATA section left open is text.
    ['w0x <!--\n\nw1x --> w2x\n\n<div><svg><![CDATA[w3x w4x\n\nw5x', ['w0x', 'w1x', 'w2x', 'w3x', 'w4x', 'w5x']],
    // In a <textarea>, it is text.
    ['<div>\n</1\n\nw1x\n\n<p><textarea> </1 w2x\n\nw3x', ['w1x', 'w2x', 'w3x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
});

test('on a page with no raw text or comment, an HTML block that leaves a tag, quote or bogus comment open hides the rest of it (census v2, J)', () => {
  // The rule above ran only on a page with a <script>, <style> or comment: most pages have none.
  for (const source of [
    '<div align="center>\n  w0x\n</div>',
    "<p title='w0x w1x",
    '<div title w0x',
    '</div><w0x w1x',
    '<?x w0x',
    '<![CDATA[ w0x',
    'w0x\n\n<div x="y>w1x',
    '- w0x\n\n  <div title="w1x',
  ]) {
    assert.ok(visibleWords(source).length <= 1, source);
    assert.deepEqual(importedWords(source), visibleWords(source), source);
  }
  // An <img> left open shows its alt where a later '>' ends its tag: read as before.
  const img = "<img src=\"i.png\" alt=\"w0x\">\n<img src=x alt='w1x '\n\n[w2x](u)";
  assert.deepEqual(visibleWords(img), ['w0x', 'w1x', 'w2x']);
  assert.deepEqual(importedWords(img), ['w0x', 'w1x', 'w2x']);
  // Past the block, the browser reads on to a '>' or quote: the pass follows it there (below).
  assert.deepEqual(importedWords('<div align="center>\n  w0x\n</div>\n\nw1x'), []);
  // In the block too: a quoted value that holds a '>', or a raw text's end tag with its quote left open.
  for (const source of ['<div>\n<img alt="w0x\n</div>\nw1x "w2x"\nw3x', '<div align="center">\n<p title=\'w0x w1x\n> w2x \'w3x\'', '<style>w0x</style a=" w1x\nw2x\n\n> w3x \'w4x\'\n\n</textarea> w5x']) {
    assert.deepEqual(importedWords(source), visibleWords(source), source);
  }
  // In <svg> or <math> too, but for <![CDATA[ (text there).
  for (const source of ['<div><svg width="9"><svg><path d="w2x w3x\nw4x', '<div>\n<math><mi title="w0x w1x\nw2x', '<div><math><!x w2x\n\nw3x', '<div><svg><![CDATA[ w0x w1x']) {
    assert.deepEqual(importedWords(source), visibleWords(source), source);
  }
});

test('a <textarea>, <iframe>… an HTML block closes reads to its close as text, and a tag, quote or bogus comment left open past it hides the rest (census v2, J, week 52)', () => {
  // The rule above held only up to such an element: past it, everything showed.
  for (const source of [
    '<iframe src=u></iframe>\n*w0x* <w1x\nw2x\n\n> w3x',
    '> <iframe src=u></iframe> [w0x]\n> `w1x`<![w2x](i.png)w3x w4x',
    '<div><textarea>w0x</textarea> w1x <p title="w2x\nw3x',
    '<div>\n<xmp><b>w0x</b></xmp> <p title=\'w1x\nw2x',
    '<div><noscript>w0x</noscript> <?x w1x',
    // Its text is raw to the first close: a comment or a quote in it is text.
    '<div><textarea><!--w0x--></textarea> w1x <a b\n\nw2x',
    '<div><textarea>w0x<a title="</textarea>">w1x',
    '<div><title>"w0x</title> w1x',
    // Its close's quote left open hides the rest, as a <script>'s does.
    '<div><noembed>w0x</noembed a="w1x\nw2x <b>w3x</b>',
    // In <svg>, a <title> is svg's: read as before.
    '<svg><title><style>w0x</style></title></svg>\n\nw1x',
  ]) {
    assert.deepEqual(importedWords(source), visibleWords(source), source);
  }
  // Where the block past the close reads unlike a browser (an <iframe> in <math>), it reads as before:
  // no word a browser hides shows.
  for (const source of ['<div>\n<title><!-- w0x</title>\n w1x\n<math>\n<iframe a=\'>\'><img alt="w2x"></iframe a="w3x\n\nw4x']) {
    const shown = visibleWords(source);
    assert.deepEqual(importedWords(source).filter((word) => !shown.includes(word)), [], source);
  }
});

test('a <textarea>, <iframe>… read to its close scales with the source length (census v2, J, week 52)', () => {
  const shapes = [
    (n) => '<div><textarea>a</textarea> w1x <b>x</b></div>\n\n'.repeat(n),
    (n) => `<div>\n${'<textarea>w</textarea> w1x '.repeat(n)}<a b`,
    (n) => `<div>\n${'<textarea>w1x '.repeat(n)}`,
    (n) => `<div>\n${'<xmp>w1x <iframe>w2x '.repeat(n)}</xmp a="`,
    (n) => `<div>${'<title>x</title> w1x '.repeat(n)}<math><iframe>`,
    (n) => '<iframe src=u></iframe>\nw0x <w1x\n\n'.repeat(n),
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('a <script> in an HTML block read from plain HTML ends where a browser\'s script data ends it, and the rules past it hold (census v2, J, I, week 52)', () => {
  // A closed <script> made the block read as not known past it: a <textarea> after it then turned the
  // "left open hides the rest" rule off. With no <!-- in it, its first close ends it; with one, its
  // escaped and double-escaped comments are followed.
  for (const source of [
    // The census's last random-Markdown leak (generateRandomMarkdown|1022|4840), minimised.
    '<div>\n<script>w17x</script><textarea>w19x</textarea>\n<w23x  \nw24x',
    '<div>\n<script>a</script >w5x<script>b</script x="a">w6x<w7x',
    // Class I: a <script> in its escaped comment is double-escaped; its first close does not end it.
    '<script><!--<script></script>w0x',
    '<SCRIPT type=x><!--<script></SCRIPT >w0x',
    '<div>\n<script><!--<script></script>w2x--></script>w3x\n<w23x\nw24x',
    '<div>\n<script><!-- document.write("<script></script>") //--></script> w1x <p title="w2x\nw3x',
  ]) {
    assert.deepEqual(importedWords(source), visibleWords(source), source);
  }
});

test('a <script> read to its browser end scales with the source length (week 52)', () => {
  const shapes = [
    (n) => '<div>\n' + '<script>w0x</script><textarea>w1x</textarea>'.repeat(n) + '<w2x',
    (n) => '<div>\n' + '<script><!--<script></script>w0x--></script>w1x '.repeat(n) + '<w2x',
    (n) => '<div>\n<script>' + '<!--<script></script>w1x '.repeat(n),
    (n) => '<div>\n<script>a</script>w1x<textarea>b</textarea>\n\n'.repeat(n) + '<div><!--',
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('a <select> closed in its block with only options in it does not stop the pass across blocks (week 52)', () => {
  // A browser's "in select" mode reads text and <option>, <optgroup> and <hr> tags as the body does.
  for (const source of [
    '<select><option>w0x</option></select>\n\n<div>\n<!-- w1x\n\nw2x',
    'w0x <select name=a><option value=b>w1x<option>w2x</option></select>\n\n<div title="w3x\n\nw4x',
    '- <select><optgroup label=a><option>w0x</option></optgroup><hr></select> [w1x](u)\n- w2x\n\n<style>w3x\n\nw4x',
    '<select>\n<option>w0x</option>\n</SELECT >\n\n<?x w1x\n\nw2x >w3x',
  ]) {
    assert.deepEqual(importedWords(source), visibleWords(source), source);
  }
  // Anything else in it (a tag it ignores, a comment, a quote), or no close: the pass stops there, as
  // before, and template-content.js carries a comment or raw text left open past it. A <style> it
  // ignores is not raw text there, so the comment after it hides w2x (before week 52's part 3: shown).
  for (const source of [
    '<select><option>w0x<style></option></select>\n\n<div>\n<!-- w1x\n\nw2x',
    '<select><option>w0x<xmp></option></select>\n\n<div>\n<!-- w1x\n\nw2x',
    '<select><option>w0x<style></option>\n\n<div>\n<!-- w1x\n\nw2x',
  ]) {
    assert.deepEqual(visibleWords(source), ['w0x'], source);
    assert.deepEqual(importedWords(source), ['w0x'], source);
  }
});

test('a <select> read as plain HTML scales with the source length (week 52)', () => {
  const shapes = [
    (n) => '<select><option>a</option></select> w1x\n\n<div>\n<!-- w2x -->\n\n'.repeat(n),
    (n) => `<div>${'<select><option>a</option></select> w1x '.repeat(n)}`,
    (n) => `<div>${'<select><option>a</option>'.repeat(n)}`,
    (n) => `<div><select>${'<option>a</option>w1x '.repeat(n)}`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('a <script> or <style> opened in a link\'s label, a mark or a wikilink, with no close after it, hides the rest of the page (census v2, H)', () => {
  for (const source of [
    'w0x [<script>](https://developer.mozilla.org/x) w1x',
    'w0x *<style>* w1x\n\nw2x',
    'w0x [<style/>]() w1x',
    '- w0x **<script>** w1x\n- w2x',
    '> w0x [[<script>]] w1x\n\nw2x',
    'w0x [[w1x <style>]] w2x',
    '| w0x | [<script>](u) w1x |\n| --- | --- |\n| w2x | w3x |\n\nw4x',
    '*w0x [<script>](u) w1x* w2x',
  ]) {
    // The browser shows only the words before the tag.
    const shown = visibleWords(source);
    assert.ok(shown.length && shown.every((w) => source.indexOf(w) < source.search(/<(?:script|style)/)), source);
    assert.deepEqual(importedWords(source), shown, source);
  }
  // A close later in the page: the raw text runs to it, as in a browser, and one a browser reads as
  // text (in a code block) is none.
  assert.deepEqual(importedWords('w0x [<style>](u) w1x\n\n```\n</style>\n```\n\nw2x'), ['w0x']);
  assert.deepEqual(importedWords('w0x [<style>](u) w1x </style> w2x'), ['w0x', 'w2x']);
  assert.deepEqual(importedWords('w0x [<style>](u) w1x\n\nw2x </style> w3x'), ['w0x', 'w3x']);
  // Nor on a page with <svg> or <math>, where a browser may read the tag as foreign content.
  assert.deepEqual(importedWords('w0x [<style>](u) w1x <svg></svg>'), ['w0x', 'w1x']);
});

test('a raw tag a label, mark or wikilink opens runs past it to its close, as in a browser (census v2 H)', () => {
  for (const source of [
    // The close in the same block: plain, in a mark, in another link's label, in a wikilink.
    'w0x [<script>](u) w1x </script> w2x',
    'w0x *<style>* w1x [a](u) </style> w2x *w3x*',
    'w0x [<script>](u) *w1x </script> w2x*',
    'w0x [<style>](u) w1x [w2x </style> w3x](v) w4x',
    'w0x [<style>](u) w1x [[w2x </style> w3x]] w4x',
    '[[<style>]] w1x </style> w2x',
    'w0x [[w1x|w2x <style>]] w3x </style> w4x',
    // The close in a tag's attribute or a comment: what follows the close in it shows.
    'w0x [<script>](u) w1x <b title="</script>">w2x</b>',
    'w0x [<script>](u) w1x <b title="</script> w2x">w3x</b>',
    'w0x [<script>](u) w1x <!-- </script> --> w2x',
    // A close in a code span, an address or an escaped one is none.
    'w0x [<script>](u) `</script>` w1x </script> w2x',
    'w0x [<script>](u) [w1x](</script>) w2x </script> w3x',
    'w0x [<script>](u) \\</script> w1x </script> w2x',
    // A later block, a list item, a table cell; a second opener after the close.
    'w0x [<style>](u) w1x\n\nw2x </style> w3x',
    '- w0x [<style>](u) w1x\n- w2x </style> w3x\n- w4x',
    '| w0x [<style>](u) w1x | w2x |\n| --- | --- |\n| w3x </style> w4x | w5x |',
    'w0x [<script>](u) w1x </script> w2x *<style>* w3x </style> w4x',
    // Where the import reads the label otherwise than a browser: the rest is the browser's text.
    '[w0x<script>x](/inner) w1x</script> w2x](/outer) w3x',
    'w0x [a<style>p{--x:`;}</style>`w1x` w2x](/x) w3x',
    // An image the import reads where a browser reads a link: the block is the browser's text.
    'w0x <script>w1x</script>![<style>[</style>w2x[<script>](u)](/i.png "t")w3x w4x',
    // A block the pass across blocks reads anew (found by the gate): as week 51 read it.
    'w0x w1x <b><style>`w2x w3x</b> <!-- </script> --> w4x\n\n***<style>` w5x_ `</style>` w6x\nUse the **w7x [<style>`w8x](u) w9x*\n\n1. w10x `</style>` w11x',
    '1. w0x w1x\n\n[ w2x<SCRIPT><!-- w3x][r] [w4x](u)\n| w5x | - w6x\n- w7x\n\n| w8x | [r]: /x\n\nw9x </SCRIPT > w10x\nUse the [* w11x<Style><!--*](u) <img alt="w12x">',
  ]) {
    const shown = visibleWords(source);
    assert.deepEqual(importedWords(source), shown, source);
  }
  // The shape past the close is kept: a link and a mark there are the import's own.
  assert.deepEqual(fromMarkdown('w0x [<script>](/u) w1x </script> [w2x](/v) *w3x*'), [{ type: 'paragraph', content: [
    { type: 'text', value: 'w0x ' }, { type: 'link', href: '/u', children: [{ type: 'text', value: '/u' }] }, { type: 'text', value: ' ' },
    { type: 'link', href: '/v', children: [{ type: 'text', value: 'w2x' }] }, { type: 'text', value: ' ' }, { type: 'em', children: [{ type: 'text', value: 'w3x' }] },
  ] }]);
});

test('a raw tag a label, mark or wikilink opens, with a close after it, scales with the source length (census v2 H)', () => {
  const shapes = [
    (n) => 'w0x [<script>](u) w1x </script> w2x '.repeat(n),
    (n) => '[<style>](u) w1x\n\nw2x </style> w3x\n\n'.repeat(n),
    (n) => '*<style>* w1x [a](u) </style> *w2x* '.repeat(n),
    (n) => '[[a|<style>]] w1x </style> w2x '.repeat(n),
    (n) => '[a<script>x](/inner) y</script> z](/outer) '.repeat(n),
    (n) => '[a<style>p{--x:`;}</style>`keep` z](/x) w1x\n\n'.repeat(n),
    (n) => `${'[<script>](u) w1x `</script>` '.repeat(n)}</script> w2x`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    // Linear is 4x; quadratic would be 16x. Each size's fastest of 7 runs, by this thread's CPU.
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('a backtick in a raw text, paired past its close or not, scales with the source length (census v2 F)', () => {
  const shapes = [
    (n) => 'w0x <style>/**`</style>w1x` w2x\n\n'.repeat(n),
    (n) => 'w0x <style>/**`</style>w1x` w2x '.repeat(n),
    (n) => 'a <style>`x</style> b '.repeat(n),
    (n) => 'a <style>`</style> b` c </style> d `e` '.repeat(n),
    (n) => 'w0x<style>~~```</style>w1x~~</style>\n\n'.repeat(n),
    (n) => '| a | b |\n| --- | --- |\n' + '| w0x <style>`</style> w1x` | w2x |\n'.repeat(n),
    (n) => `w0x <style>\`x${'</style> w1x '.repeat(n)}\` </style> w2x`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    // Linear is 4x; quadratic would be 16x. Each size's fastest of 7 runs, by this thread's CPU.
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('text a browser shows after a raw tag stays shown (#3109)', () => {
  const cases = [
    // A <textarea> or <title> holds the rest as text: shown, and a <style> in it opens nothing.
    'w0x <textarea>\n\nw1x\n\nw2x',
    'w0x <title>\n\nw1x <style>\n\nw2x',
    // A closed raw text, or one in code or an image's alt, hides nothing after it.
    'w0x <style>a</style>\n\nw1x',
    'w0x `<style>`\n\nw1x',
    'w0x ![<style>](i)\n\nw1x',
    'w0x\n\n```\n<style>\n```\n\nw1x',
    // In <svg> a <style> is no raw text.
    'w0x <svg><style>\n\nw1x',
  ];
  for (const source of cases) {
    const shown = visibleWords(source);
    assert.ok(shown.length >= 2, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
});

test('the stream reads raw text, comments, tags and alts as parse5 does (#3109)', () => {
  const pieces = ['W', ' ', '<', '>', '/', '"', "'", '=', '-', '!', '?', '<style>', '</style>', '<script>', '</script>', '<!--', '-->', '--!>',
    '<textarea>', '</textarea>', '<title>', '</title>', '<xmp>', '</xmp>', '<img alt="W">', "<img alt='W' alt=x>", '<img alt=W>', '<b title="',
    '<i ', '</style ', '<!-->', '<!--->', '<?x', '<!x', '</ x>', '<p>', '</p>', '<script><!--<script>', '<plaintext>', '&amp;', '&lt;W',
    '<noscript>', '</noscript>', '<image alt=W>', '<style/>', '</STYLE>', '<STYLE>', '\n'];
  const decode = (text) => text.replace(/&(amp|lt|gt|quot);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[name]);
  const next = seeded(3109);
  for (let n = 0; n < 4000; n++) {
    let source = '';
    for (let k = 1 + next(12); k > 0; k--) source += pieces[next(pieces.length)];
    source = numbered(source);
    const stream = browserStream();
    const shown = [];
    stream.feed(source, shown);
    const text = shown.map((run) => (run.decode ? decode(run.text) : run.text)).join('');
    assert.deepEqual(words(text), words(browserText(parseFragment(source))), source);
  }
});

// Multi-block: a raw text or comment opened in one block, then blank lines, quotes,
// list items, headings, fences, tables and HTML blocks, some with a close in them.
function generateBlocks(next) {
  const pick = (choices) => choices[next(choices.length)];
  const opens = ['<style>', '<STYLE>', '<style type=x>', '<style/>', '<script>', '<SCRIPT>', '<script>/*', '<script><!--', '<script><!--<script>',
    '<textarea>', '<title>', '<xmp>', '<b title="<style>">', '<script>`', '<style>*', '<style>[', '<script>/*`', '<noscript>'];
  const closes = ['</style>', '</style >', '</STYLE>', '</style\u00a0>', '</script>', '</script >', '</SCRIPT>', '</script\t>', '</textarea>', '</title>',
    '-->', '--!>', '<b title="</style>">', '<i title=\'</script>\'>', '<!-- </script> -->', '<!-- </style> -->', '</xmp>', '</noscript>', '</style/>'];
  const piece = () => pick(['W', ' W ', 'W W', pick(opens), pick(closes), pick(closes), '*W*', '**W**', '_W_', '[W](u)', '![W](/i.png)', '`W`', '<!-- W -->',
    '<b>W</b>', '<i title="W">', '*', '[', '](u)', '`', '<span>', '[W][r]', '<!--', '<https://e.x/W>', '&amp;W', '\\<style>']);
  const inline = (n = 1 + next(4)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += piece();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(14)) {
      case 0: return `> ${inline()}`;
      case 1: return `>\n> ${inline()}`;
      case 2: return `- ${inline()}\n- ${inline()}`;
      case 3: return `1. ${inline()}`;
      case 4: return `${pick(['#', '##', '######'])} ${inline()}`;
      case 5: return pick(['```', '~~~']) + `\nW ${pick(['', pick(closes), pick(opens)])}\n` + pick(['```', '~~~', '']);
      case 6: return `    W ${pick(closes)} W`;
      case 7: return pick(['<div>', '<div title="W">', '<pre>', '<p>']) + `\nW ${pick(['', pick(closes), pick(opens)])} W\n` + pick(['</div>', '']);
      case 8: return pick(['<style>', '<script>', '<!--', '<textarea>', '<?x']) + `\nW ${pick(['', pick(closes)])} W`;
      case 9: return `| W | W |\n| --- | --- |\n| ${inline(2)} | W |`;
      case 10: return `${inline()}\n${pick(['---', '==='])}`;
      case 11: return pick(['***', '---', '[r]: /r']);
      case 12: return `> - ${inline()}`;
      default: return inline();
    }
  };
  let source = `W ${inline(1 + next(2))}${pick(opens)}${pick(['', 'W', ' W ', ' x'])}`;
  for (let n = 1 + next(5); n > 0; n--) source += pick(['\n\n', '\n\n', '\n', '\n\n\n']) + block();
  return numbered(`${source}${pick(['', '\n\nW', ` ${pick(closes)} W`])}`);
}

// The losses are text a <textarea>, <title>, <xmp> or <noscript> shows as written,
// markup and all, which main loses too. A fix updates them.
const blockLosses = new Map([
  ['w0x _w1x_[w2x][r]<noscript> x\n# **w3x**<span><xmp><xmp>\n\n\n> \\<style>w4x<!-- w5x -->\n\n\n######  w6x \n\n> <script>/*`<i title="w7x">](u)', ['w5x', 'w7x']],
  ['w0x <https://e.x/w1x><noscript> w2x \n\n- **w3x**\n- ![w4x](/i.png)*](u)\n\n1. <b>w5x</b><b>w6x</b>`w7x`\n> - <i title="w8x">*w9x*w10x w11x![w12x](/i.png)\n\n```\nw13x \n```\n##  w14x </script\t>\n\nw15x', ['w8x']],
  ['w0x **w1x**<noscript>w2x\n\n>\n> w3x w4x<i title="w5x">`w6x`*\n\nw7x', ['w5x']],
  ['w0x `&amp;w1x<xmp> x\n\n<!--\nw2x  w3x\n\n_w4x_</style\u00a0>\n=== --> w5x', ['w2x', 'w3x', 'w4x']],
  ['w0x </style ><script>`\n\n\n<p>\nw1x <i title=\'</script>\'> w2x\n</div>\n\n>\n> <title><https://e.x/w3x>\n\n\n<p>\nw4x  w5x\n</div>\n\n    w6x <!-- </script> --> w7x\n\n\n<p>\nw8x <style> w9x\n</div>', ['w3x', 'w9x']],
  ['w0x &amp;w1x<noscript>w2x\n~~~\nw3x <b title="</style>">\n```\n<div>\nw4x <script><!--<script> w5x\n</div>\n\n\n```\nw6x </style>\n~~~\nw7x\n\n>\n> [w8x](u)&amp;w9x<!-- w10x --><b>w11x</b>\n\nw12x', ['w10x']],
  ['w0x <!--<noscript> x\n\n\n> - ![w1x](/i.png)[w2x](u)w3x\n\n<div>\nw4x <style>[ w5x\n\n<span>\n\n~~~\nw6x </noscript>\n```\n\nw7x', ['w5x']],
  ['w0x ![w1x](/i.png)](u)<xmp> w2x \n\n> <https://e.x/w3x><span>`[\n\n\n- [w4x][r]\n- `w5x`&amp;w6x<!-- w7x -->\n\n<span>*<https://e.x/w8x>[w9x](u)\n===\n\nw10x', ['w7x']],
  ['w0x <i title="w1x"><noscript> w2x \n<i title="w3x">\n\n| w4x | w5x |\n| --- | --- |\n| <style type=x>* | w6x |\n\n>\n> ![w7x](/i.png)*\n\n## <style/>[w8x](u)<!--<https://e.x/w9x>\n\nw10x', ['w3x', 'w8x', 'w9x']],
  ['w0x  w1x `w2x`<xmp>w3x\n\n>\n> *w4x*](u)![w5x](/i.png)<!-- w6x -->\n\n***\n\n1. <span><!--<style>*\n\n>\n> <span>` </style> w7x', ['w6x']],
  ['w0x _w1x_<xmp>\n\n- [[w2x][r]w3x w4x*w5x*\n- w6x w7x<!-- w8x --><https://e.x/w9x>\n\n\n# \\<style> w10x [w11x](u)\n*<script><span>\n---\n\n\n###### ![w12x](/i.png)<span>\n<p>\nw13x <xmp> w14x\n</div> </style\u00a0> w15x', ['w8x']],
  ['w0x [_w1x_<title> w2x \n[<STYLE>\n\n>\n> <!-- w3x -->\n\n\n```\nw4x </xmp>\n\n\n***', ['w3x']],
  ['w0x ](u)<xmp> x\n\n\n&amp;w1x\n<script>\nw2x <!-- </style> --> w3x <!-- </script> --> w4x', ['w2x', 'w3x']],
  ['w0x <!--<noscript>\n\n\n| w1x | w2x |\n| --- | --- |\n| [w3x][r]` | w4x |\n\n~~~\nw5x <style type=x>\n~~~\n\n<?x\nw6x </script > w7x\n\n\n<style>\nw8x  w9x', ['w6x', 'w8x', 'w9x']],
  ['w0x *w1x*](u)<noscript> w2x \n\n<textarea>\nw3x  w4x\n\n\n<!--\nw5x  w6x\n[r]: /r\n--- </script> w7x', ['w5x', 'w6x', 'w7x']],
  ['w0x *w1x*<title>\n\n\nw2x w3x w4x \n---\n[r]: /r\n> - [<https://e.x/w5x>![w6x](/i.png)<span>\n\n\n1. <i title="w7x">_w8x_[w9x][r][ </style> w10x', ['w7x']],
  ['w0x <i title="w1x"><title>\n\n# `![w2x](/i.png)\n\n<div title="w3x">\nw4x </style/> w5x\n</div>\n\n> - <script>`\\<style>\n\n\n> ](u)\n<i title="w6x"> </title> w7x', ['w3x', 'w6x']],
  ['w0x w1x w2x<textarea> w3x \n\n\n<script>\nw4x </SCRIPT> w5x\n\n\n1. `<https://e.x/w6x>**w7x**\n\n~~~\nw8x \n~~~\n<div title="w9x">\nw10x <style>* w11x\n\n\nw12x', ['w11x', 'w4x', 'w9x']],
  ['w0x <!-- w1x --><title>w2x\n\n| w3x | w4x |\n| --- | --- |\n| <!-- w5x -->**w6x** | w7x |\n\n    w8x </style > w9x\n\n\n| w10x | w11x |\n| --- | --- |\n| *w12x*` | w13x |\n\n\n<?x\nw14x </noscript> w15x\n\n<textarea>\nw16x  w17x', ['w14x', 'w5x']],
  ['w0x *_w1x_<textarea>\n>\n> <span>w2x w3xw4x<!-- w5x -->\n<textarea>\nw6x  w7x\n\n\n***\n\n```\nw8x </style>\n~~~\n\nw9x', ['w5x']],
  ['w0x ](u)<noscript>w1x\n\n> <i title="w2x">[\n\n\n> - *\n[r]: /r\n\n<!--w3x<b title="</style>"><https://e.x/w4x>\n<i title="w5x"><!-- w6x -->', ['w2x', 'w3x', 'w4x', 'w5x', 'w6x']],
  ['w0x <title> w1x <style type=x> w2x \n\n\n    w3x </script > w4x\n\n> </SCRIPT>`w5x`</style>w6x w7x\n**w8x**[w9x][r][w10x](u)\n===\n\n\n> </textarea><!-- </style> -->![w11x](/i.png)<https://e.x/w12x>', ['w2x']],
  ['w0x *w1x*<textarea> w2x \n<?x\nw3x </style/> w4x\n\nw5x w6x\n---\n\n    w7x </xmp> w8x\n\n\n>\n> *w9x*[w10x](u)<!-- w11x --><!-- w12x -->\n\n\n> w13x\n\nw14x', ['w11x', 'w12x', 'w3x']],
  ['w0x <https://e.x/w1x><xmp> x\n[w2x][r]</style\u00a0>`w3x`\n---\n\n](u)<!-- </script> -->\n---\n\n\n## ](u)<i title="w4x"> w5x \n\n<!--\nw6x  w7x', ['w4x', 'w6x', 'w7x']],
  ['w0x [w1x](u)*<noscript> x\n\n<script>\nw2x  w3x\n<pre>\nw4x  w5x\n</div>\n_w6x_<span>\n\n- &amp;w7x</script\t>[<https://e.x/w8x>\n- `w9x`<script>/*[<b title="</style>">\n\n~~~\nw10x <script><!--\n```', ['w2x', 'w3x', 'w4x', 'w5x', 'w6x', 'w7x', 'w8x']],
  ['w0x [w1x][r]<noscript>\n\n###### &amp;w2x\n*w3x*<script><!--<script><b>w4x</b>w5x w6x\n===\n[r]: /r </SCRIPT> w7x', ['w4x', 'w5x', 'w6x']],
]);

// The <style/> leaks pinned here (#3117) are fixed: a self-closed raw tag opens raw text (self-closed-raw.test.mjs).
const blockLeaks = new Map();


test('raw text across blocks matches its fixed-seed baselines (#3109)', () => {
  const losses = new Map();
  const leaks = new Map();
  for (const seed of [3109, 9101, 4242, 1234]) {
    const next = seeded(seed);
    for (let n = 0; n < 32; n++) {
      const source = generateBlocks(next);
      const visible = visibleWords(source);
      const visibleSet = new Set(visible);
      const imported = new Set(importedWords(source));
      const missing = [...new Set(visible)].filter((word) => !imported.has(word)).sort();
      const extra = [...imported].filter((word) => !visibleSet.has(word)).sort();
      if (missing.length) losses.set(source, missing);
      if (extra.length) leaks.set(source, extra);
    }
  }
  assert.deepEqual(leaks, blockLeaks);
  assert.deepEqual(losses, blockLosses);
});

// Multi-block: a block that ends inside a tag, an attribute or a bogus comment (an
// unclosed quoted or unquoted attribute, a start tag in a quote or a list item, <!x
// and <?x, the end tag of a hidden raw text), then blocks with raw tags, comments,
// quotes and '>' in them.
function generateTagAcross(next) {
  const pick = (choices) => choices[next(choices.length)];
  const left = () => pick(['<div title="', "<div title='", '<div title=x', '<div title=', '<div title', '<div ', '<div', '<pre title="W',
    "<p title='W", '<script', '<style', '<script type="', '<style a=', '<!x', '<!X', '<?x', '<?x W', '<![CDATA[', '<!-', '</ x']);
  const rawEnd = () => pick(['</style a=', "</style a='", '</script a="', '</style', '</style a', '</script ', '</style/']);
  const where = () => pick(['', '', '> ', '- ', '1. ', '> - ', '>\n> ']);
  const piece = () => pick(['W', ' W ', 'W W', '<style>', '<script>', '<!--', '-->', '</style>', '</script>', '"', "'", '>', '"> W', "'> W",
    '<b title="x"> W', '<i title=\'W\'>', '<!-- W -->', '*W*', '[W](u)', '![W](/i.png)', '`W`', '<b>W</b>', '<textarea>', '&amp;W']);
  const inline = () => {
    let s = '';
    for (let k = 1 + next(4); k > 0; k--) s += piece();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(9)) {
      case 0: return `> ${inline()}`;
      case 1: return `- ${inline()}\n- ${inline()}`;
      case 2: return `# ${inline()}`;
      case 3: return pick(['```', '~~~']) + `\nW ${pick(['', '"', "'", '>', '<style>'])}\n` + pick(['```', '~~~']);
      case 4: return `<div>\nW ${pick(['', '"', "'", '>', '<style>', '<!--', '-->'])} W\n</div>`;
      case 5: return `| W | W |\n| --- | --- |\n| ${inline()} | W |`;
      case 6: return `${where()}${left()}`;
      default: return inline();
    }
  };
  const first = () => {
    switch (next(4)) {
      case 0: return `W ${pick(['<style>', '<script>', '<!--'])}\n\n${where()}<div>\n${rawEnd()}`;
      case 1: return `W ${pick(['<style>', '<script>'])}\n\n${inline()}<b title="${rawEnd()}>">${pick(['', ' W'])}`;
      default: return `${pick(['', 'W\n\n'])}${where()}${left()}${pick(['', ' W', '\nW', '\nW "'])}`;
    }
  };
  let source = first();
  for (let n = 1 + next(5); n > 0; n--) source += pick(['\n\n', '\n\n', '\n']) + block();
  return numbered(source);
}

// Words main loses or leaks in this shape too; the pass adds none. A fix updates them.
const tagAcrossLosses = new Map([
  ["1. <?x w0x w1x\n\n# <textarea>-->![w2x](/i.png)<style>\n\n# </style>![w3x](/i.png)\n\n<div>\nw4x ' w5x\n</div>\n\n> </script><i title='w6x'>", ["w6x"]],
  ["<?x\n<div>\nw0x --> w1x\n</div>\n- w2x w3x[w4x](u)\"<textarea>\n- '> w5x\n<style\n\n- [w6x](u)w7x w8x'> w9x\n- &amp;w10x![w11x](/i.png)<style>", ["w10x","w11x","w6x","w7x","w8x","w9x"]],
  ["w0x\n\n- <p title='w1x\n\n<div>\nw2x <!-- w3x\n</div>\n<i title='w4x'>*w5x*\n\n<textarea><b>w6x</b><!--\n| w7x | w8x |\n| --- | --- |\n| <textarea></style>*w9x*<script> | w10x |\n| w11x | w12x |\n| --- | --- |\n| [w13x](u)</style> | w14x |", ["w10x","w7x","w8x","w9x"]],
  ["w0x\n\n>\n> <![CDATA[\n\n# </style><!-- w1x --><textarea><b>w2x</b>\n\n| w3x | w4x |\n| --- | --- |\n| <!--[w5x](u) | w6x |\n\nw7x<textarea>![w8x](/i.png)\"\n<div>\nw9x <!-- w10x\n</div>", ["w10x"]],
]);
// A tag a block leaves open is followed across blocks (census v2, J): none of these leaks is left.
const tagAcrossLeaks = new Map();

test('a block that ends inside a tag matches its fixed-seed baselines (#3109)', () => {
  const losses = new Map();
  const leaks = new Map();
  const next = seeded(3117);
  for (let n = 0; n < 64; n++) {
    const source = generateTagAcross(next);
    const visible = visibleWords(source);
    const visibleSet = new Set(visible);
    const imported = new Set(importedWords(source));
    const missing = [...visibleSet].filter((word) => !imported.has(word)).sort();
    const extra = [...imported].filter((word) => !visibleSet.has(word)).sort();
    if (missing.length) losses.set(source, missing);
    if (extra.length) leaks.set(source, extra);
  }
  assert.deepEqual(leaks, tagAcrossLeaks);
  assert.deepEqual(losses, tagAcrossLosses);
});

// Multi-block: a bogus comment ('<?x', '<!x', '</1') a block leaves open, then
// blocks with raw tags, comments and '>' in them, with or without block tags
// between. The bogus comment's own block has no words: how the import shows an
// HTML block's text is not what this pins.
function generateBogus(next) {
  const pick = (choices) => choices[next(choices.length)];
  const bogus = () => pick(['<?x', '<!x', '<!X', '</1', '</ x', '<!-- --> </1', '<!-- --> <?x', '<!DOCTYPE']);
  const where = () => pick(['', '> ', '- ', '1. ', '> - ', '>\n> ', '- <div>\n  ']);
  const piece = () => pick(['W', ' W ', '<style>', '<script>', '<!--', '-->', '</style>', '</script>', '*W*', '`W`', '[W](u)', '<b>W</b>', '<!-- W -->']);
  const inline = () => {
    let s = '';
    for (let k = 1 + next(3); k > 0; k--) s += piece();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(8)) {
      case 0: return `> ${inline()}`;
      case 1: return `- ${inline()}\n- ${inline()}`;
      case 2: return `  ${inline()}`;
      case 3: return `# ${inline()}`;
      case 4: return `<div>\nW ${pick(['', '>', '<style>', '<!--'])} W\n</div>`;
      case 5: return pick(['```\nW >\n```', '***']);
      default: return inline();
    }
  };
  let source = `${pick(['', 'W\n\n'])}${where()}${bogus()}`;
  for (let n = 1 + next(4); n > 0; n--) source += pick(['\n\n', '\n']) + block();
  return numbered(source);
}

test('a bogus comment across blocks shows what a browser shows, over fixed seeds (#3109)', () => {
  // Main loses words in 2 of these and leaks words in 19.
  for (const seed of [3109, 9101, 4242, 1234]) {
    const next = seeded(seed);
    for (let n = 0; n < 32; n++) {
      const source = generateBogus(next);
      assert.deepEqual([...new Set(importedWords(source))].sort(), [...new Set(visibleWords(source))].sort(), source);
    }
  }
});

test('the census v2 paths (J, H, L) scale with the source length', () => {
  const shapes = [
    (n) => '<div title="a">\nw1x\n</div>\n\n[x](u) *e* <b>y</b>\n\n'.repeat(n),
    (n) => '<svg width="1"><path d="M0"/></svg> w0x\n\n<div>\nw1x <b>x</b>\n</div>\n\n'.repeat(n),
    (n) => '<div>\n<?x w1x\n</div>\n\nw2x\n\n'.repeat(n),
    (n) => 'w0x [<script>](u) w1x\n\n'.repeat(n),
    (n) => `${'w0x [<script>](u) w1x\n\n'.repeat(n)}</script>`,
    (n) => '[<style>](u) w1x '.repeat(n),
    (n) => '[[<style>]] w1x\n\n'.repeat(n),
    (n) => 'w0x <svg><title><style/>w1x</style></title></svg>\n\n'.repeat(n),
    (n) => '<svg><title>x</title><style/>w </style>'.repeat(n),
    // A tag left open, carried across blocks: to the end, closed and opened again per block, an alt.
    (n) => `<div title="w0x\n\n${'w1x *e* `c` "q"\n\n- a\n- b\n\n'.repeat(n)}`,
    (n) => '<div title="a\n\nw1x [x](u) w2x\n\n'.repeat(n),
    (n) => `<div>\n<img alt="w0x\n\n${'w1x *e* <b>y</b>\n\n'.repeat(n)}`,
    (n) => "<div>\n<img src=x alt='w0x\n\nw1x &#39; w2x\n\n---\n\n".repeat(n),
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    // Linear is 4x; quadratic would be 16x. A loaded runner only adds time, so each size's
    // fastest of 7 runs, by this thread's CPU, is the one nearest its own cost.
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 8, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('raw text across blocks scales with the source length (#3109)', () => {
  const shapes = [
    (n) => `w0x <style>\n\n${'w1x <b>x</b> [a](u) *e*\n\n'.repeat(n)}`,
    (n) => `w0x <style>\n\n${'x </style> y [a](u) <style>\n\n'.repeat(n)}`,
    (n) => `w0x <script>\n\n${"x <i title='</script>'> y <script>\n\n".repeat(n)}`,
    (n) => `> <!--\n\n${'<b title="-->"> y\n> <!--\n\n'.repeat(n)}`,
    // A bogus comment ended by the block tags, or carried into the next block.
    (n) => '> <?x\n\nw1x <script> w2x </script>\n\n'.repeat(n),
    (n) => '- <!-- --> </1\n  w1x *w2x* w3x\n'.repeat(n),
    (n) => '<!-- --> <!x\n<div>\nw1x <style> </style>\n\n'.repeat(n),
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(500);
    // Linear is 4x; quadratic would be 16x. A loaded runner only adds time, so each size's
    // fastest of 7 runs, by this thread's CPU, is the one nearest its own cost.
    const ratio = fastestRatio(measure, 1000, 4000);
    assert.ok(ratio < 8, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});

test('one HTML block of many block tags scales with its length (visibleText, week 51)', () => {
  // visibleText read the last char of its growing output on each block tag, which flattened the string
  // every time: about 8x the CPU for 4x the block at these sizes. It keeps the last char now.
  const shapes = [
    (n) => `<div><select>${'<option>a</option>w1x '.repeat(n)}`,
    (n) => `<div>\n${'w1x<br>'.repeat(n)}`,
    (n) => `<div>\n${'<li>w1x</li>'.repeat(n)}\n</div>`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      return threadMicros(() => fromMarkdown(source));
    };
    measure(2000);
    // Linear is 4x. The quadratic only shows past a few thousand tags, so the sizes are 4000 and 16000.
    const ratio = fastestRatio(measure, 4000, 16000);
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});
