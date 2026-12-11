// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';
import { selfClosing } from './raw-html-scanner.js';

// #3109: a browser ignores the slash on a self-closed <style/> or <script/> (HTML spec
// 13.2.6.4.7) and opens raw text, which hides what follows to its close or to the end of the
// page. Main read the tag closed and showed that text. Only in <svg> or <math> does the slash
// close it.

const browserMarkdown = new MarkdownIt({ html: true });
function browserText(node) {
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'script' || node.tagName === 'style') return '';
  if (node.tagName === 'img') return node.attrs.find((attr) => attr.name === 'alt')?.value ?? '';
  return (node.childNodes ?? []).map(browserText).join('');
}
// Every text the import shows, in every block's shape.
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
const words = (text) => text.match(/w[0-9]+x/g) ?? [];
const visibleWords = (source) => words(browserText(parseFragment(browserMarkdown.render(source))));
const importedWords = (source) => words(importedText(fromMarkdown(source)));
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
const t = (value) => ({ type: 'text', value });
const paragraph = (...content) => ({ type: 'paragraph', content });

test('a self-closed <style/> or <script/> hides the text after it, as a browser does (#3109)', () => {
  for (const tag of ['<style/>', '<style />', '<STYLE/>', '<style a="b"/>', '<style a/>', '<script/>', '<SCRIPT />', '<script src=x />']) {
    // Inline, to the end of the paragraph.
    assert.deepEqual(fromMarkdown(`w0x ${tag} w1x`), [paragraph(t('w0x '))], tag);
    // To its close.
    const close = /script/i.test(tag) ? '</script>' : '</style>';
    assert.deepEqual(importedWords(`w0x ${tag} w1x ${close} w2x`), ['w0x', 'w2x'], tag);
    // Across blocks: a blank line, a quote, a list item, a heading, a table.
    for (const rest of ['\n\nw2x', '\n> w2x', '\n- w2x', '\n# w2x', '\n\n| w2x | a |\n| - | - |\n| b | c |']) {
      const source = `w0x ${tag} w1x${rest}`;
      assert.deepEqual(visibleWords(source), ['w0x'], source);
      assert.deepEqual(importedWords(source), ['w0x'], source);
    }
    // In a list item, the items after it.
    assert.deepEqual(fromMarkdown(`- w0x ${tag} w1x\n- w2x`), [{ type: 'list', ordered: false, items: [[t('w0x ')]] }], tag);
  }
  // A close in a later block ends it there.
  assert.deepEqual(importedWords('w0x <style/> w1x\n\nw2x </style> w3x'), ['w0x', 'w3x']);
});

test('a self-closed raw tag in a link label, a mark or before an image hides as its open tag does (#3109)', () => {
  const cases = [
    // In a link's label: its words after the tag, as with <style>. With no close after it, the
    // browser hides the rest of the page too, and so does the import, as for <style> (README).
    ['[w0x <style/> w1x](u)', ['w0x']],
    ['[w0x <script/> w1x](u) w2x', ['w0x']],
    ['*w0x <style/> w1x* w2x', ['w0x']],
    // A close in a later block: the import ends the raw tag with the link it opened in (README).
    ['[w0x <script/> w1x](u) w2x\n\n</script>', ['w0x', 'w2x']],
    ['*w0x <style/> w1x* w2x\n\n</style>', ['w0x', 'w2x']],
    // An image after it: its alt is in the raw text.
    ['w0x <style/> ![w1x](i.png) w2x', ['w0x']],
    ['w0x <script/> [w1x](u) ![w2x](i.png)', ['w0x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(importedWords(source), shown, source);
    // It reads as the same source with the open tag.
    assert.deepEqual(importedWords(source), importedWords(source.replace(/<(style|script)\/>/g, '<$1>')), source);
  }
  // In an alt, the tag is text: a browser shows an alt's HTML as written.
  assert.deepEqual(importedWords('![w0x <style/> w1x](i.png) w2x'), ['w0x', 'w1x', 'w2x']);
  assert.deepEqual(importedWords('![w0x <style/> w1x](i.png) w2x'), visibleWords('![w0x <style/> w1x](i.png) w2x'));
});

test('in <svg> or <math> the slash closes the tag: it hides nothing (#3109)', () => {
  const cases = [
    'w0x <svg><style/> w1x</svg> w2x',
    'w0x <math><script/> w1x</math> w2x',
    'w0x <svg><g><style/> w1x</g></svg> w2x',
    // An HTML block that starts the page, and one after a paragraph.
    '<div>\n<svg><style/> w0x</svg> w1x\n</div>\n\nw2x',
    'w0x\n\n<div>\n<math><script/> w1x</math> w2x\n</div>',
    '<svg>\n<style/>\nw0x </svg> w1x\n\nw2x',
  ];
  for (const source of cases) {
    const shown = visibleWords(source);
    assert.ok(shown.length >= 3, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
  // A tag that breaks out of <svg> to HTML, `code` (<code>), or an end tag of <svg>: the tag opens raw text.
  for (const source of ['w0x <svg><b><style/> w1x', 'w0x <svg>`c`<style/> w1x', 'w0x <svg></svg><style/> w1x', 'w0x <svg/><style/> w1x']) {
    assert.deepEqual(visibleWords(source), ['w0x'], source);
    assert.deepEqual(importedWords(source), ['w0x'], source);
  }
  // In an HTML block, a '/' in an unquoted value sets no flag: <style a=x/> is an open <style>.
  assert.deepEqual(importedWords('<div>\n<svg><g a=x/><style/> w0x</svg> w1x\n</div>'), ['w0x', 'w1x']);
});

test('in an element of <svg> or <math> whose content is HTML, or past a </p> or </br>, the slash is ignored and the tag hides (census v2, L)', () => {
  for (const source of [
    'w0x <svg><title><style/>w1x',
    'w0x <svg><desc><script/>w1x',
    'w0x <SVG><foreignObject><style/>w1x',
    'w0x <math><mi><style/>w1x',
    'w0x <math><mtext><script/>w1x',
    'w0x <svg></p><style/>w1x',
    'w0x <math></br><style/>w1x',
  ]) {
    assert.deepEqual(visibleWords(source), ['w0x'], source);
    assert.deepEqual(importedWords(source), ['w0x'], source);
  }
  // Its end tag is back in <svg>, where the slash closes the tag; <title> in <math> is MathML's, and
  // a self-closed <title/> holds nothing.
  // So it is after a <math> opened in one, and past a mark (*w0x*, an <em>, leaves <math>), where the
  // <svg> after it is in no <math>; and a CDATA section in an HTML block's <svg> is text.
  for (const source of [
    'w0x <svg><title>w1x</title><style/>w2x', 'w0x <math><title><style/>w1x', 'w0x <svg><title/><style/>w1x',
    'w0x <math><mn><math><style/> w1x</math>', '<math>*w0x*<svg><ms><style/>w1x', '<div>\n<svg><![CDATA[w0x]]><style/>w1x</svg>\n</div>',
  ]) {
    assert.deepEqual(visibleWords(source), importedWords(source), source);
    assert.ok(visibleWords(source).length >= 2, source);
  }
});

test('where the import cannot tell foreign content from HTML, it reads the tag as main did (#3109)', () => {
  // A <foreignObject> holds HTML: the browser hides w1x, and so does the import. Past a tag in it,
  // the import cannot tell where the browser stands, and reads the tag closed, as on main.
  assert.deepEqual(importedWords('w0x <svg><foreignObject><style/> w1x'), ['w0x']);
  assert.deepEqual(importedWords('w0x <svg><foreignObject><b>w1x</b><style/> w2x'), ['w0x', 'w1x', 'w2x']);
  // In an HTML block, past a tag or quote left open, an element whose text is raw, a comment the
  // browser ends earlier or a bogus comment it ends at another '>', the block reads as on main.
  for (const source of [
    '<div>\n<svg><style/> w0x <b title="w1x\n</div>',
    '<div>\n<svg><style/> w0x <!-- --!> </svg> --> <style/> w1x\n</div>',
    '<div>\n<svg><style/> w0x <?x a="> </svg>"> <style/> w1x\n</div>',
    '<div>\n<svg><style/> w0x <template> w1x\n</div>',
  ]) {
    const imported = new Set(importedWords(source));
    for (const word of imported) assert.ok(visibleWords(source).includes(word), `${source}: ${word}`);
  }
  // A quote after '=' that a browser reads as no value: <g ="> starts a name, and in d=M0=" the
  // quote is part of an unquoted value. Their tag ends at the first '>', and the <span>, <b> or <p>
  // in the quotes leaves <svg>, so the <script/> or <style/> after it hides the rest.
  for (const source of [
    '<div>\n<svg><path d=M0="><span>"><script/>token="w1x"</script>\n</div>',
    '<div>\n<svg><g ="><b>"><style/>.secret{content:"w1x"}</style>\n</div>',
    "<div>\n<svg><g a='x'='><p>'><style/>w1x\n</div>",
  ]) {
    assert.deepEqual(visibleWords(source), [], source);
    assert.deepEqual(importedWords(source), [], source);
  }
  // After an <svg> that stops the pass across blocks, an HTML block reads a <style/> in <svg> as main did.
  const source = 'w0x <svg>w1x\n\n<div>\nw2x <script> w3x\n</div>\n\n<div>\nw4x <svg><style/> w5x\n</div>';
  assert.ok(!importedWords(source).includes('w5x'), source);
});

test('an NBSP in an end tag leaves a self-closed style open, as in a browser', () => {
  const source = 'w0x <STYLE />_][w1x](u)[w2x<script>*</style\u00a0> w3x';
  assert.deepEqual(visibleWords(source), ['w0x']);
  assert.deepEqual(importedWords(source), ['w0x']);
  assert.deepEqual(importedWords('w0x <style/> w1x </style\u00a0> w2x'), ['w0x']);
});

test('void and shown raw elements keep their text, slash or not (#3109)', () => {
  for (const source of ['w0x <br/> w1x', 'w0x <img src=x/> w1x', 'w0x <hr/> w1x', 'w0x <textarea/> w1x', 'w0x <title/> w1x', 'w0x <xmp/> w1x']) {
    assert.deepEqual(visibleWords(source), ['w0x', 'w1x'], source);
    assert.deepEqual(importedWords(source), ['w0x', 'w1x'], source);
  }
});

test('selfClosing reads the flag as a browser tokenizer does', () => {
  const cases = {
    '<style/>': true, '<style />': true, '<style a/>': true, '<style a="b"/>': true, "<style a='b' />": true, '<style a=x />': true,
    '<style a=x b/>': true, '<style a="x=y"/>': true, '<svg/>': true,
    '<style a=x/>': false, '<style a=/>': false, '<style a = />': false, '<style>': false, '<svg a=x/>': false, '</style/>': false,
  };
  for (const [tag, flag] of Object.entries(cases)) assert.equal(selfClosing(tag), flag, tag);
});

// Multi-block: self-closed raw tags inline, in labels, alts and marks, in <svg> and <math>, next
// to RCDATA and raw elements, then blocks with more of them and closes.
function generateSelfClosedBlocks(next) {
  const pick = (choices) => choices[next(choices.length)];
  const opens = ['<style/>', '<STYLE/>', '<style />', '<style type=x/>', '<style a="b"/>', '<style/ >', '<script/>', '<SCRIPT />', '<script src=x />',
    '<script/>/*', '<script/><!--', '<textarea/>', '<title/>', '<xmp/>', '<noscript/>', '<svg><style/>', '<math><script/>', '<svg/><style/>',
    '<svg><style/></svg><style/>', '<br/><style/>', '<img src=x/><style/>', '<style>', '<script>', '<b title="<style/>">', '<!--<style/>-->'];
  const closes = ['</style>', '</STYLE>', '</style >', '</style/>', '</script>', '</SCRIPT >', '</script/>', '</textarea>', '</title>', '</xmp>',
    '</svg>', '</math>', '-->', '<b title="</style>">', '<!-- </script> -->', '</style\u00a0>'];
  const piece = () => pick(['W', ' W ', 'W W', pick(opens), pick(opens), pick(closes), '*W*', '**W**', '_W_', '[W](u)', '![W](/i.png)', '`W`',
    `[W ${pick(opens)} W](u)`, `![W ${pick(opens)} W](/i.png)`, `*W ${pick(opens)} W*`, `\`${pick(opens)}\``, `\\${pick(opens)}`,
    '<b>W</b>', '<svg>', '</svg>', '<math>', '</math>', '*', '[', '](u)', '<!-- W -->', '<https://e.x/W>', '&amp;W']);
  const inline = (n = 1 + next(4)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += piece();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(12)) {
      case 0: return `> ${inline()}`;
      case 1: return `- ${inline()}\n- ${inline()}`;
      case 2: return `${pick(['#', '##'])} ${inline()}`;
      case 3: return pick(['```', '~~~']) + `\nW ${pick(['', pick(closes), pick(opens)])}\n` + pick(['```', '~~~']);
      case 4: return `    W ${pick(closes)} W`;
      case 5: return pick(['<div>', '<p>']) + `\nW ${pick(['', pick(closes), pick(opens)])} W\n` + pick(['</div>', '']);
      case 6: return `${pick(opens)}\nW ${pick(['', pick(closes)])} W`;
      case 7: return `| W | W |\n| --- | --- |\n| ${inline(2)} | W |`;
      case 8: return `${pick(opens)}`;
      default: return inline();
    }
  };
  let source = `W ${inline(1 + next(2))}${pick(['', ' W ', 'W'])}`;
  for (let n = next(5); n > 0; n--) source += pick(['\n\n', '\n\n', '\n', ' ']) + block();
  return numbered(`${source}${pick(['', '\n\nW', ` ${pick(closes)} W`, ' W'])}`);
}

// HTML blocks with <svg> and <math> and self-closed raw tags: tags that break out to HTML,
// integration points, raw and RCDATA elements, escaped scripts, no-break-space closes, quotes and
// comments a browser ends elsewhere, bogus comments, quotes a browser reads as no value, after other blocks.
function generateForeignBlocks(next) {
  const pick = (choices) => choices[next(choices.length)];
  const tag = () => pick(['<svg>', '<math>', '<svg>', '<svg/>', '<svg a=x/>', '</svg>', '</math>', '<g>', '</g>', '<g/>', '<b>', '</b>', '<p>', '</p>',
    '<span>', '<div>', '</div>', '<foreignObject>', '</foreignObject>', '<desc>', '<title>', '</title>', '<mi>', '</mi>', '<mtext>', '<font color=x>',
    '<style/>', '<style />', '<style a=x/>', '<style a="b"/>', '<script/>', '<SCRIPT />', '<style>', '</style>', '<script>', '</script>',
    '<script><!--<script>', '</style\u00a0>', '<textarea>', '</textarea>', '<xmp>', '</xmp>', '<noscript>', '</noscript>', '<select>', '</select>',
    '<template>', '</template>', '<!--', '-->', '<!-- W -->', '<b title="', '"', "'", '<i title=\'', '>', '<br/>', '<img src=x/>', '<table>',
    '<?x', '?>', '<![CDATA[', ']]>', '`', '*', '[W](u)', '--!>', '<!-->', '<!--->', '<?x a=">', '<!x a=">', '</ x a=">', '">', '<iframe>',
    '<plaintext>', '<math><mi>', '<svg><style>', '</svg><style/>', '<annotation-xml>', '<script>/*<!--<script>*/',
    '<g =">', '<g a=b=">', '<path d=M0=">', "<g a='x'='>", '<g title="x>y">']);
  const words = () => {
    let s = '';
    for (let k = 1 + next(6); k > 0; k--) s += pick([tag(), tag(), ' W ', 'W', '\n']);
    return s;
  };
  const block = () => {
    switch (next(7)) {
      case 0: return `<div>\n${words()}\n</div>`;
      case 1: return `${pick(['<svg>', '<math>', '<svg/>', '<div>'])}\n${words()}`;
      case 2: return `<p>${words()}`;
      case 3: return `- ${words()}`;
      case 4: return `> ${words()}`;
      case 5: return `W ${words()}`;
      default: return `<div>\n${words()}`;
    }
  };
  let source = block();
  for (let n = next(4); n > 0; n--) source += pick(['\n\n', '\n', '\n\n\n']) + block();
  return numbered(`W\n\n${source}\n\nW`);
}

// The leaks and losses in these shapes. Every leak is one main has too, and every loss is a word
// the import loses for the same source with <style> or <script> for the self-closed tag (the test
// below checks that), or one main loses too. A fix updates them.
const selfClosedLeaks = new Map([
  ['w0x <!-- w1x -->](u) w2x \n\n\\<script/>[w3x <script/> w4x](u) ~~~\nw5x \n~~~ </script/> w6x', ['w5x']],
  ["w0x\n\n>  w1x \nw2xw3x\n<svg>\n\n w4x </template>\nw5x\n<div>\n<svg a=x/>w6x\n\n<div>\n<i title=' w7x \n</div>\n\nw8x", ['w8x']],
  ['w0x </math> w1x w2x | w3x | w4x |\n| --- | --- |\n| w5x</svg> | w6x |\n- ![w7x <style /> w8x](/i.png)</svg>\n- `<textarea/>`</script/>*w9x <img src=x/><style/> w10x* w11x', ['w11x']],
  ['w0x *w1x <script/>/* w2x*`<xmp/>`w3x ~~~\nw4x <script>\n~~~ ```\nw5x </math>\n~~~\n    w6x <b title="</style>"> w7x <div>\nw8x <b title="<style/>"> w9x\n</div> w10x', ['w2x', 'w3x', 'w4x']],
  ['w0x w1x w2xw3x\n*w4x <style> w5x*w6x w7x\\<svg><style/></svg><style/>[ </script/> w8x', ['w6x', 'w7x']],
  ['w0x [w1x <svg/><style/> w2x](u)_w3x_\n\nw4x', ['w3x']],
  ['w0x  w1x  w2x \n*w3x*\n[w4x](u)[w5x <script/>/* w6x](u) <svg><style/>     w7x </SCRIPT > w8x\n\nw9x', ['w7x']],
  ["w0x\n\n<p> w1x \nw2x\n> <i title='\n\nw3x  w4x  w5x \n\n<div>\nw6xw7x<span>]]>\n</div>\n\nw8x", ['w3x', 'w4x', 'w5x', 'w6x', 'w7x', 'w8x']],
  ['w0x\n\n<math>\n<style/>\n<svg/>\nw1x w2x  w3x \n\n\n<p><?xw4x\n\nw5x', ['w4x']],
  ['w0x\n\n> <g>\n\n<p>`\n\n<div>\n--!><b title="<g/>\n<svg/>\nw1xw2x\n\nw3x', ['w3x']],
  ["w0x\n\nw1x  w2x \n\n<b title=\"\n\n\n<svg/>\n</mi><i title=' w3x \n\n\n\n<svg/>\n\n w4x \n\nw5x", ['w4x', 'w5x']],
  ['w0x _w1x_ w2x \n\n| w3x | w4x |\n| --- | --- |\n| [w5x <svg><style/></svg><style/> w6x](u)w7x | w8x |\n| w9x | w10x |\n| --- | --- |\n| *w11x <textarea/> w12x*w13x w14x | w15x |\n\n<div>\nw16x </title> w17x\n</div>', ['w7x']],
  ['w0x *w1x <svg/><style/> w2x*![w3x <textarea/> w4x](/i.png)w5x w6x', ['w3x', 'w4x', 'w5x', 'w6x']],
]);
const selfClosedLosses = new Map([
  ['w0x `w1x`&amp;w2x w3x \n\n<svg>_w4x_[w5x <xmp/> w6x](u)*w7x <style> w8x*\n\n    w9x </script/> w10x', ['w8x']],
  ['w0x &amp;w1x![w2x](/i.png)w3x\n<svg>![w4x <style /> w5x](/i.png)<https://e.x/w6x>\n<br/><style/>\nw7x </script> w8x *w9x w10x<svg><script/><!--', ['w5x']],
  ['w0x ![w1x <textarea/> w2x](/i.png)</math> w3x \n<textarea/>**w4x**<style type=x/>w5x w6x\n\n| w7x | w8x |\n| --- | --- |\n| <svg><style/>![w9x <style type=x/> w10x](/i.png) | w11x |\n\n[<b>w12x</b>\\<script>\n\nw13x', ['w10x', 'w5x', 'w6x']],
  ['w0x *w1x <xmp/> w2x*\\<noscript/> w3x \n\n| w4x | w5x |\n| --- | --- |\n| ](u)[w6x <script/><!-- w7x](u) | w8x | `w9x`\n\n[\n<math><script/>\nw10x </textarea> w11x </style> w12x', ['w7x']],
  ['w0x\n\n<div>\n w1x <plaintext>\n\n\n\n</div>\n\n\n<div>\n<!-- w2x --> w3x \n</div>\n\n\n> w4x w5x  w6x w7x"</svg>\n\n- <textarea></title></title>\n\nw8x', ['w2x']],
  ['w0x <!-- w1x --></title> - `<STYLE/>`\n- ![w2x](/i.png)<title/>[w3x <title/> w4x](u)\n\n    w5x </svg> w6x\n\n- ![w7x <title/> w8x](/i.png)**w9x**\n- &amp;w10x<https://e.x/w11x><https://e.x/w12x></math>\n\n- &amp;w13x[w14x <script/><!-- w15x](u)</math>![w16x <svg/><style/> w17x](/i.png)\n- `<svg><style/>`<https://e.x/w18x> </xmp> w19x', ['w15x', 'w17x']],
  ['w0x  w1x  w2x  # [w3x <xmp/> w4x](u)<b>w5x</b><script src=x />w6x w7x\n\n> &amp;w8x**w9x* w10x \n## * w11x \n\nw12x', ['w6x', 'w7x']],
  ['w0x ](u)[w1x <xmp/> w2x](u) *w3x <svg><style/></svg><style/> w4x*_w5x_[\n\n</svg>`<svg><style/>`[\nw6x w7x w8x', ['w4x']],
  ['w0x\n\n> <!x a=">w1x w2x \nw3x <svg><style><font color=x><br/>\nw4x\n\n> <br/>w5x<div>\n\nw6x', ['w4x']],
]);

test('self-closed raw tags across blocks match their fixed-seed baselines (#3109)', () => {
  const leaks = new Map();
  const losses = new Map();
  for (const seed of [3109, 9101, 4242, 1234]) {
    const next = seeded(seed);
    for (const generate of [generateSelfClosedBlocks, generateForeignBlocks]) {
      for (let n = 0; n < 24; n++) {
        const source = generate(next);
        const visible = new Set(visibleWords(source));
        const imported = new Set(importedWords(source));
        const missing = [...visible].filter((word) => !imported.has(word)).sort();
        const extra = [...imported].filter((word) => !visible.has(word)).sort();
        if (missing.length) losses.set(source, missing);
        if (extra.length) leaks.set(source, extra);
      }
    }
  }
  assert.deepEqual(leaks, selfClosedLeaks);
  assert.deepEqual(losses, selfClosedLosses);
});

test('a self-closed raw tag loses only words its open tag loses (#3109)', () => {
  // The import reads <style/> as <style>; where the browser does too, a word lost with the
  // self-closed tag is lost with the open one.
  const open = (source) => source.replace(/<(style|script)((?:[\t\n\f\r ][^<>]*?)?)[\t\n\f\r ]*\/>/gi, (all, name, attrs) =>
    (selfClosing(all) ? `<${name}${attrs}>` : all));
  for (const seed of [3109, 9101, 4242, 1234]) {
    const next = seeded(seed);
    for (let n = 0; n < 48; n++) {
      // Inline only: at a line's start <style> opens another kind of HTML block than <style/>.
      const source = generateSelfClosedBlocks(next).replace(/\n+/g, ' ');
      const plain = open(source);
      if (/<svg|<math|<textarea|<title|<xmp|<noscript/i.test(source)) continue;
      const visible = visibleWords(source);
      assert.deepEqual(visibleWords(plain), visible, source);
      const plainShown = new Set(importedWords(plain));
      const shown = new Set(importedWords(source));
      for (const word of visible) if (plainShown.has(word)) assert.ok(shown.has(word), `${source}: ${word}`);
    }
  }
});

// Checked by hand against the HTML tokenizer: a <style/> or <script/> opens raw text, which ends
// at a close in a tag's attribute or a comment; the rest of that tag shows. A census found the
// import read these closed, as main did, and showed the raw body (w0x). [source, browser, import]
test('a self-closed raw tag whose raw text ends in a tag or comment hides its body (#3109)', () => {
  for (const [source, shown, imported] of [
    ['<style/>w0x<b title="</style>"> w1x', ['w1x'], ['w1x']],
    ['a <style/>w0x<b title="</style> w2x"> w1x', ['w2x', 'w1x'], ['w2x', 'w1x']],
    ['w0x <script/>w1x <!-- </script> --> w2x', ['w0x', 'w2x'], ['w0x', 'w2x']],
    ['w0x\n\n<img src=x/><style/>\nw1x <b title="</style>"> w2x', ['w0x', 'w2x'], ['w0x', 'w2x']],
    // The split shows w2x, which the closed reading hides: the tag reads open with the raw text
    // whole, as before the split. It loses w2x, as main does, and shows no w1x.
    ['w0x <script/>w1x <textarea/> <script> <!-- </script> --> w2x', ['w0x', 'w2x'], ['w0x']],
  ]) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), imported, source);
  }
});

test('self-closed raw tags scale with the source length (#3109)', () => {
  // [shape, its smaller size]. One long paragraph costs about 1.5x more per
  // repetition past some 1500 repetitions, on main too, as its tokens outgrow
  // the young heap: 500 to 2000 straddles that step and read near 6x on a
  // loaded runner. It is measured past the step; quadratic is still 16x.
  const shapes = [
    [(n) => `w0x ${'<style/> x </style> y [a](u) *e* '.repeat(n)}`, 2000],
    [(n) => `w0x <style/>\n\n${'w1x <b>x</b> [a](u) *e*\n\n'.repeat(n)}`, 500],
    [(n) => `${'x <style/> </style\u00a0> y <script> '.repeat(n)}`, 500],
    [(n) => `<div>\n${'<svg><style/> x </svg> <b>y</b> '.repeat(n)}\n</div>`, 500],
    [(n) => `${'- <svg><style/> x </svg> <style/> y </style>\n'.repeat(n)}`, 500],
  ];
  for (const [shape, size] of shapes) {
    const measure = (n) => {
      const source = shape(n);
      const start = process.cpuUsage();
      fromMarkdown(source);
      const { user, system } = process.cpuUsage(start);
      return user + system;
    };
    measure(size / 2);
    const small = [];
    const large = [];
    for (let run = 0; run < 5; run++) {
      small.push(measure(size));
      large.push(measure(4 * size));
    }
    // Linear is 4x; quadratic would be 16x. The medians leave room for a loaded runner.
    const ratio = large.sort((a, b) => a - b)[2] / small.sort((a, b) => a - b)[2];
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});
