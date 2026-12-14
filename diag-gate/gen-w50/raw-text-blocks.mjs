// Extracted verbatim from packages/text/raw-text-blocks.test.mjs
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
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
export { generateBlocks, generateTagAcross, generateBogus };
