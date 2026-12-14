// Generators aimed at classes J, H and L (census v2), for the week-51 gate. Each W becomes a
// numbered word w<n>x. Pages mix the shape with ordinary blocks so a fix that hides too much
// (a loss) shows as well as one that hides too little (a leak).
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};
const mk = (next) => {
  const pick = (c) => c[next(c.length)];
  const some = (n, f) => Array.from({ length: 1 + next(n) }, f);
  return { pick, some };
};

// Ordinary blocks, with a share of HTML that closes what it opens.
function plainBlock(pick) {
  return pick([
    'W W', '*W* W', '**W** [W](u)', '# W', '- W\n- W', '1. W\n2. W', '> W', '`W` W', '```\nW\n```', '    W',
    '| W | W |\n| --- | --- |\n| W | W |', '<div>\nW\n</div>', '<p>W</p>', '<b>W</b> W', '<img src="i.png" alt="W">',
    '<details><summary>W</summary>\n\nW\n\n</details>', '---', 'W  \nW', '<span title="W">W</span>', '<div align="center">\n\nW\n\n</div>',
    '<a href="u"><img src="b.svg" alt="W"></a>', '[![W](i.png)](u)', '<kbd>W</kbd>', '<br>W',
  ]);
}

// J: a tag, quote, bogus comment or CDATA left open, in an HTML block or inline, on pages with or
// without <script>/<style>/<!-- (the census found the rule dead on pages without them).
export function generateJ(next) {
  const { pick, some } = mk(next);
  const open = () => pick([
    '<div align="center>', "<p title='W", '<div title="W', '<div title=W', '<div title W', '<div W', '</div><W W', '</div><b W',
    '<?x W', '<!x W', '<![CDATA[ W', '</style a=\'>W', '</script a=">W', '<pre title="W', "<div><i title='W", '<p><b title="W',
    '<div x="y>W', '<p a=b" c=">W', '<table title=\'W', '<img alt="W', '<img src=x alt=\'W', '<div>\nW <b title="W',
    '<div>W <i W', '<details title="W', '<section a="W" b=\'W', '<div title="a\'b', "<div title='a\"b", '</1 W', '</ W',
  ]);
  const tail = () => pick(['', ' W', '\nW', '\n</div>', '\nW\n</div>', ' W >', " W '", ' W "', ' W\n>W', '\n\n']);
  const closer = () => pick(['', 'W >W', "W ' W", 'W " W', '>W', "'>W", '">W', 'W]]>W', '<b>W</b>', '<!-- W -->', '<script>W</script> W', '<style>W</style> W']);
  const blocks = [];
  if (next(3) === 0) blocks.push(pick(['<!-- W -->', '<script>W</script>', '<style>W</style>', 'W <!-- W --> W']));
  for (const _ of some(2, () => 0)) blocks.push(plainBlock(pick));
  blocks.push(open() + tail());
  for (const _ of some(3, () => 0)) blocks.push(next(3) === 0 ? closer() : plainBlock(pick));
  if (next(5) === 0) blocks.push('<svg width="12"><path d="M0 0"/></svg> W');
  const sep = () => pick(['\n\n', '\n\n', '\n', '\n\n\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + (next(6) === 0 ? pick(['- ', '> ', '1. ']) : '') + b).join(''));
}

// H: <script>/<style>, or a self-closed one, opened in a link's label, a mark or a wikilink, with or
// without a close after it (same paragraph, a code span, an attribute, a later block, none).
export function generateH(next) {
  const { pick, some } = mk(next);
  const raw = () => pick(['<script>', '<style>', '<SCRIPT>', '<style type=x>', '<script/>', '<style/>', '<style />', '<script>/*', '<style>`']);
  const words = () => pick(['', 'W', 'W ', ' W', 'W W']);
  const label = () => `${words()}${raw()}${words()}`;
  const shape = () => pick([
    () => `[${label()}](${pick(['u', 'https://developer.mozilla.org/x', '#a', '/x "t"', ''])})`,
    () => `[${label()}][r]`,
    () => `[[${label()}]]`,
    () => `[[${pick(['W', 'a'])}|${label()}]]`,
    () => `${pick(['*', '**', '_', '__', '~~', '***'])}${label()}${pick(['*', '**', '_', '__', '~~', '***'])}`,
    () => `[${pick(['*', '**', '~~'])}${label()}${pick(['*', '**', '~~'])}](u)`,
    () => `${pick(['*', '**'])}W [${label()}](u) W${pick(['*', '**'])}`,
    () => `[![W](i.png)${label()}](u)`,
    () => `![${label()}](i.png)`,
    () => `<b>${label()}</b>`,
    () => `\`${label()}\``,
  ])();
  const after = () => pick(['', ' W', ' W W', ' *W* [W](u)', ' `W`', ' <b>W</b>', ' W </script> W', ' W </style> W', ' `</script>` W', ' `</style>` W',
    ' <b title="</style>">W', ' <!-- </script> --> W', ' W\nW', ' ![W](i.png)']);
  const para = () => `${pick(['', 'W ', 'Use the ', 'W W '])}${shape()}${after()}`;
  const blocks = [];
  for (const _ of some(2, () => 0)) blocks.push(next(2) ? plainBlock(pick) : para());
  blocks.push(para());
  for (const _ of some(3, () => 0)) blocks.push(pick([
    () => plainBlock(pick), () => plainBlock(pick), () => para(), () => '</script> W', () => '</style>\n\nW', () => '<div>\n</style> W\n</div>',
    () => '```\n</script>\n```', () => 'W `</style>` W', () => '[r]: /x', () => '<svg><title>W</title></svg> W', () => '<math><mi>W</mi></math> W',
    () => '<textarea>W</textarea> W', () => '<template>W</template> W',
  ])());
  const sep = () => pick(['\n\n', '\n\n', '\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + (next(5) === 0 ? pick(['- ', '> ', '1. ', '| W | ']) : '') + b).join(''));
}

// L: <style/> or <script/> after <svg>/<math>, in or after an integration point, an end tag, a
// breakout, inline and in HTML blocks and tables.
export function generateL(next) {
  const { pick, some } = mk(next);
  const root = () => pick(['<svg>', '<SVG>', '<math>', '<svg width="12">', '<math display="block">']);
  const inner = () => pick([
    '<title>', '<desc>', '<foreignObject>', '<mi>', '<mo>', '<mn>', '<ms>', '<mtext>', '<annotation-xml>', '<annotation-xml encoding="text/html">',
    '</title>', '</desc>', '</foreignObject>', '</mi>', '</mtext>', '</p>', '</br>', '<br>', '<p>', '<b>', '<g>', '</g>', '<g/>', '<path d="M0"/>',
    '<text>W</text>', '<title/>', '<mi/>', '</svg>', '</math>', '<svg>', '<math>', '</a>', '<a>', '<font color=red>', '<span>', '</span>', '<mglyph>',
    '<title>W</title>', '<desc>W</desc>', '<mi>W</mi>', '<foreignObject><div>W</div></foreignObject>', '<![CDATA[W]]>', '<td>', '</td>', '<table>',
  ]);
  const raw = () => pick(['<style/>', '<script/>', '<style />', '<STYLE/>', '<style>', '<script>', '<style>W</style>', '<style/>W</style>']);
  const piece = () => `${root()}${some(3, inner).join('')}${raw()}${pick(['W', ' W', 'W W', '*W*', '[W](u)', '\nW'])}${pick(['', '</svg>', '</math>', '</style>', '</script>', ' W'])}`;
  const blocks = [];
  for (const _ of some(2, () => 0)) blocks.push(next(2) ? plainBlock(pick) : `W ${piece()}`);
  blocks.push(pick([() => `W ${piece()}`, () => `<div>\n${piece()}\n</div>`, () => `| W | ${piece().replace(/\n/g, ' ')} |\n| --- | --- |\n| W | W |`, () => piece(), () => `- W ${piece()}`])());
  for (const _ of some(3, () => 0)) blocks.push(next(3) ? plainBlock(pick) : pick(['</style> W', '</svg> W', '</math>\n\nW', `W ${piece()}`]));
  const sep = () => pick(['\n\n', '\n\n', '\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + b).join(''));
}

// J, M part (multi-block): a tag, quote, comment, bogus comment or svg CDATA left open in an HTML
// block, then a chain of blocks of every kind, some of which give the browser the '>' or quote that
// closes it (a link's href, an image, a fence's class, a list's start, a cell's align, raw HTML, a
// "'" in text), some not ('"' escaped in text, '>' escaped).
export function generateJM(next) {
  const { pick, some } = mk(next);
  const lead = () => pick(['', '', '<div>\n', '<div align="center">\n', '<p>W ', '<details>\n', '<div><svg width="9">', '<div><math>', '<table><tr><td>']);
  const open = () => pick([
    '<div align="center>', '<div title="W', "<p title='W", '<div title=W', '<div title W', '<div W', '<b W', '<img alt="W', "<img src=x alt='W",
    '<img alt=W', '<img src="x" alt="W" title=\'W', '<?x W', '<!x W', '</1 W', '</ W', '<!-- W', '<!--> W <!-- W', '<![CDATA[ W',
    '<svg><![CDATA[ W', '<svg><title>W', '<svg><path d="W', '<math><mi title="W', '<a href="u', '<span title=\'a"b W', '<div title="a\'b W',
    '</div a="W', '<style>W</style a="', '<textarea title="W', '<p a=b"c W',
  ]);
  const chain = () => pick([
    'W W', 'W "W" W', "W it's W", 'W > W', '*W* W', '[W](u) W', '[W](u "t") W', '![W](i.png) W', '`W "W"` W', 'W <b>W</b> W', 'W <b title="W">W</b>',
    "W <i title='W'>W</i>", '# W', '## W "W"', '- W\n- W', "- W it's\n- W", '3. W\n4. W', '1. W', '> W', "> W 'W'", '```\nW "W"\n```', '```js\nW\n```',
    "~~~\nW 'W'\n~~~", '    W "W"', '---', '| W | W |\n| :- | -: |\n| W | W |', '| W |\n| - |\n| W |', '<div>\nW\n</div>', '<p>W</p>', '<b>W</b> W',
    '<img src="i.png" alt="W">', '"> W', "'> W", '> W', 'W -->', 'W --> W', 'W ]]> W', '</svg> W', '</title> W', '</textarea> W', '<!-- W --> W',
    'W  \nW', '[W][r]\n\n[r]: /u "t"', "[r]: /u 'W'\n\nW", '<https://e.x/W> W', 'W &quot; W', "W &#39; W", '<span title="W">W</span>', 'W\nW',
  ]);
  const blocks = [];
  for (const _ of some(1, () => 0)) if (next(2)) blocks.push(chain());
  blocks.push(lead() + open() + pick(['', ' W', '\nW', ' W\nW', '\n</div>']));
  for (const _ of some(6, () => 0)) blocks.push(chain());
  if (next(4) === 0) blocks.push(pick(['<script>W</script> W', '<style>W</style> W', '<!-- W --> W', '<template>W</template> W', '<select><option>W</select> W']));
  const sep = () => pick(['\n\n', '\n\n', '\n', '\n\n\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + (next(8) === 0 ? pick(['- ', '> ', '1. ']) : '') + b).join(''));
}

// HF (week 51, part 3): H where a close DOES follow: in the same paragraph (plain, in a mark, in
// another link's label or a wikilink, in an attribute or comment, after more containers), in a
// later block of any kind, or not at all past a code span or an escaped one.
export function generateHF(next) {
  const { pick, some } = mk(next);
  const tag = () => pick(['script', 'style', 'SCRIPT', 'Style']);
  const word = () => pick(['', 'W', 'W ', ' W', 'W W']);
  const shape = (n) => {
    const raw = pick([`<${n}>`, `<${n} type=x>`, `<${n}/>`, `<${n}>/*`, `<${n}>\``, `<${n}><!--`]);
    const label = `${word()}${raw}${word()}`;
    return pick([
      () => `[${label}](${pick(['u', '#a', '/x "t"', ''])})`, () => `[${label}][r]`, () => `[[${label}]]`, () => `[[W|${label}]]`,
      () => `${pick(['*', '**', '_', '~~'])}${label}${pick(['*', '**', '_', '~~'])}`, () => `[*${label}*](u)`, () => `**W [${label}](u) W**`,
      () => `[![W](i.png)${label}](u)`,
    ])();
  };
  const close = (n) => pick([`</${n}>`, `</${n.toLowerCase()}>`, `</${n} >`, `</${n}\n>`, `</${n} a="x">`, `</${n}/>`, `</${n}x>`, `</${n}`]);
  const filler = () => pick(['', ' W', ' W W', ' *W*', ' [W](u)', ' `W`', ' <b>W</b>', ' ![W](i.png)', ' [[W]]', ' <img alt="W">', ' W\nW', ' <!-- W -->', ' &lt;/script&gt; W']);
  const sameBlock = (n) => pick([
    () => `${filler()} ${close(n)}${filler()}`,
    () => `${filler()} *W ${close(n)} W*${filler()}`,
    () => `${filler()} [W ${close(n)} W](u)${filler()}`,
    () => `${filler()} [[W ${close(n)} W]]${filler()}`,
    () => `${filler()} <b title="${close(n)}">W</b>${filler()}`,
    () => `${filler()} <b title="${close(n)} W">W</b>${filler()}`,
    () => `${filler()} <!-- ${close(n)} --> W`,
    () => `${filler()} \`${close(n)}\` W ${close(n)} W`,
    () => `${filler()} \\${close(n)} W`,
    () => `${filler()} ${shape(tag())}${filler()} ${close(n)} W`,
    () => `${filler()} ${close(n)}${filler()} ${shape(n)}${filler()} ${close(n)} W`,
  ])();
  const para = (n) => `${pick(['', 'W ', 'Use the '])}${shape(n)}${next(3) ? sameBlock(n) : filler()}`;
  const laterClose = (n) => pick([
    () => `W ${close(n)} W`, () => `${close(n)}\n\nW`, () => `<div>\n${close(n)} W\n</div>`, () => `- W ${close(n)} W`, () => `> W ${close(n)} W`,
    () => `# W ${close(n)} W`, () => `| W ${close(n)} | W |\n| --- | --- |\n| W | W |`, () => `[W ${close(n)} W](u) W`, () => `*W ${close(n)}* W`,
    () => '```\n' + close(n) + '\n```\nW', () => `W \`${close(n)}\` W`, () => `[r]: /x\n\nW ${close(n)} W`,
  ])();
  const blocks = [];
  for (const _ of some(2, () => 0)) blocks.push(next(2) ? plainBlock(pick) : 'W W');
  const n = tag();
  blocks.push(para(n));
  for (const _ of some(3, () => 0)) blocks.push(pick([() => plainBlock(pick), () => laterClose(n), () => laterClose(n), () => para(tag())])());
  const sep = () => pick(['\n\n', '\n\n', '\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + (next(5) === 0 ? pick(['- ', '> ', '1. ', '| W | ']) : '') + b).join(''));
}

// F: a backtick run inside a <script>/<style> body, which markdown-it may pair with a run past the raw
// close (a browser's raw text then runs on), or not (no later run, a run of another length, an
// escaped one). At the top level, in a link's label, in a mark, with marks in the body; and a later
// close in the same block, a later block, or none.
export function generateF(next) {
  const { pick, some } = mk(next);
  const tag = () => pick(['script', 'style', 'SCRIPT', 'Style']);
  const run = () => pick(['`', '``', '```', '\\`']);
  const word = () => pick(['', 'W', 'W ', ' W', 'W W']);
  const open = (n) => pick([`<${n}>`, `<${n} type=x>`, `<${n}>`]);
  const close = (n) => pick([`</${n}>`, `</${n.toLowerCase()}>`, `</${n} >`, `</${n}\n>`, `</${n} a="x">`, `</${n}x>`]);
  const body = (r) => pick([`/**${r}`, `${r}`, `a ${r} b`, `${r}x${r}`, `*${r}`, `**${r}`, `~~${r}`, `_${r}`, `[${r}`, `/*${r}*/`, `<!--${r}`]);
  const after = (r) => pick([
    () => `${word()}${r}${word()}`, () => `${word()}`, () => `${word()}${pick(['`', '``', '```'])}${word()}`,
    () => `${word()} *W${r}* W`, () => `${word()} [W${r}](u) W`, () => `${word()}${r}${word()}${r} W`,
    () => `${word()} <b title="${r}">W</b>`, () => `${word()} \\${r} W`, () => `${word()}\n${r}W`,
  ])();
  const raw = (n) => { const r = run(); return `${open(n)}${body(r)}${close(n)}${after(r)}`; };
  const wrap = (s) => pick([
    () => s, () => s, () => s, () => `W ${s} W`, () => `[${s}](u) W`, () => `*${s}* W`, () => `**W ${s}** W`, () => `~~${s}~~ W`,
    () => `[W](u) ${s}`, () => `\`W\` ${s}`, () => `${s} \`W\``, () => `| ${s} | W |\n| --- | --- |\n| W | W |`,
  ])();
  const later = (n) => pick([
    () => `W ${close(n)} W`, () => `W \`${close(n)}\` W`, () => `W \` W`, () => '```\nW\n```\nW', () => `- W ${close(n)} W`, () => `> W \` W`,
    () => `<div>\n${close(n)} W\n</div>`, () => `# W \` ${close(n)} W`, () => `W\`W ${close(n)} W`,
  ])();
  const blocks = [];
  for (const _ of some(2, () => 0)) blocks.push(next(2) ? plainBlock(pick) : 'W W');
  const n = tag();
  let first = wrap(raw(n));
  if (next(3) === 0) first += ` ${wrap(raw(tag()))}`;
  blocks.push(first);
  for (const _ of some(3, () => 0)) blocks.push(pick([() => plainBlock(pick), () => later(n), () => later(n), () => wrap(raw(tag()))])());
  const sep = () => pick(['\n\n', '\n\n', '\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + (next(5) === 0 ? pick(['- ', '> ', '1. ']) : '') + b).join(''));
}

// RS (week 52): a <textarea>, <title>, <xmp>, <iframe>, <noembed>, <noframes> or <noscript> in an
// HTML block, closed or not, with content a browser reads raw (a comment, a quote, a tag, a fake or
// near close), and a tag, quote or bogus comment left open before or after it in the block, or in
// a later block. Sometimes in <svg>/<math>, a list or a quote, or inline in a paragraph.
export function generateRS(next) {
  const { pick, some } = mk(next);
  const name = () => pick(['textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'TEXTAREA', 'IFrame']);
  const content = () => pick(['', 'W', 'W W', '<!-- W', '<!-- W -->', '<b>W</b>', '<a title="W', "W ' W", '"W', '<a b W', '<?x W',
    '&lt;W&gt;', '&amp;W', '<script>W', '<style>W</style>', '</div>W', 'W\nW', '<![CDATA[ W', '</textareax>W', '</titl>W', '<img alt="W">']);
  const close = (n) => pick([`</${n}>`, `</${n}>`, `</${n.toUpperCase()}>`, `</${n} >`, `</${n}\n>`, `</${n} a="b">`, `</${n}/>`, `</${n}x>`, '', `</${n} a="W`]);
  const element = () => { const n = name(); return `<${n}${pick(['', ' src=u', ' title="W"', ' a=\'>\''])}>${content()}${close(n.toLowerCase())}`; };
  const open = () => pick(['<div align="center>W', "<p title='W", '<b W', '<?x W', '<!x W', '<![W](i.png)W', '<W\nW', '<!-- W', '<img alt="W',
    '<a href="u" title=\'W', '</1 W', '<i W', '']);
  const lead = () => pick(['', '', '', '<div>', '<p>', '<table><tr><td>', '<svg>', '<math>', '<svg><foreignObject>', '<details>']);
  const text = () => pick(['', ' W', ' *W* [W](u)', ' `W`', ' <b>W</b>', '\nW', ' ![W](i.png)']);
  const block = () => {
    const parts = [lead()];
    for (const _ of some(3, () => 0)) parts.push(pick([element, open, text, element])());
    return parts.join(pick(['', ' ', '\n']));
  };
  const blocks = [];
  for (const _ of some(2, () => 0)) blocks.push(next(3) === 0 ? plainBlock(pick) : block());
  blocks.push(block());
  for (const _ of some(3, () => 0)) blocks.push(next(2) === 0 ? plainBlock(pick) : pick(['W >W', '"W', "'>W", 'W', block(), `W ${element()} W`]));
  const sep = () => pick(['\n\n', '\n\n', '\n', '\n\n\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + (next(6) === 0 ? pick(['- ', '> ', '1. ', 'W ']) : '') + b).join(''));
}

// SEL (week 52): a <select> before a comment, raw text, tag or quote left open across blocks. The
// select is closed in its block or not, with options, optgroups, <hr>, attributes (quoted or not),
// a comment, a <style>/<script>/<textarea>/<template>/<svg>/<img> in it, a nested <select>, a near
// close; in an HTML block, inline, a list, a quote, a table.
export function generateSEL(next) {
  const { pick, some } = mk(next);
  const inner = () => pick(['W', '<option>W</option>', '<option value=a>W', '<option value="a">W</option>', '<optgroup label=W><option>W</optgroup>',
    '<hr>', '<option selected>W</option>', '<!-- W -->', '<style>W</style>', '<script>W</script>', '<textarea>W</textarea>', '<template>W</template>',
    '<svg><style>W</style></svg>', '<img alt="W">', '<b>W</b>', '<select>', '<input>', '</p>W', "<option title='W'>W", '<option/>W', '<OPTION>W']);
  const close = () => pick(['</select>', '</select>', '</SELECT>', '</select >', '</select\n>', '</select a=b>', '</selectx>', '', '</select', '</option>']);
  const select = () => `<select${pick(['', ' name=a', ' name="W"', ' multiple'])}>${some(3, inner).join(pick(['', '\n', ' ']))}${close()}`;
  const opener = () => pick(['<!-- W', '<style>W', '<script>W', '<div title="W', "<p title='W", '<?x W', '<b W', '<textarea>W', '<template>W', '<div>\n<!-- W']);
  const lead = () => pick(['', '', '<div>', '<p>', 'W ', '<table><tr><td>', '- ', '> ', '| a |\n| - |\n| ']);
  const blocks = [];
  if (next(3) === 0) blocks.push(plainBlock(pick));
  blocks.push(`${lead()}${select()}${pick(['', ' W', ' > [W](u)', '\nW', ` ${opener()}`])}`);
  for (const _ of some(2, () => 0)) blocks.push(next(2) === 0 ? plainBlock(pick) : `${lead()}${pick([select, opener, () => 'W'])()}`);
  blocks.push(opener());
  for (const _ of some(3, () => 0)) blocks.push(next(3) === 0 ? pick(['W >W', '"W', "'>W", '--> W', '</style> W', '</script> W', '</select> W', '</template> W']) : plainBlock(pick));
  const sep = () => pick(['\n\n', '\n\n', '\n', '\n\n\n']);
  return numbered(blocks.map((b, i) => (i ? sep() : '') + b).join(''));
}
