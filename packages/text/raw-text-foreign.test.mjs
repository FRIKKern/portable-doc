// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';
import { browserStream, pageOf } from './raw-text-blocks.js';

// #3109 L1: after an <svg> or <math>, a raw text left open across blocks hides the blocks
// after it, as in a browser. The pass follows the browser's tree in foreign content
// (raw-text-blocks.js) and stops only where it cannot tell what the browser holds open.

const browserMarkdown = new MarkdownIt({ html: true });
function browserText(node) {
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'script' || node.tagName === 'style') return '';
  if (node.tagName === 'img') return node.attrs.find((attr) => attr.name === 'alt')?.value ?? '';
  return (node.childNodes ?? []).map(browserText).join('');
}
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

test('after an <svg> or <math>, a raw text left open hides the blocks after it, as a browser does (#3109)', () => {
  const cases = [
    // Closed, self-closed, or as an icon or a formula.
    ['w0x <svg></svg>\n\nw1x <style>\n\nw2x\n\nw3x </style> w4x', ['w0x', 'w1x', 'w4x']],
    ['w0x <svg/> w1x\n\nw2x <script>\n\nw3x', ['w0x', 'w1x', 'w2x']],
    ['w0x <svg viewBox="0 0 2 2"><title>w1x</title><circle r="1"></circle></svg>\n\nw2x <style>\n\n- w3x\n- w4x', ['w0x', 'w1x', 'w2x']],
    ['w0x <math><mi>x</mi><mo>=</mo><mn>2</mn></math>\n\nw1x <script>\n\nw2x\n\n</script> w3x', ['w0x', 'w1x', 'w3x']],
    ['w0x <math><semantics><mrow><mi>e</mi><mo>+</mo><mn>1</mn></mrow><annotation encoding="application/x-tex">e+1</annotation></semantics></math>\n\nw1x <style>\n\nw2x',
      ['w0x', 'w1x']],
    // HTML in an integration point, a formatting element in it too.
    ['w0x <math><annotation-xml encoding="text/html"><b>w1x</b></annotation-xml></math>\n\nw2x <script>\n\nw3x', ['w0x', 'w1x', 'w2x']],
    ['w0x <svg><foreignObject><div><p>w1x</p></div></foreignObject></svg> <style>\n\nw2x', ['w0x', 'w1x']],
    // An HTML block's <svg> run on through blank lines, closed in a later block.
    ['<svg viewBox="0 0 1 1">\n<g>\n\n<path d="M0"/>\n</g>\n</svg>\n\nw0x <style>\n\nw1x\n\nw2x </style> w3x', ['w0x', 'w3x']],
    // Left open: the paragraph's end, a <div> or a list item breaks out of it.
    ['w0x <svg><g>\n\nw1x <style>\n\nw2x', ['w0x', 'w1x']],
    ['<svg>\n<g>\n\n<div>\nw0x <style>\n</div>\n\nw1x', ['w0x']],
    ['- w0x <math><mrow>\n- w1x <script>\n\nw2x', ['w0x', 'w1x']],
    // A raw tag in an integration point opens raw text; a CDATA section in <svg> holds a <style> as text.
    ['<svg>\n<foreignObject>\n\n<style>\n\nw0x\n\n</style> w1x', ['w1x']],
    ['w0x <svg><![CDATA[ <style> ]]></svg> <style>\n\nw1x', ['w0x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
});

test('in <svg> or <math> a <style> is no raw text, and what it holds is in no page (#3109)', () => {
  const cases = [
    // A foreign <style> opens no raw text: the blocks after it show.
    ['<svg>\n<style>\n\n<g>\nw0x\n</g>\n\n<div>\nw1x\n</div>', ['w1x']],
    ['w0x <svg><style>\n\nw1x', ['w0x', 'w1x']],
    ['<math>\n<script>\n\n<mi>\nw0x\n</mi>\n\nw1x <style>\n\nw2x', ['w1x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
});

test('where the browser\'s tree cannot be told, the pass stops and the blocks read as on their own (#3109)', () => {
  // A </div> may or may not close the <svg>: it depends on the HTML elements open around it,
  // and here the <style> after it comes before anything that would tell. A <select> or
  // <template> stops the pass as before. The import keeps each block's own reading, as main.
  const cases = [
    ['<div>\n<svg>\n\n</div>\n<style>\n\nw0x', ['w0x']],
    ['w0x <svg><desc><select>\n\nw1x <style>\n\nw2x', ['w0x', 'w1x', 'w2x']],
  ];
  for (const [source, shown] of cases) assert.deepEqual(importedWords(source), shown, source);
});

test('a <template> before any <svg> or <math>, and a <style> or <script> ended in them, hide as main hides them (#3109)', () => {
  const cases = [
    // The pass reads this paragraph's <template> only to follow the tree, where main does not read
    // it: it goes on as main does, so the <script> after it still hides the blocks after.
    ['w0x <template>w1x</template> w2x\n\nw3x <script>\n\nw4x\n\nw5x <svg><title>w6x</title>', ['w0x', 'w2x', 'w3x']],
    // A <div> ends a <script> in <svg>: the block from the <div> on is read with it, so the
    // <template> pass after this one knows the <svg> is left, and the words after it show.
    ['<div>\n<svg>\n<template>\nw0x <script>/* w1x\n\n<div>\nw2x\n</div>\n</math> w3x\n\nw4x', ['w0x', 'w2x', 'w3x', 'w4x']],
  ];
  for (const [source, shown] of cases) {
    assert.deepEqual(visibleWords(source), shown, source);
    assert.deepEqual(importedWords(source), shown, source);
  }
});

test('the stream reads <svg> and <math> as parse5 builds them (#3109)', () => {
  const pieces = ['W', ' ', '<svg>', '</svg>', '<math>', '</math>', '<svg/>', '<g>', '</g>', '<desc>', '</desc>', '<title>', '</title>',
    '<foreignObject>', '</foreignObject>', '<mi>', '</mi>', '<mtext>', '<annotation-xml encoding="text/html">', '</annotation-xml>',
    '<style>', '</style>', '<script>', '</script>', '<style/>', '<![CDATA[W]]>', '<![CDATA[<style>', ']]>', '<p>', '</p>', '<div>', '</div>',
    '<b>', '</b>', '<i>W</i>', '<span>', '</span>', '<br>', '</br>', '<img alt="W">', '<image alt="W">', '<font color=red>', '<font>',
    '<textarea>W</textarea>', '<!-- W -->', '<a href=u>', '</a>', '<mglyph/>', '<em>', '</em>'];
  const next = seeded(3109);
  let followed = 0;
  for (let n = 0; n < 3000; n++) {
    let source = '';
    for (let k = 1 + next(14); k > 0; k--) source += pieces[next(pieces.length)];
    source = numbered(source);
    const stream = browserStream(pageOf(source));
    const shown = [];
    stream.feed(source, shown);
    // A piece the stream stopped in is read as main reads it; the rest must match parse5.
    if (!stream.followed()) continue;
    followed++;
    assert.deepEqual(words(shown.map((run) => run.text).join('')), words(browserText(parseFragment(source))), source);
  }
  // Most pieces are followed to their end, or this checks little (Z8).
  assert.ok(followed > 2000, `only ${followed} of 3000 followed`);
});

// Plausible pages: inline icons, KaTeX-style MathML, an SVG figure as an HTML block, then a raw text across blocks.
function generatePage(next) {
  const pick = (choices) => choices[next(choices.length)];
  const icon = () => pick(['<svg width="16" height="16" viewBox="0 0 16 16"><path d="M8 0L16 8L8 16Z"/></svg>', '<svg class="i"><use href="#x"/></svg>',
    '<svg viewBox="0 0 2 2"><title>W</title><circle cx="1" cy="1" r="1"></circle></svg>', '<svg/>', '<svg><g><rect width="1" height="1"/></g><text x="0">W</text></svg>']);
  const math = () => pick(['<math><mi>x</mi><mo>=</mo><mn>2</mn></math>', '<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>', '<math><mtext>W</mtext></math>',
    '<math display="block"><semantics><mrow><msup><mi>e</mi><mi>i</mi></msup><mo>+</mo><mn>1</mn></mrow><annotation encoding="application/x-tex">e^i+1</annotation></semantics></math>',
    '<math><annotation-xml encoding="text/html"><b>W</b></annotation-xml></math>']);
  const figure = () => pick(['<svg width="100" height="50">\n<rect width="100" height="50" fill="red"/>\n<text x="5" y="20">W</text>\n</svg>',
    '<svg viewBox="0 0 10 10">\n<g>\n<path d="M0 0"/>\n</g>\n</svg>', '<figure>\n<svg><circle r="1"/></svg>\n<figcaption>W</figcaption>\n</figure>',
    '<div align="center">\n<svg><desc>W</desc></svg>\n</div>', '<svg>\n<foreignObject width="10" height="10">\n<div>W</div>\n</foreignObject>\n</svg>']);
  const inline = () => pick(['W *W* **W** `W`', '[W](https://e.x) W', 'W <kbd>W</kbd> W', 'W<br>W', 'W ~~W~~ W', '![W](i.png) W']);
  const block = () => {
    switch (next(9)) {
      case 0: return `W ${icon()} ${inline()}`;
      case 1: return `${inline()} ${math()} W`;
      case 2: return figure();
      case 3: return `- W ${icon()} W\n- ${inline()}`;
      case 4: return `# W ${icon()}`;
      case 5: return `| W | ${math()} |\n| --- | --- |\n| ${icon()} W | W |`;
      case 6: return `> ${inline()} ${math()}`;
      case 7: return '```html\n<svg><style>x</style></svg>\n```';
      default: return inline();
    }
  };
  const blocks = [];
  for (let n = 1 + next(4); n > 0; n--) blocks.push(block());
  blocks.push(`W ${pick(['<style>', '<script>', '<!--', '<style type="text/css">', '<textarea>', '<script>/*'])}${pick(['', ' W'])}`);
  for (let n = 1 + next(3); n > 0; n--) blocks.push(pick([block(), 'W', '- W\n- W', '> W', '<div>\nW\n</div>']));
  if (next(2)) blocks.push(`W ${pick(['</style>', '</script>', '-->', '</textarea>', '*/</script>'])} W`);
  for (let n = next(3); n > 0; n--) blocks.push(block());
  return numbered(blocks.join('\n\n'));
}

// Adversarial: svg and math left open, integration points, breakouts and misnested HTML, then raw text across blocks.
const IN_FOREIGN = ['<g>', '</g>', '<path/>', '<desc>', '</desc>', '<title>', '</title>', '<foreignObject>', '</foreignObject>', '<mi>', '</mi>',
  '<mtext>', '<annotation-xml encoding="text/html">', '<annotation-xml>', '</annotation-xml>', '<style>', '</style>', '<script>', '</script>',
  '<style/>', '<![CDATA[', ']]>', '<![CDATA[W]]>', 'W', ' W ', '<p>', '</p>', '<div>', '</div>', '<b>', '</b>', '<i>W</i>', '<span>', '<br>',
  '</br>', '<img alt="W">', '<image alt="W">', '<font color=red>', '<font>', '<table>', '<td>', '</td>', '</svg>', '</math>', '<svg>', '<math>',
  '<!-- W -->', '<textarea>W</textarea>', '*W*', '`W`', '[W](u)', '<x-y>', '</x-y>', '<a href=u>', '</a>'];
function generateForeign(next) {
  const pick = (choices) => choices[next(choices.length)];
  const inner = (n = 1 + next(5)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += pick(IN_FOREIGN);
    return s;
  };
  const open = () => `${pick(['<svg>', '<SVG>', '<svg/>', '<math>', '<svg><g>', '<math><mrow>'])}${inner()}${pick(['', '</svg>', '</math>', ' W'])}`;
  const plain = () => pick([`> W ${inner(1)}`, `- W ${inner(1)}\n- W`, `# W ${inner(1)}`, '```\nW <style>\n```', `<div>\nW ${inner(1)}\n</div>`,
    `${pick(['<g>', '<desc>', '<mi>', '</svg>', '<p>'])}\n${inner(2)} W`, '***', `W ${inner(2)} W`]);
  const blocks = [pick([`W ${open()}`, `${open()}\n${inner(2)}`, `- W ${open()}`, `> ${open()}`])];
  for (let n = next(3); n > 0; n--) blocks.push(pick([plain(), open()]));
  blocks.push(`W ${pick(['', inner(1)])}${pick(['<style>', '<script>', '<!--', '<textarea>', '<style/>', '<script>/*'])}${pick(['', ' W'])}`);
  for (let n = 1 + next(3); n > 0; n--) blocks.push(plain());
  return numbered(`${blocks.join(pick(['\n\n', '\n']))}${pick(['', '\n\nW', ' </style> W', '\n\nW --> W'])}`);
}

// Main leaked every hidden word in these shapes past the first <svg> or <math>. The maps pin
// what is left: a word a browser hides that a block still shows where the pass cannot tell the
// browser's tree, and words main loses too (an HTML block's own reading). A fix updates them.
// Since #3119 an <img> in a block the pass does not hide shows its alt, as a browser does: three
// such losses are gone from the map.
const foreignLosses = new Map([
  ["> <svg><g></b><br></svg>\n\nw0x <math><textarea>\n\n- w1x <img alt=\"w2x\">\n- w3x\n\nw4x --> w5x", ['w2x']],
  ["w0x <svg/><image alt=\"w1x\"><foreignObject></desc>]]></mi>\n# w2x </annotation-xml>\n<math><font></b></title></svg><desc></math>\nw3x <textarea>\n```\nw4x <style>\n```\n# w5x <script>", ['w1x']],
  ["- w0x <svg/></p><td><![CDATA[</svg>\n\n<math></div><a href=u><foreignObject><script></svg>\n\n<svg/><path/> w1x\n\nw2x <textarea> w3x\n\nw4x </mi></br> w5x\n\n***\n\nw6x <image alt=\"w7x\"></div> w8x\n\nw9x --> w10x", ['w7x']],
  ["w0x <math></td><math> w1x\n- w2x <image alt=\"w3x\">\n- w4x\nw5x <script> w6x\n> w7x <div> </style> w8x", ['w3x']],
  ["w0x <math><image alt=\"w1x\"><desc>\nw2x <script>\n</svg>\n</style><font color=red> w3x </style> w4x", ['w3x', 'w4x']],
  ["> <svg></br><x-y></svg>\n<math><mrow><style></mi></p><font></svg>\nw0x <!-- w1x\n- w2x <b>\n- w3x\n# w4x <br>\n- w5x <mtext>\n- w6x\n\nw7x", ['w0x', 'w1x']],
  ["w0x <SVG>[w1x](u)</math>\n\n<svg><g></script><img alt=\"w2x\"><foreignObject><style/><br></math>\n\n<svg><g></annotation-xml><path/><p><table> w3x\n\nw4x <script>/*\n\nw5x </br><font> w6x\n\n*** </style> w7x", ['w2x']],
  ["> <svg></g><![CDATA[</mi><title><image alt=\"w0x\"> w1x\nw2x <style> w3x\n***\n<g>\n</div></title> w4x\n\nw5x --> w6x", ['w0x']],
  ["w0x <SVG><mi></math>\n\n<svg/><img alt=\"w1x\"><![CDATA[<img alt=\"w2x\"><math>\n\nw3x <script>/*\n\n> w4x <math>\n\nw5x </title></a> w6x\n\nw7x --> w8x", ['w1x', 'w2x']],
]);
const foreignLeaks = new Map([
  ["- w0x <svg><g></td><td><title><mi></mi></svg>\n\n<SVG><![CDATA[</svg>\n\nw1x <style/> w2x\n\n> w3x w4x", ['w3x', 'w4x']],
  // In its own block past the <style/>: main leaks w3x too, and since #3119 the <img>'s alt w2x, as main does.
  ["> <math><mrow></b><desc>[w0x](u)<p><path/></svg>\nw1x <style/>\n<mi>\n<foreignObject><img alt=\"w2x\"> w3x\n- w4x <image alt=\"w5x\">\n- w6x", ['w2x', 'w3x']],
  ["> <svg></g><![CDATA[</mi><title><image alt=\"w0x\"> w1x\nw2x <style> w3x\n***\n<g>\n</div></title> w4x\n\nw5x --> w6x", ['w4x', 'w5x', 'w6x']],
]);

test('svg and math, then raw text across blocks, match their fixed-seed baselines (#3109)', () => {
  const { pageLosses, pageLeaks, losses, leaks } = underBudget(1500, () => {
    const maps = (generate, count) => {
      const losses = new Map();
      const leaks = new Map();
      for (const seed of [3109, 9101, 4242, 1234]) {
        const next = seeded(seed);
        for (let n = 0; n < count; n++) {
          const source = generate(next);
          const visible = new Set(visibleWords(source));
          const imported = new Set(importedWords(source));
          const missing = [...visible].filter((word) => !imported.has(word)).sort();
          const extra = [...imported].filter((word) => !visible.has(word)).sort();
          if (missing.length) losses.set(source, missing);
          if (extra.length) leaks.set(source, extra);
        }
      }
      return { losses, leaks };
    };
    const page = maps(generatePage, 24);
    return { pageLosses: page.losses, pageLeaks: page.leaks, ...maps(generateForeign, 12) };
  });
  // Plausible pages: every word as a browser shows it.
  assert.deepEqual(pageLeaks, new Map());
  assert.deepEqual(pageLosses, new Map());
  assert.deepEqual(leaks, foreignLeaks);
  assert.deepEqual(losses, foreignLosses);
});

test('following <svg> and <math> across blocks scales with the source length (#3109)', () => {
  const shapes = [
    // Deep nesting, under the stacks' cap and past it.
    (n) => `w0x <svg>${'<g>'.repeat(100)}${'w1x '.repeat(n)}${'</g>'.repeat(100)}</svg> <style>\n\n${'w2x\n\n'.repeat(n)}`,
    (n) => `<math>\n${'<mrow>\n'.repeat(n)}\n\nw0x <style>\n\n${'w1x\n\n'.repeat(n)}`,
    // Many icons and formulas, text in integration points, HTML in them.
    (n) => `${'w0x <svg><title>t</title><path d="M0"/></svg> <math><mi>x</mi><mo>=</mo><mn>2</mn></math>\n\n'.repeat(n)}w1x <style>\n\nw2x`,
    (n) => `<svg><foreignObject>${'<div><b>w0x</b></div>'.repeat(n)}</foreignObject></svg> <script>\n\n${'- w1x\n'.repeat(n)}`,
    // Integration points left open across blocks, end tags that match nothing.
    (n) => `w0x <svg><desc>\n\n${'w1x </x-y> <span>w2x</span>\n\n'.repeat(n)}<style>\n\nw3x`,
  ];
  for (const shape of shapes) {
    const measure = (n) => {
      const source = shape(n);
      const start = process.cpuUsage();
      fromMarkdown(source);
      const { user, system } = process.cpuUsage(start);
      return user + system;
    };
    measure(300);
    const small = [];
    const large = [];
    for (let run = 0; run < 5; run++) {
      small.push(measure(500));
      large.push(measure(2000));
    }
    // Linear is 4x; quadratic would be 16x. The medians leave room for a loaded runner.
    const ratio = large.sort((a, b) => a - b)[2] / small.sort((a, b) => a - b)[2];
    assert.ok(ratio < 6, `4x input used ${ratio.toFixed(2)}x CPU: ${shape(1).slice(0, 60)}`);
  }
});
