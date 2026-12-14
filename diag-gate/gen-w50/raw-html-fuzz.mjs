// Extracted verbatim from packages/text/raw-html-fuzz.test.mjs
const rawTags = [
  { opens: ['<script>', '<script type=x>', '<script>/*'], closes: ['</script>', '</SCRIPT>', '</script >', '</script\u00a0>'] },
  { opens: ['<style>', '<STYLE>', '<style>`'], closes: ['</style>', '</STYLE>', '</style >'] },
  { opens: ['<!--'], closes: ['-->'] },
];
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
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
function generateTagClose(next) {
  const pick = (choices) => choices[next(choices.length)];
  const name = pick(['script', 'style']);
  const other = name === 'script' ? 'style' : 'script';
  const open = pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name} type=x>`, `<${name}>/*`]);
  const close = (n) => pick([`</${n}>`, `</${n.toUpperCase()}>`, `</${n} >`, `</${n}\t>`, `</${n}/>`, `</${n} x>`]);
  const holder = (n) => pick([
    `<b title="${close(n)}">`, `<i title='${close(n)}'>`, `<!-- ${close(n)} -->`, `<!--<script>${close(n)}-->`,
    `<!--<script> ${close(n)} </script>-->`, `<b title="<!--<script>">`, `<b title="${close(n)}<i>">`, `<?x ${close(n)} ?>`,
    `<b title="${close(n)}" x="W">`, `<b title="${close(other)}">`,
  ]);
  const piece = () => pick([
    'W', ' W ', holder(name), holder(name), holder(other), '*', '**', '_', '`', '[', ']', '](u)', '[W](u)', '[W', 'W](u)',
    close(name), `</${name} >`, `<${other}>`, open, '<!-- W -->', '-->',
  ]);
  let source = `W ${open}`;
  for (let n = 1 + next(7); n > 0; n--) source += piece();
  return numbered(`${source}${pick(['', ` W ${close(name)} W`, close(name), ' W'])} W`);
}
function generateLinkInRaw(next) {
  const pick = (choices) => choices[next(choices.length)];
  const name = pick(['script', 'style']);
  const open = pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name}>/*`]);
  const close = () => pick([`</${name}>`, `</${name.toUpperCase()}>`, `</${name} >`, `</${name} >`]);
  const mark = pick(['', '*', '**', '_', '~~']);
  const before = pick(['', 'x', 'W', '`', '[', '<!-- -->']);
  const inLabel = pick(['x', 'W', '', '[x]', '`x`', '*W*', `<${name}>`]);
  const after = pick(['W', `W${mark}`, ' W `c` W', ' [W](v) ', ` <${name === 'script' ? 'style' : 'script'}>W`, '<!-- W -->', 'W ![W](/i.png)']);
  const destination = pick(['(u)', '(javascript:x)', '(u "t")', '()', '[r]', `(/${close()})`]);
  const tail = pick(['', ` W${close()} W`, ` W ${close()} W ${close()} W`, ` W [W](u) ${close()} W`, ` *W* ${close()} \`W\` W`]);
  return numbered(`W ${open}${before}${mark}[${inLabel}${close()}${after}${mark}]${destination}${tail} W\n\n[r]: /r`);
}
function generateAlt(next) {
  const pick = (choices) => choices[next(choices.length)];
  const piece = () => pick([
    'W', ' W ', '<script>W</script>', '<style>W</style>', '<script>W', '<!-- W -->', '<b title="W">', '<b>W</b>', '</script>',
    '`W`', '*W*', '[W](u)', '![W](/j.png)', '![<script>W](/j.png)', '\\<b>', '&amp;', '<script>]</script>', '<style>[</style>',
    '[<script>](u)', '<script>`</script>`', '<!--', '](x)',
  ]);
  let label = '';
  for (let n = 1 + next(5); n > 0; n--) label += piece();
  const image = `![${label}](${pick(['/i.png', '', '/i.png "t"'])})`;
  return numbered(`W ${pick([image, `[${image} W](u) W`, `<script>W</script>${image}W`, `${image}W</script> W`, `<style>${image}</style> W`, `*${image}* W`])} W`);
}
function generateMarks(next) {
  const pick = (choices) => choices[next(choices.length)];
  const parts = ['<script>', '<style>', '</script>', '</style>', '<!-- </script> -->', '<b title="</script>">', '<b title="</style>">',
    '<!--<script>', '<span title="<!--<script>">', '*', '**', '_', '~~', 'W', ' W ', '[', ']', '](u)', '[W](u)', '`', '</script >', '<i>'];
  let source = 'W ';
  for (let n = 3 + next(14); n > 0; n--) source += pick(parts);
  return numbered(`${source}${pick(['', '* W', '** W', '_ W'])} W`);
}
function generateSplits(next) {
  const pick = (choices) => choices[next(choices.length)];
  const name = pick(['script', 'style']);
  const open = pick([`<${name}>`, `<${name.toUpperCase()}>`, `<${name} type=x>`]);
  const close = () => pick([`</${name}>`, `</${name.toUpperCase()}>`, `</${name} >`]);
  const end = pick([close(), `</${name} x>`, `</${name} a=b c>`, `</${name}\ta='>'>`, `</${name} a="b">`]);
  const rest = pick(['', '<i>', '</b>', '<br>', '<i></i>', 'x<b>']);
  const holder = pick([`<b title="${end}${rest}">`, `<i title='${end}${rest}'>`, `<!-- ${end}${rest} -->`]);
  const mark = pick(['', '*', '**', '_', '~~']);
  const body = pick([
    `${holder}W`,
    `[W${holder}W](u)`,
    `[W${holder}*W*](/u "t")`,
    `[W${holder}W][r]`,
    `${mark}[W${holder}W${mark}](u)`,
    ` [a${close()}W](u)`,
    ` ${mark}[a${close()}W${mark}](u)`,
  ]);
  const tail = pick(['', ` W${close()} W`, ` W ${close()} W ${close()} W`, ` *W* ${close()} \`W\` W`]);
  let source = `W ${open}${body}${tail} W`;
  const outer = pick(['', '', '*', '**', '_', '~~']);
  if (outer) source = `${outer}W ${source} W${outer}`;
  return numbered(`${source}\n\n[r]: /r`);
}
export { generate, generateDestinationClose, generateTagClose, generateLinkInRaw, generateAlt, generateMarks, generateSplits };
