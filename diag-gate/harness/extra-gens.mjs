// Census-only generators: random Markdown (broad), and README-like pages (realistic).
// Every W becomes a numbered word w<n>x placed where a reader could see it, or deliberately where they could not.
const numbered = (source) => {
  let n = 0;
  return source.replace(/W/g, () => `w${n++}x`);
};

// Broad random Markdown: every common block and inline form, with a moderate share of HTML.
export function generateRandomMarkdown(next) {
  const pick = (c) => c[next(c.length)];
  const htmlInline = () => pick(['<b>W</b>', '<i>W</i>', '<span>W</span>', '<a href="u">W</a>', '<kbd>W</kbd>', '<sup>W</sup>', '<sub>W</sub>',
    '<br>', '<br/>', '<img src="i.png" alt="W">', '<img alt=W>', '<!-- W -->', '<code>W</code>', '<em>W</em>', '<del>W</del>', '<mark>W</mark>',
    '<u>W</u>', '<abbr title="W">W</abbr>', '<small>W</small>', '<q>W</q>', '<s>W</s>', '<ins>W</ins>', '<var>W</var>',
    '<script>W</script>', '<style>W</style>', '<textarea>W</textarea>', '<svg><text>W</text></svg>', '<math><mi>W</mi></math>',
    '<template>W</template>', '<b>', '</b>', '<span>', '</span>', '<!--', '-->', '<details><summary>W</summary>W</details>',
    '<a name="W"></a>', '<p>W</p>', '<div>W</div>', '<img src=x alt="W W"/>', '<input value="W">', '<button>W</button>',
    '<label>W</label>', '<select><option>W</option></select>', '<iframe src=u></iframe>', '<video src=v controls></video>']);
  const inline = () => pick(['W', 'W W', ' W ', '*W*', '**W**', '_W_', '__W__', '***W***', '~~W~~', '`W`', '``W ` W``', '[W](u)', '[W](u "W")',
    '[W][r]', '[W]', '![W](i.png)', '![W](i.png "W")', '<https://e.x/W>', '\\*W\\*', '&amp;W', '&lt;W&gt;', 'W  \nW', 'W\\\nW', 'W\nW',
    '[`W`](u)', '[**W**](u)', '[![W](i.png)](u)', '*W [W](u) W*', '**W `W` W**', '*', '**', '_', '[', ']', '(', ')', '`', '<', '>', '&',
    htmlInline(), htmlInline(), htmlInline()]);
  const line = (n = 1 + next(5)) => {
    let s = '';
    for (let k = 0; k < n; k++) s += pick(['', ' ']) + inline();
    return s.trim() === '' ? 'W' : s;
  };
  const block = () => {
    switch (next(20)) {
      case 0: return `${'#'.repeat(1 + next(6))} ${line()}`;
      case 1: return `${line()}\n${pick(['===', '---'])}`;
      case 2: return `- ${line()}\n- ${line()}\n  - ${line()}`;
      case 3: return `1. ${line()}\n2. ${line()}`;
      case 4: return `> ${line()}\n> ${line()}`;
      case 5: return `> - ${line()}\n>\n> ${line()}`;
      case 6: return pick(['```', '~~~', '```js', '```html']) + `\n${pick(['W', 'W <b>W</b>', '<script>W</script>', 'W\n\nW', '<!-- W'])}\n` + pick(['```', '~~~', '```', '']);
      case 7: return `    W ${pick(['', '<b>W</b>', '<!--'])}`;
      case 8: return `| ${line(2)} | ${line(1)} |\n| --- | :-: |\n| ${line(2)} | ${line(1)} |`;
      case 9: return pick(['***', '---', '___']);
      case 10: return `[r]: /u ${pick(['', '"W"', "'W'", '(W)'])}`;
      case 11: return `<div>\n${line()}\n</div>`;
      case 12: return `<div>\n\n${line()}\n\n</div>`;
      case 13: return pick(['<details>\n<summary>W</summary>\n\n', '<details open>\n\n']) + `${line()}\n\n</details>`;
      case 14: return `<!--\n${line()}\n-->`;
      case 15: return `- [ ] ${line()}\n- [x] ${line()}`;
      case 16: return `<table>\n<tr><td>${line(2)}</td></tr>\n</table>`;
      case 17: return `${htmlInline()}\n${line()}`;
      default: return line();
    }
  };
  const blocks = [];
  for (let n = 1 + next(6); n > 0; n--) blocks.push(block());
  return numbered(blocks.join(pick(['\n\n', '\n\n', '\n'])));
}

// README-like pages: a centered header with a logo and badges, details, Markdown and HTML tables,
// inline SVG icons and figures, comments, code fences holding HTML, kbd, picture, and now and then
// a <style> or <script> block as docs sites carry them.
export function generateReadme(next) {
  const pick = (c) => c[next(c.length)];
  const words = (n = 1 + next(6)) => Array.from({ length: n }, () => 'W').join(' ');
  const inl = () => pick([words(), `${words(2)} **${words(1)}** ${words(2)}`, `${words(1)} \`W\` ${words(2)}`, `[${words(2)}](https://e.x/a) ${words(1)}`,
    `${words(2)} <kbd>Ctrl</kbd>+<kbd>W</kbd> ${words(1)}`, `${words(1)}<sup>W</sup>`, `${words(2)}<br>${words(2)}`, `${words(1)} <img src="i.svg" alt="W" height="14"> ${words(1)}`,
    `${words(2)} <a href="#w">${words(1)}</a>`, `<b>W</b> ${words(2)}`, `${words(2)} <!-- W --> ${words(1)}`, `${words(1)} *${words(2)}*`,
    `${words(1)} <svg width="12" height="12" viewBox="0 0 12 12"><path d="M0 0h12v12H0z"/></svg> ${words(1)}`, `${words(1)} :rocket: ${words(1)}`,
    `${words(1)} <code>&lt;div&gt;</code> ${words(1)}`, `${words(1)} \`<script>\` ${words(1)}`, `${words(1)} \`<!--\` ${words(1)}`, `${words(1)} ~~W~~`,
    `${words(1)} <a href="https://e.x"><img src="b.svg" alt="W"></a>`, `${words(1)} &copy; ${words(1)}`, `<span style="color:red">W</span> ${words(1)}`]);
  const header = () => pick([
    `<p align="center">\n  <img src="logo.svg" alt="W" width="120">\n</p>\n\n<h1 align="center">${words(2)}</h1>\n\n<p align="center">\n  ${words(4)}\n</p>`,
    `<div align="center">\n\n# ${words(2)}\n\n${words(5)}\n\n[![W](https://img.shields.io/badge/a-b-c)](https://e.x) [![W](https://img.shields.io/badge/d)](https://e.x)\n\n</div>`,
    `# ${words(2)} [![W](https://img.shields.io/badge/x)](https://e.x)\n\n> ${inl()}`,
    `<h1>\n  <img src="logo.png" width="32" alt="W"> ${words(1)}\n</h1>`,
    `<a href="https://e.x"><img align="right" src="logo.svg" alt="W" width="80"></a>\n\n# ${words(2)}`,
    `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="d.svg">\n  <img alt="W W" src="l.svg">\n</picture>\n\n${words(4)}`,
    `<!-- ${words(2)} -->\n# ${words(2)}`,
  ]);
  const section = () => {
    switch (next(22)) {
      case 0: return `## ${words(2)}\n\n${inl()} ${inl()}`;
      case 1: return `<details>\n<summary>${pick([words(2), `<b>${words(2)}</b>`, `<strong>W</strong> ${words(1)}`])}</summary>\n\n${inl()}\n\n\`\`\`bash\nnpm install W\n\`\`\`\n\n</details>`;
      case 2: return `<details open>\n  <summary>${words(2)}</summary>\n\n- ${inl()}\n- ${inl()}\n\n</details>`;
      case 3: return `| ${words(1)} | ${words(1)} | ${words(1)} |\n| --- | --- | :---: |\n| \`W\` | ${inl()} | ✅ |\n| <kbd>W</kbd> | ${words(1)}<br>${words(1)} | ❌ |`;
      case 4: return `<table>\n  <tr>\n    <th>${words(1)}</th>\n    <th>${words(1)}</th>\n  </tr>\n  <tr>\n    <td><img src="a.png" alt="W" width="200"></td>\n    <td>${words(3)}</td>\n  </tr>\n</table>`;
      case 5: return `<table>\n<tr>\n<td>\n\n${inl()}\n\n</td>\n<td>\n\n\`\`\`js\nconst W = 1;\n\`\`\`\n\n</td>\n</tr>\n</table>`;
      case 6: return `\`\`\`html\n<div class="W">\n  <script src="x.js"></script>\n  <style>.a{}</style>\n  <!-- W -->\n</div>\n\`\`\``;
      case 7: return `\`\`\`${pick(['js', 'ts', 'sh', ''])}\n// W\nconst a = '<W>';\n\`\`\``;
      case 8: return `<p align="center">\n  <svg width="400" height="80" viewBox="0 0 400 80" xmlns="http://www.w3.org/2000/svg">\n    <rect width="400" height="80" fill="#eee"/>\n    <text x="10" y="40">${words(2)}</text>\n  </svg>\n</p>`;
      case 9: return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20">\n  <style>\n    .t { font: 12px sans-serif; }\n  </style>\n  <text class="t" x="0" y="15">${words(2)}</text>\n</svg>\n\n${inl()}`;
      case 10: return `${inl()}\n\n<!--\n${words(3)}\n-->\n\n${inl()}`;
      case 11: return `<!-- toc -->\n- [${words(1)}](#a)\n- [${words(1)}](#b)\n<!-- tocstop -->`;
      case 12: return `> [!${pick(['NOTE', 'CAUTION', 'TIP'])}]\n> ${inl()}`;
      case 13: return `1. ${inl()}\n   \`\`\`sh\n   W --flag\n   \`\`\`\n2. ${inl()}`;
      case 14: return `<style>\n  .${pick(['a', 'note', 'grid'])} { color: red; }\n</style>\n\n${inl()}`;
      case 15: return `<script type="${pick(['text/javascript', 'module', 'application/ld+json'])}">\n  ${pick(['window.x = 1;', '{"a": "b"}', 'console.log("<b>")'])}\n</script>\n\n${inl()}`;
      case 16: return `<div class="${pick(['grid', 'note', 'admonition'])}">\n${pick(['', '\n'])}${inl()}\n${pick(['', '\n'])}</div>`;
      case 17: return `<dl>\n  <dt>${words(1)}</dt>\n  <dd>${words(3)}</dd>\n</dl>`;
      case 18: return `${words(2)}:\n\n- [x] ${inl()}\n- [ ] ${inl()}`;
      case 19: return `<p>\n${inl()}\n</p>`;
      case 20: return `<math display="block"><mrow><mi>W</mi><mo>=</mo><mn>2</mn></mrow></math>\n\n${inl()}`;
      default: return `${inl()} ${inl()}\n${inl()}`;
    }
  };
  const parts = [header()];
  for (let n = 2 + next(7); n > 0; n--) parts.push(section());
  if (next(3) === 0) parts.push(`---\n\n<sub>${words(3)}</sub>`);
  return numbered(parts.join('\n\n'));
}
