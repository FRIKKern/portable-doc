// Extracted verbatim from packages/text/self-closed-raw.test.mjs
const words = (text) => text.match(/w[0-9]+x/g) ?? [];
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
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
export { generateSelfClosedBlocks, generateForeignBlocks };
