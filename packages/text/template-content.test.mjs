// SPDX-License-Identifier: Apache-2.0
// A <template>'s content is inert and never shown; a comment or bogus comment ends where a browser
// ends it; a tag ends at the '>' a browser's tokenizer finds. Each shape is checked against what a
// browser shows: markdown-it's HTML, read by parse5 (template content is a fragment of its own).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';
import { templateStream } from './template-content.js';

const browserMarkdown = new MarkdownIt({ html: true });
function browserText(node) {
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'script' || node.tagName === 'style') return '';
  if (node.tagName === 'img') return node.attrs.find((attr) => attr.name === 'alt')?.value ?? '';
  return (node.childNodes ?? []).map(browserText).join(' ');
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
const words = (text) => [...new Set(text.match(/w[0-9]+x/g) ?? [])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const visibleWords = (source) => words(browserText(parseFragment(browserMarkdown.render(source))));
const importedWords = (source) => words(importedText(fromMarkdown(source)));
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};

// Each source, and the words a browser shows (the import shows the same).
const asBrowser = (cases) => {
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, `browser: ${JSON.stringify(source)}`);
    assert.deepEqual(importedWords(source), shown, `import: ${JSON.stringify(source)}`);
  }
};

test('a <template> keeps its content out of the page, inline and in an HTML block (L2)', () => {
  asBrowser([
    ['w0x <template>w1x</template> w2x', ['w0x', 'w2x']],
    ['w0x <TEMPLATE id=x>w1x</TEMPLATE > w2x', ['w0x', 'w2x']],
    ['w0x <template title="a>b">w1x</template> w2x', ['w0x', 'w2x']],
    // A slash on an HTML <template/> is dropped: it opens one.
    ['w0x <template/>w1x</template> w2x', ['w0x', 'w2x']],
    ['w0x <template><template>w1x</template>w2x</template> w3x', ['w0x', 'w3x']],
    ['<div>w0x <template>w1x <b>w2x</b></template> w3x</div>', ['w0x', 'w3x']],
    ['<template>\nw1x\n</template>\n\nw2x', ['w2x']],
    ['w0x *w1x <template> w2x* w3x', ['w0x', 'w1x']],
    // Never closed: the rest of the page is its content.
    ['w0x <template> w1x\n\nw2x\n\n- w3x', ['w0x']],
    // A </template> with none open is dropped.
    ['w0x </template> w1x', ['w0x', 'w1x']],
  ]);
});

test('a <template> runs on across blocks to its </template>, as a browser reads the page (L2)', () => {
  asBrowser([
    ['w0x <template>\n\n```\nw1x\n```\n\n</template> w2x\n\nw3x', ['w0x', 'w2x', 'w3x']],
    ['<template>\n\n- w1x\n\n> w2x\n\n# w3x\n\n</template>\n\nw4x', ['w4x']],
    ['w0x\n\n<template>\n\n| w1x | w2x |\n| --- | --- |\n| w3x | w4x |\n\n</template>\n\nw5x', ['w0x', 'w5x']],
    ['<div>\n<template>\n</div>\n\nw1x <!-- w2x --> w3x\n\n<div>\n</template> w4x\n</div>', ['w4x']],
  ]);
});

test('a link a template took all the words of shows nothing, not its address (L2)', () => {
  asBrowser([
    ['[<template>w1x](w2x) w3x', []],
    ['[w0x <template>w1x](u) w2x </template> w3x', ['w0x', 'w3x']],
    ['w0x <template>[a</template>w1x](u) w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <template>![w1x](/i.png)</template> w2x', ['w0x', 'w2x']],
  ]);
});

test('a <template> as written in a comment, attribute, raw text, RCDATA or code is no tag (L2)', () => {
  asBrowser([
    ['w0x <!-- <template> --> w1x', ['w0x', 'w1x']],
    ['w0x <b title="<template>">w1x</b> w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <script><template></script> w1x', ['w0x', 'w1x']],
    ['<textarea><template></textarea>w1x', ['w1x']],
    ['w0x `<template>` w1x', ['w0x', 'w1x']],
    // Its close in raw text or RCDATA closes nothing.
    ['w0x <template><script></template></script>w1x</template> w2x', ['w0x', 'w2x']],
    ['<template><textarea></template></textarea>w1x</template>w2x', ['w2x']],
  ]);
});

test('in <svg> or <math> a <template> is foreign and shows its content; past a breakout tag it hides (L2)', () => {
  asBrowser([
    ['w0x <svg><template>w1x</template></svg> w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <svg><template/>w1x</svg> w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <math><template>w1x</template></math> w2x', ['w0x', 'w1x', 'w2x']],
    // A mark's <em> leaves <svg>: the <template> after it is HTML.
    ['w0x <svg>*w1x <template> w2x* w3x', ['w0x', 'w1x']],
    // A <style> in <svg> is no raw text: a breakout tag in it leaves, and the <template> hides.
    ['<div>\n<svg><style><b><template>w1x</style>w2x\n</div>\n\nw3x', []],
  ]);
});

test('a <select> drops a <title> and a <style>, but reads a <template> (L2)', () => {
  asBrowser([
    ['w0x <select><template>w1x</template></select> w2x', ['w0x', 'w2x']],
    ['<div>\n<select><title><template>w1x</title>w2x</template></select> w3x\n</div>', ['w3x']],
  ]);
});

test('a comment ends at <!-->, <!---> or --!>, as a browser ends it (S2)', () => {
  asBrowser([
    ['<div>w0x <!--> w1x</div>', ['w0x', 'w1x']],
    ['<div>w0x <!---> w1x</div>', ['w0x', 'w1x']],
    ['<div>w0x <!----> w1x</div>', ['w0x', 'w1x']],
    ['<div>\nw0x <!-- a --!> w1x --> w2x\n</div>', ['w0x', 'w1x', 'w2x']],
    ['<div>\nw0x <!-- a --!-- w1x --> w2x\n</div>', ['w0x', 'w2x']],
    ['<!-- a --!> w1x\n\nw2x', ['w1x', 'w2x']],
    ['w0x <!-- a --!> w1x --> w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <!-- a --!> &amp;w1x --> w2x', ['w0x', 'w1x', 'w2x']],
    ['[w0x <!-- a --!> w1x -->](u) w2x', ['w0x', 'w1x', 'w2x']],
  ]);
});

test('a processing instruction or a CDATA section in HTML ends at its first >, as a bogus comment (S2)', () => {
  asBrowser([
    ['w0x <? a > w1x ?> w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <![CDATA[ a > w1x ]]> w2x', ['w0x', 'w1x', 'w2x']],
    ['<div>\nw0x <? a > w1x ?> w2x\n</div>', ['w0x', 'w1x', 'w2x']],
    ['<div>\nw0x <!x a="> w1x"> w2x\n</div>', ['w0x', 'w1x', 'w2x']],
    ['<div>\nw0x </ a="> w1x"> w2x\n</div>', ['w0x', 'w1x', 'w2x']],
  ]);
});

test('an = that starts a name, or sits in an unquoted value, opens no quoted value (S2)', () => {
  asBrowser([
    ['<div =">w0x<b title="x">w1x</b>', ['w0x', 'w1x']],
    ['<div>\n<g a=b=">w0x<b title="x">w1x</b> w2x\n</div>', ['w0x', 'w1x', 'w2x']],
    ['<div>\n<g ="w0x"> w1x <i title="x>y">w2x</i>\n</div>', ['w1x', 'w2x']],
    ['<div>\n<g a = "x>y">w0x <p a=b" c=">w1x"> w2x\n</div>', ['w0x', 'w2x']],
    // A quote left open runs on to the end of the block: its words are the tag's.
    ['<div x="y><!-- w0x --!>[w1x](u)', []],
  ]);
});

test('an <img> in a <template> shows no alt, inline, in an HTML block and across blocks (L2, S1)', () => {
  asBrowser([
    ['w0x <template><img alt="w1x"></template> w2x', ['w0x', 'w2x']],
    ['<div>\nw0x <template><img alt="w1x"></template> w2x\n</div>', ['w0x', 'w2x']],
    ['<template>\n\n<img alt="w1x">\n\n</template>\n\nw2x', ['w2x']],
    ['<div>\n<template>\n<img alt="w1x">\n</div>\n\nw2x <img alt="w3x">', []],
    ['w0x <img alt="w1x"> <template>w2x</template> w3x', ['w0x', 'w1x', 'w3x']],
    // In a comment's tail a browser ends early, too.
    ['w0x <!-- a --!> <template><img alt="w1x"></template> w2x -->', ['w0x', 'w2x']],
  ]);
});

test('an <img> after a comment a browser ends early shows its alt there (S2, S1)', () => {
  asBrowser([
    ['w0x <!--> <img alt="w1x"> w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <!---> <img alt="w1x"> w2x', ['w0x', 'w1x', 'w2x']],
    ['<!--> <img alt="w1x"> w2x', ['w1x', 'w2x']],
    ['<div>\nw0x <!--> <img alt="w1x"> w2x\n</div>', ['w0x', 'w1x', 'w2x']],
    ['<div>w0x <!---> <img alt="w1x"> w2x</div>', ['w0x', 'w1x', 'w2x']],
    ['w0x <!-- a --!> <img alt="w1x"> w2x -->', ['w0x', 'w1x', 'w2x']],
    ['<div>\nw0x <!-- a --!> <img alt="w1x"> w2x -->\n</div>', ['w0x', 'w1x', 'w2x']],
    ['w0x <? a > <img alt="w1x"><img alt="w2x"> ?>', ['w0x', 'w1x', 'w2x']],
    ['[w0x <!-- a --!> <img alt="w1x"> -->](u) w2x', ['w0x', 'w1x', 'w2x']],
    ['w0x <!-- a --!> <img src="javascript:x" alt="&amp;w1x"> w2x -->', ['w0x', 'w1x', 'w2x']],
    // An <img> in the comment, or with no alt, shows nothing; a <select> drops it.
    ['w0x <!-- <img alt="w1x"> --!> <img alt="w2x"> -->', ['w0x', 'w2x']],
    ['w0x <!-- a --!> <img alt=""> w2x -->', ['w0x', 'w2x']],
    ['w0x <!-- a --!> <select><img alt="w1x"> w2x -->', ['w0x', 'w2x']],
  ]);
  // Past a <template>, <select>, <svg> or the like as written, an alt may hide: it shows none, as
  // on main, though here a browser shows it.
  assert.deepEqual(importedWords('w0x <!-- a --!> <svg><img alt="w1x"> w2x -->'), ['w0x', 'w2x']);
  assert.deepEqual(importedWords('<template>x</template> w0x <!-- a --!> <img alt="w1x"> w2x -->'), ['w0x', 'w2x']);
});

test('the stream counts templates as a browser does, and keeps out what it cannot place', () => {
  const read = (pieces) => {
    const stream = templateStream();
    return pieces.map((piece) => {
      const out = { hidden: [], shown: [] };
      stream.feed(piece, out);
      return { hidden: out.hidden, shown: out.shown.map((run) => piece.slice(run.from, run.to)), open: stream.inTemplate() };
    });
  };
  assert.deepEqual(read(['a<template>b</template>c']), [{ hidden: [[1, 23]], shown: ['a', 'c'], open: false }]);
  assert.deepEqual(read(['<template>', 'b', '</template>c']), [
    { hidden: [[0, 10]], shown: [], open: true },
    { hidden: [[0, 1]], shown: [], open: true },
    { hidden: [[0, 11]], shown: ['c'], open: false },
  ]);
  // A comment's early end shows the text after it.
  assert.deepEqual(read(['<!-- a --!> b -->'])[0].shown, [' b -->']);
  // Past an element whose content is HTML in <svg>, a raw text may hold tags: a <template> as
  // written after it keeps everything out.
  const [doubt] = read(['<svg><desc></desc><style>x</style> y <b title="<template>"> z']);
  assert.deepEqual([doubt.hidden, doubt.open], [[[47, 61]], true]);
});

// Aimed at <template>: tags in every inline and block place, nested, closed and not, inside raw
// text, comments, attributes, RCDATA, <svg>, <math> and <select>, across blocks.
function generateTemplate(next) {
  const pick = (c) => c[next(c.length)];
  const open = () => pick(['<template>', '<TEMPLATE>', '<template id=x>', '<template title="a>b">', '<template/>', '<template\n>']);
  const close = () => pick(['</template>', '</TEMPLATE>', '</template >', '</template x>', '</template\n>', '</template/>']);
  const piece = () => pick(['W', ' W ', 'W W', open(), open(), close(), close(), '*W*', '**W**', '[W](u)', '![W](/i.png)', '`W`', '\n', '\n\n',
    `[W ${open()} W](u)`, `[W ${close()} W](u)`, `![W ${open()}](/i.png)`, `*W ${open()} W*`, `\`${open()}\``, `\\${open()}`,
    `<!-- ${open()} -->`, `<!-- ${close()} -->`, `<b title="${open()}">`, `<b title="${close()}">`, `<script>${close()}</script>`, `<style>${open()}</style>`,
    `<textarea>${close()}</textarea>`, `<textarea>${open()}</textarea>`, '<title>W</title>', '<svg>', '</svg>', '<math>', '<select>', '</select>',
    '<script>', '</script>', '<style>', '</style>', '<!--', '-->', '<b>W</b>', '<plaintext>', '<table><tr><td>', '</td></tr></table>', '<div>', '</div>',
    '<br>', '<a href="u">W</a>', '<img alt="W">', '&amp;W', '<?x W ?>', '--!>', '<!-->']);
  const inline = (n = 1 + next(5)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += piece();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(13)) {
      case 0: return `> ${inline()}`;
      case 1: return `- ${inline()}\n- ${inline()}`;
      case 2: return `${pick(['#', '##'])} ${inline()}`;
      case 3: return pick(['```', '~~~']) + `\nW ${pick(['', close(), open()])}\n` + pick(['```', '~~~']);
      case 4: return `    W ${pick([close(), open()])} W`;
      case 5: return pick(['<div>', '<p>', '<section>']) + `\nW ${pick(['', close(), open()])} W\n` + pick(['</div>', '', '</section>']);
      case 6: return `${open()}\nW ${pick(['', close()])} W`;
      case 7: return `| W | W |\n| --- | --- |\n| ${inline(2)} | W |`;
      case 8: return pick([open(), close()]);
      case 9: return `${open()}\n\n${inline()}\n\n${close()}`;
      case 10: return `1. ${inline()}\n   ${inline()}`;
      default: return inline();
    }
  };
  let source = `W ${inline(1 + next(2))}${pick(['', ' W ', 'W'])}`;
  for (let n = next(5); n > 0; n--) source += pick(['\n\n', '\n\n', '\n', ' ']) + block();
  return numbered(`${source}${pick(['', '\n\nW', ` ${close()} W`, ' W', `\n\n${close()}\n\nW`])}`);
}

// Aimed at each S2 shape: comments a browser ends early, bogus comments, an '=' that starts a name
// or sits in an unquoted value; inline, in HTML blocks, before quotes that would skip a '>'.
function generateEarlyEnds(next) {
  const pick = (c) => c[next(c.length)];
  const early = () => pick(['<!-->', '<!--->', '<!---->', '<!-- W --!>', '<!--W--!>', '<!-- W ---!>', '<!-- W --!-->', '<!-- a -- b -->',
    '<?x W > W ?>', '<? W >', '<![CDATA[ W > W ]]>', '<!x W > W >', '</ W > W >', '<div =">', '<g ="W">', '<b =\'>', '<g a=b=">', '<g a=b=\'>',
    '<i a=W=">', '<div a = "x>y">', '<div a=">">', '<span =="">', '<p a=b" c=">']);
  const piece = () => pick(['W', ' W ', early(), early(), '-->', '--!>', '">', '"', "'", '<b title="x">W</b>', '<b title="W">', '*W*', '[W](u)', '`W`',
    '<script>W</script>', '<style>W</style>', '<!-- W -->', '<br>', '\n', '</div>', '<template>', '</template>']);
  const inline = (n = 1 + next(6)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += piece();
    return s;
  };
  const block = () => {
    switch (next(8)) {
      case 0: return `<div>\n${inline()}\n</div>`;
      case 1: return `${early()}\n${inline()}`;
      case 2: return `<div ${pick(['="', "='", 'a=b="', 'x="y', '= "'])}>${inline()}`;
      case 3: return `- ${inline()}`;
      case 4: return `> ${inline()}`;
      case 5: return `<!--${pick([' W --!>', '>', '->', ' W -->'])}${inline()}`;
      default: return `W ${inline()}`;
    }
  };
  let source = `W ${inline()} W`;
  for (let n = next(4); n > 0; n--) source += pick(['\n\n', '\n']) + block();
  return numbered(`${source}${pick(['', '\n\nW', ' W'])}`);
}

// Aimed at where the two meet: an <img> with alt text in and after <template>s, and after comments,
// bogus comments and tags a browser ends early, inline and in HTML blocks.
function generateImgTemplateEarly(next) {
  const pick = (c) => c[next(c.length)];
  const img = () => pick(['<img alt="W">', '<img alt=W>', "<img alt='W W'>", '<img src="/i.png" alt="W">', '<img src="javascript:x" alt="W">',
    '<img alt="">', '<img>', '<img alt="W" alt="W">', '<IMG ALT="W">', '<img alt="&amp;W">', '<img alt="a>W">', '<img/alt="W">', '<img alt="W"/>',
    '<img\nalt="W">', '<img alt=W/>']);
  const open = () => pick(['<template>', '<TEMPLATE id=x>', '<template/>', '<template title="a>b">']);
  const close = () => pick(['</template>', '</TEMPLATE >', '</template/>']);
  const early = () => pick(['<!-->', '<!--->', '<!---->', '<!-- W --!>', '<!-- a --!>', '<?x W >', '<? a >', '<!x a >', '</ a >', '<![CDATA[ a >',
    '<div =">', '<g a=b=">', '<!-- a --!-- W -->']);
  const piece = () => pick(['W', ' W ', img(), img(), early(), early(), open(), close(), `${early()} ${img()}`, `${open()}${img()}${close()}`,
    `${open()}${img()}`, `${early()}${img()} -->`, `[W ${img()}](u)`, `[${early()} ${img()}](u)`, `<!-- ${open()} -->`, `<b title="${open()}">`,
    '*W*', '`W`', '-->', '--!>', '">', '<svg>', '</svg>', '<select>', '<div>', '</div>', '\n']);
  const inline = (n = 1 + next(6)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += piece();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(11)) {
      case 0: return `<div>\n${inline()}\n</div>`;
      case 1: return `${early()}\n${inline()}`;
      case 2: return `${open()}\n${inline()}`;
      case 3: return `${open()}\n\n${inline()}\n\n${close()}`;
      case 4: return `- ${inline()}`;
      case 5: return `> ${inline()}`;
      case 6: return `<!--${pick(['>', '->', ' W --!>', ' W -->'])}${inline()}`;
      case 7: return `<div>${early()} ${img()}\n${inline()}`;
      case 8: return `${img()}\n${inline()}`;
      case 9: return close();
      default: return `W ${inline()}`;
    }
  };
  let source = `W ${inline()} W`;
  for (let n = next(5); n > 0; n--) source += pick(['\n\n', '\n', '\n\n']) + block();
  return numbered(`${source}${pick(['', '\n\nW', ' W', `\n\n${close()}\n\nW ${img()}`])}`);
}

// The words these shapes still leak or lose, pinned: a fix updates them. Each leak here main leaks
// too, word for word or more, and none is a template's content or the text after an early comment
// end: a <select> drops an image's alt, a comment or quote runs on through the blocks after <svg> or
// <math> (where raw-text-blocks.js stops following the browser), or an RCDATA element's text holds
// a mark.
const templateLeaks = new Map([
  ['w0x [w1x](u)\n- <select>\n- ![w2x](/i.png)--!></TEMPLATE></template></div> </template x> w3x', ['w2x']],
  ['w0x <table><tr><td><template id=x>w1x     w2x </template/> w3x\n</template > 1. </script><b>w4x</b></style><select>w5x w6x\n   w7x w8x</style></svg><a href="u">w9x</a>[w10x](u)\n\n- `w11x`<br>![w12x](/i.png)\n- <template\n><textarea></template ></textarea></template > w13x', ['w12x']],
  ['w0x [w1x </template/> w2x](u) w3x  | w4x | w5x |\n| --- | --- |\n| <math>w6x w7x | w8x |\n\n```\nw9x <TEMPLATE>\n```\n\n&amp;w10x\n\n<!-- </template > --></svg><!--\n<a href="u">w11x</a><div>[w12x </template\n> w13x](u)</script> </TEMPLATE> w14x', ['w11x', 'w12x', 'w13x', 'w14x']],
  ['w0x `w1x`-->w2x\n\n1. <select></template >\n\n</style>\n   <b title="<TEMPLATE>">\n<!--<title>w3x</title>\n\n[w4x <TEMPLATE> w5x](u)\n\n</select><b title="<template id=x>"> ## <svg><template id=x> w6x [w7x](u)![w8x](/i.png)', ['w4x', 'w5x', 'w6x', 'w7x', 'w8x']],
  ['w0x <textarea><template title="a>b"></textarea>\n\n> <style><template id=x></style>[w1x <TEMPLATE> w2x](u)<b>w3x</b>\n\n1. [w4x </TEMPLATE> w5x](u)w6x<select>[w7x](u)\n   ![w8x](/i.png)\n\n> </td></tr></table>&amp;w9x`<template/>`\n\n</template>\n\nw10x', ['w8x']],
]);

// Each loss but the last main loses too: text a <plaintext> shows, an alt or comment a <select> or
// <svg> reads unlike the import, a comment's early end in a block the import cannot place. The last is the one place the import
// keeps a template open where parse5 does not: parse5 closes a template at a table's end tags once
// its content reads table rows; the import keeps the rest out rather than show a word a browser
// may hide.
const templateLosses = new Map([
  ['w0x <plaintext><!-- <TEMPLATE> --> w1x \n\n<template\n>\n\n<template title="a>b">\nw2x  w3x\n\n## <?x w4x ?>`<TEMPLATE>`</template x>\n\n<?x w5x ?> w6x', ['w4x', 'w5x']],
  ['w0x <script><select> w1x \n\n1. <b title="<template\n>"></style>[w2x </template> w3x](u)<style><template\n></style>[w4x </TEMPLATE> w5x](u)\n   <template title="a>b"></select></script><select> | w6x | w7x |\n| --- | --- |\n| <svg><!-- <template\n> --> | w8x |\n\n    w9x </template/> w10x </template/> w11x', ['w6x', 'w7x', 'w8x']],
  // An HTML block not known to start in plain HTML reads its comments to their -->, as main does.
  ["w0x <?x w1x > w2x ?><template><b title=\"w3x\"> w4x\n> [w5x](u)[w6x](u)\n\n<!--->'<br></div><!-- a -- b --></template><!--w7x--!> w8x", ['w8x']],
  ['w0x w1x\n\n<template\n>\n\n<!-- </template/> -->[w2x](u)<?x w3x ?>\n\n| w4x | w5x |\n| --- | --- |\n| </select><textarea><template/></textarea> | w6x | <p>\nw7x <template/> w8x\n\n\nw9x', ['w9x']],
]);

// An <img> with its alt among templates and early ends: no leak (main leaks 54 words here). Each
// loss main loses too, word for word or more, but one word, marked below; most are alts past a
// <template>, <select>, <svg> or the like as written (inline-html.js installImgAlt).
const imgTemplateLeaks = new Map();
const imgTemplateLosses = new Map([
  ['w0x <TEMPLATE id=x>w1x</div> w2x\n<!---->\n w3x w4x\n\n</TEMPLATE >\n\nw5x <img src="/i.png" alt="w6x">', ['w6x']],
  ['w0x w1x<img alt=""><template title="a>b"> w2x  w3x *w4x* w5x\n\n</template>\n\n</template/>\n\nw6x <img\nalt="w7x">', ['w7x']],
  ['w0x <TEMPLATE id=x><img src="javascript:x" alt="w1x"></TEMPLATE > w2x\n\n<img src="javascript:x" alt="w3x">\n[w4x <img alt="w5x"/>](u)[w6x <img src="/i.png" alt="w7x">](u) w8x', ['w3x', 'w5x', 'w7x']],
  ['w0x <img alt="&amp;w1x"><b title="<template title="a>b">"><div> w2x\n</template>\n\nw3x *w4x**w5x*<template><img alt=""></TEMPLATE ><?x w6x > <img alt="a>w7x"><svg><?x w8x >\n\n<img>\n<template><img alt="a>w9x"></template> w10x', ['w7x']],
  ['w0x <img alt=""><!-- <template title="a>b"> --> w1x\n<div>\n<!---> <img\nalt="w2x"><!-- <TEMPLATE id=x> -->[w3x <img alt="&amp;w4x">](u)<template>\n</div>\n\n<template/>\n<!-- <template> -->\n<div><!---> <img src="javascript:x" alt="w5x">\n[<? a > <img alt="w6x">](u)</div>">\n</svg><b title="<TEMPLATE id=x>"> w7x', ['w2x', 'w4x']],
  ['w0x </svg>[w1x <img alt=w2x/>](u)<!-- <template/> --> w3x\n- --!>\n\n</TEMPLATE >\n\nw4x <img alt=w5x/>', ['w5x']],
  ['w0x <b title="<TEMPLATE id=x>">*w1x*">--!><?x w2x > w3x\n\n</template/>\n\n</template>\n\n</TEMPLATE >\n\nw4x <img alt="&amp;w5x">', ['w5x']],
  ['w0x </svg>--><!-- <template> --></svg> w1x\n\n<div>\n\n`w2x`\n</div>\n\n> <div><!--><img alt=w3x/> -->\n\n<div><!-- a --!-- w4x --> <img alt="a>w5x">\n<svg><div ="> <img>">', ['w3x', 'w5x']],
  ['w0x <template><IMG ALT="w1x"></TEMPLATE >*w2x*`w3x`[w4x <img alt="&amp;w5x">](u) w6x w7x', ['w5x']],
  // The one word main shows: main cuts <img alt="a>w8x"> at the > in its alt and shows w8x"> as text;
  // a browser reads the tag whole, as this does, but its block is read through raw-text-blocks.js,
  // where an <img> shows no alt. The branch before the merge lost it too.
  ['w0x </div>"><b title="<TEMPLATE id=x>"><!-->[<!-- a --!> <img alt="a>w1x">](u)[<g a=b="> <img alt="w2x"/>](u) w3x\n<!-- a --!>\n<template title="a>b"><img\nalt="w4x">w5x"></template>\n\nw6x "><!x a ><img/alt="w7x"> --><img alt=""><g a=b="> <img alt="a>w8x"></div>\n\n<template/>\n\n*w9x*\n\n</template> w10x', ['w1x', 'w2x', 'w6x', 'w7x', 'w8x']],
  ['w0x <template/><img alt=w1x></TEMPLATE >`w2x`<!--><IMG ALT="w3x"> --><TEMPLATE id=x><img/alt="w4x"></TEMPLATE >*w5x*</template> w6x\n\nw7x', ['w3x']],
  ["w0x  w1x <svg></template><div>--><select> w2x\n<!---><b title=\"<template title=\"a>b\">\">w3x*w4x*<template><img alt='w5x w6x'></TEMPLATE >\n\n</TEMPLATE >\n\nw7x <img/alt=\"w8x\">", ['w3x', 'w4x']],
  ['w0x <?x w1x ><img src="/i.png" alt="w2x"> --><template> w3x\n\n</TEMPLATE >\n\nw4x <IMG ALT="w5x">', ['w5x']],
  ['w0x <svg> w1x\n\n<div><div ="> <img src="javascript:x" alt="w2x">\n<!-- <template title="a>b"> -->\n<div>\n<template>\n</div>\n\n<template/>\n\n<b title="<template title="a>b">"> w3x \n\n</TEMPLATE > w4x', ['w2x']],
  ['w0x <!-- <template/> -->`w1x`<!-- <template> -->--!>[w2x <img alt=w3x>](u)<b title="<template/>"> w4x\n\n<!-- w5x --><!-- <template> --></svg>\n\nw6x', ['w3x']],
  ['w0x <svg><!-- <template/> --> w1x\n\n<template title="a>b">\n\n<img src="javascript:x" alt="w2x"><!---->-->`w3x`--></svg>\n\n</template/>\n\n</TEMPLATE >\n\nw4x <img src="javascript:x" alt="w5x">', ['w5x']],
  ["w0x `w1x`<img alt='w2x w3x'><img alt=\"\"> w4x\n\n<template title=\"a>b\">\n\n<!-- <template> --><img alt=\"a>w5x\">\n\n</TEMPLATE >\n- </div><!-- a --!><div>`w6x` w7x", ['w6x', 'w7x']],
  ['w0x  w1x <svg><? a ><?x w2x ><img alt="w3x"/> --><select><template/><img/alt="w4x"></TEMPLATE > w5x\n> </svg><template><img alt="a>w6x"></template> w7x ">\n\n<img alt="w8x">\n<!-- a --!><img alt=""> -->[<div ="> <img/alt="w9x">](u)">--!>w10x<div>\n\n<!-- w11x --!>\n<img><select> w12x', ['w12x']],
  ['w0x *w1x*<template><img></template/>*w2x* w3x\n\n</TEMPLATE >\n\n</template/>\n\nw4x <img alt="&amp;w5x">', ['w5x']],
  ["w0x </TEMPLATE ><div><img\nalt=\"w1x\"><div> w2x\n\n<img src=\"javascript:x\" alt=\"w3x\">\n<b title=\"<template/>\"><b title=\"<template title=\"a>b\">\">[</ a > <img alt=w4x/>](u)</svg>\n\n<div><!--> <img alt='w5x w6x'>\n<div><img alt=\"w7x\"><!x a ></div>\n\n- w8x\n\n</template/> w9x", ['w5x', 'w6x', 'w7x']],
  ['w0x <svg>--><TEMPLATE id=x><? a > <img><template/><img></template></template/> w1x\n</ a >\n</svg>\n\n</template/>\n\nw2x <img src="javascript:x" alt="w3x">', ['w3x']],
  ['w0x *w1x*<!--></TEMPLATE ></svg>[<!----> <img alt=w2x>](u) w3x\n\nw4x <div><b title="<TEMPLATE id=x>"><!----> <img/alt="w5x"><svg>\n\n</template/>\n\n<!-- w6x -->[w7x <img alt="a>w8x">](u)\n\n</template>\n\nw9x <img alt="w10x"/>', ['w8x', 'w10x']],
  ['w0x [w1x <img\nalt="w2x">](u)<template title="a>b"><img\nalt="w3x"></TEMPLATE > w4x\n\n<IMG ALT="w5x">\n<![CDATA[ a > <img src="/i.png" alt="w6x"><!---><img/alt="w7x"> -->-->-->`w8x`\n\n<template>\n\n\nw9x*w10x*<img alt=w11x/><div>\n\n</template> w12x', ['w5x', 'w6x', 'w7x']],
  ['w0x  w1x </svg> w2x <b title="<TEMPLATE id=x>">--> w3x\n<img>\n<svg><img alt="&amp;w4x">\n<img alt=w5x/>\n\nw6x \n<!x a > <img alt="&amp;w7x"><svg>--!>\n<template title="a>b">\n<select>[<!-- a --!> <img alt=w8x/>](u)<template><img/alt="w9x"></template>\n\nw10x', ['w4x', 'w5x', 'w7x', 'w8x']],
  ['w0x --><b title="<template/>">[w1x <img src="javascript:x" alt="w2x">](u)\n<img alt="w3x"/></div> w4x\n\n<template title="a>b">\n\n</div>\n\n\n</template/> w5x', ['w2x', 'w3x']],
  ['w0x [<!-- w1x --!> <img alt="&amp;w2x">](u)<template title="a>b"> w3x\n<template/>\n<!-- a --!>`w4x`<select>\n\n<template>\n\n w5x </svg><svg>\n\n</TEMPLATE >\n</template>\n\n</template/>\n\nw6x <img alt="w7x">', ['w7x']],
  ['w0x <!-- <TEMPLATE id=x> -->[w1x <img src="javascript:x" alt="w2x">](u)<!----> <img alt="a>w3x"></div> w4x\nw5x <!-- w6x --!><svg>[w7x <img src="javascript:x" alt="w8x">](u)<img alt="w9x"/>*w10x*--!> w11x', ['w2x', 'w3x', 'w8x', 'w9x']],
  ['w0x <img alt=w1x>--> w2x\n\n> </div></template/><g a=b="><template title="a>b"><img alt="w3x" alt="w4x"></template>\n\n> <div><img>"><!-- <template> -->\n\n<!-- w5x --!>\n w6x <template><img alt="&amp;w7x"></template><b title="<template/>">-->[w8x <img alt="w9x"/>](u)\n\n</TEMPLATE >\n\nw10x <img src="/i.png" alt="w11x">', ['w6x', 'w9x', 'w11x']],
  ['w0x </div>-->[w1x <img src="/i.png" alt="w2x">](u) w3x\n\n> <svg><svg></svg><img alt="">\n\n<div><!---> <img alt="">\n w4x  w5x \n\n> [w6x <img src="/i.png" alt="w7x">](u)\n<!---> <img alt="w8x"><TEMPLATE id=x><img alt="a>w9x"></TEMPLATE > w10x', ['w4x', 'w5x', 'w7x', 'w8x', 'w10x']],
  ["w0x </svg>w1x<template title=\"a>b\"></template>\n<template><img alt=\"w2x\"></TEMPLATE > w3x\n<div><!-- a --!-- w4x --> <img alt=\"w5x\" alt=\"w6x\">\n[<!--> <img>](u)*w7x*<img src=\"javascript:x\" alt=\"w8x\">[<!---> <img alt=\"w9x\">](u)</TEMPLATE >\n\n<template/>\n-->[w10x <img alt=\"a>w11x\">](u)\n\n</TEMPLATE >\n\nw12x <img alt='w13x w14x'>", ['w5x', 'w7x', 'w8x', 'w9x', 'w13x', 'w14x']],
  ["w0x <!-- <template/> --><img src=\"javascript:x\" alt=\"w1x\"><template/><img src=\"javascript:x\" alt=\"w2x\"></template/><template/><img\nalt=\"w3x\">`w4x` w5x\n<img alt='w6x w7x'>\n<!-- <template> -->`w8x`\n\nw9x", ['w1x']],
]);

test('templates and early ends match their fixed-seed baselines (L2, S2)', () => {
  const leaks = new Map();
  const losses = new Map();
  const imgLeaks = new Map();
  const imgLosses = new Map();
  for (const seed of [3109, 9101, 4242, 1234]) {
    const next = seeded(seed);
    for (const generate of [generateTemplate, generateEarlyEnds, generateImgTemplateEarly]) {
      const [leaked, lost] = generate === generateImgTemplateEarly ? [imgLeaks, imgLosses] : [leaks, losses];
      for (let n = 0; n < 24; n++) {
        const source = generate(next);
        const visible = visibleWords(source);
        const imported = new Set(importedWords(source));
        const missing = visible.filter((word) => !imported.has(word));
        const extra = [...imported].filter((word) => !visible.includes(word));
        if (missing.length) lost.set(source, missing);
        if (extra.length) leaked.set(source, extra);
      }
    }
  }
  assert.deepEqual(leaks, templateLeaks);
  assert.deepEqual(losses, templateLosses);
  assert.deepEqual(imgLeaks, imgTemplateLeaks);
  assert.deepEqual(imgLosses, imgTemplateLosses);
});

test('templates and early ends scale with the source length', () => {
  // Each shape, and how many times its unit makes a source of some milliseconds: a cheap one is
  // measured larger, as a run of a millisecond or so moves with the runner more than with the input.
  const shapes = [
    [(n) => `w0x ${'<template>w1x</template> w2x [a](u) *e* '.repeat(n)}`, 1],
    [(n) => `${'<template>'.repeat(n)}w1x${'</template>'.repeat(n)} w2x`, 4],
    [(n) => '<template>\n\nw1x\n\n</template>\n\nw2x\n\n'.repeat(n), 1],
    [(n) => `<div>\n${'<template><b title="a>b">w1x</b></template> w2x '.repeat(n)}\n</div>`, 8],
    [(n) => `<template>\n\n${'w1x <b>x</b> [a](u) *e*\n\n'.repeat(n)}`, 1],
    [(n) => `w0x ${'<!-- a --!> w1x --> '.repeat(n)}`, 4],
    [(n) => `<div>\n${'<!-- a --!> w1x <!--> w2x <!---> w3x '.repeat(n)}\n</div>`, 8],
    [(n) => `<div>\n${'<!-- a --> w1x '.repeat(n)}<!-- z --!>\n</div>`, 8],
    [(n) => `<div>\n${'<g ="> w1x <g a=b="> w2x <i title="x>y"> '.repeat(n)}\n</div>`, 8],
    [(n) => `w0x ${'<? a > w1x ?> '.repeat(n)}`, 4],
    [(n) => 'w0x <svg><template>w1x</template></svg> <select><title>x</title></select> '.repeat(n), 1],
    [(n) => 'w0x <svg><desc></desc><style>x</style> <template> y </template>\n\n'.repeat(n), 1],
    [(n) => `w0x <!-- a --!> ${'<img alt="w1x"> w2x '.repeat(n)}-->`, 4],
    [(n) => `w0x ${'<template><img alt="w1x"></template> <!--> <img alt="w2x"> '.repeat(n)}`, 1],
    [(n) => `<div>\n${'<!--> <img alt="w1x"> <template><img alt="w2x"></template> '.repeat(n)}\n</div>`, 8],
  ];
  for (const [shape, scale] of shapes) {
    const measure = (n) => {
      const source = shape(n * scale);
      const start = process.cpuUsage();
      fromMarkdown(source);
      const { user, system } = process.cpuUsage(start);
      return user + system;
    };
    measure(250);
    const small = [];
    const large = [];
    for (let run = 0; run < 5; run++) {
      small.push(measure(500));
      large.push(measure(2000));
    }
    // Linear is 4x; quadratic would be 16x. The medians leave room for a loaded runner.
    const ratio = large.sort((a, b) => a - b)[2] / small.sort((a, b) => a - b)[2];
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 40)}`);
  }
});
