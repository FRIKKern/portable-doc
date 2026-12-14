// Extracted verbatim from packages/text/template-content.test.mjs
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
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
export { generateTemplate, generateEarlyEnds, generateImgTemplateEarly };
