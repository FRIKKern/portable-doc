// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';
import { browserStream } from './raw-text-blocks.js';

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
// markup and all, which main loses too. The leaks are a <style/> in one block, which
// main shows too (from-markdown.test.mjs pins 'a <script/> b'). A fix updates them.
const blockLosses = new Map([
  ['w0x _w1x_[w2x][r]<noscript> x\n# **w3x**<span><xmp><xmp>\n\n\n> \\<style>w4x<!-- w5x -->\n\n\n######  w6x \n\n> <script>/*`<i title="w7x">](u)', ['w5x', 'w7x']],
  ['w0x <https://e.x/w1x><noscript> w2x \n\n- **w3x**\n- ![w4x](/i.png)*](u)\n\n1. <b>w5x</b><b>w6x</b>`w7x`\n> - <i title="w8x">*w9x*w10x w11x![w12x](/i.png)\n\n```\nw13x \n```\n##  w14x </script\t>\n\nw15x', ['w8x']],
  ['w0x **w1x**<noscript>w2x\n\n>\n> w3x w4x<i title="w5x">`w6x`*\n\nw7x', ['w5x']],
  ['w0x `&amp;w1x<xmp> x\n\n<!--\nw2x  w3x\n\n_w4x_</style\u00a0>\n=== --> w5x', ['w2x', 'w3x', 'w4x']],
  ['w0x </style ><script>`\n\n\n<p>\nw1x <i title=\'</script>\'> w2x\n</div>\n\n>\n> <title><https://e.x/w3x>\n\n\n<p>\nw4x  w5x\n</div>\n\n    w6x <!-- </script> --> w7x\n\n\n<p>\nw8x <style> w9x\n</div>', ['w3x', 'w9x']],
  ['w0x &amp;w1x<noscript>w2x\n~~~\nw3x <b title="</style>">\n```\n<div>\nw4x <script><!--<script> w5x\n</div>\n\n\n```\nw6x </style>\n~~~\nw7x\n\n>\n> [w8x](u)&amp;w9x<!-- w10x --><b>w11x</b>\n\nw12x', ['w10x']],
  ['w0x <!--<noscript> x\n\n\n> - ![w1x](/i.png)[w2x](u)w3x\n\n<div>\nw4x <style>[ w5x\n\n<span>\n\n~~~\nw6x </noscript>\n```\n\nw7x', ['w5x']],
  ['w0x ![w1x](/i.png)](u)<xmp> w2x \n\n> <https://e.x/w3x><span>`[\n\n\n- [w4x][r]\n- `w5x`&amp;w6x<!-- w7x -->\n\n<span>*<https://e.x/w8x>[w9x](u)\n===\n\nw10x', ['w7x']],
  ['w0x <i title="w1x"><noscript> w2x \n<i title="w3x">\n\n| w4x | w5x |\n| --- | --- |\n| <style type=x>* | w6x |\n\n>\n> ![w7x](/i.png)*\n\n## <style/>[w8x](u)<!--<https://e.x/w9x>\n\nw10x', ['w3x']],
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

const blockLeaks = new Map([
  ['w0x </style>w1x w2x<style/>w3x\n\n---\n\n</style > w4x ![w5x](/i.png)\n\nw6x', ['w3x']],
  ['w0x [<style/> w1x \n\n\n>\n> <https://e.x/w2x><!--&amp;w3x*w4x*\n<!-- w5x --><i title="w6x">_w7x_<!-- </STYLE> w8x', ['w1x']],
  ['w0x *</script\t><style/> w1x \n<?x\nw2x <b title="</style>"> w3x\n\n\n> [<b>w4x</b><textarea>', ['w1x']],
]);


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

test('raw text across blocks scales with the source length (#3109)', () => {
  const shapes = [
    (n) => `w0x <style>\n\n${'w1x <b>x</b> [a](u) *e*\n\n'.repeat(n)}`,
    (n) => `w0x <style>\n\n${'x </style> y [a](u) <style>\n\n'.repeat(n)}`,
    (n) => `w0x <script>\n\n${"x <i title='</script>'> y <script>\n\n".repeat(n)}`,
    (n) => `> <!--\n\n${'<b title="-->"> y\n> <!--\n\n'.repeat(n)}`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      const start = process.cpuUsage();
      fromMarkdown(source);
      const { user, system } = process.cpuUsage(start);
      return user + system;
    };
    measure(500);
    const small = [];
    const large = [];
    for (let run = 0; run < 5; run++) {
      small.push(measure(1000));
      large.push(measure(4000));
    }
    // Linear is 4x; quadratic would be 16x. The medians leave room for a loaded runner.
    const ratio = large.sort((a, b) => a - b)[2] / small.sort((a, b) => a - b)[2];
    assert.ok(ratio < 8, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});
