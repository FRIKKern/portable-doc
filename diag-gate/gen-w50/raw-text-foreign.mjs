// Extracted verbatim from packages/text/raw-text-foreign.test.mjs
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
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
export { generatePage, generateForeign };
