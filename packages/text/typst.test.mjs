// toTypst writes a doc as Typst markup for papers and reports: #set document and #set text, =
// headings with <id> labels, - and + lists, #table with a table.header, ``` raw blocks, $ … $
// maths, #figure(image(…)), #footnote at its marker and a callout as a stroked #block. Every
// piece of the doc's text Typst would read as markup is escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatRow } from '../cli/formats.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTypst } from './index.js';
import { typstMath } from './typst.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value, id) => ({ type: 'heading', level, content: [t(value)], ...(id && { id }) });
const p = (...content) => ({ type: 'paragraph', content });

test('a report with a title, headings with ids, links, lists, a table, code holding ```, a fraction, a figure, a callout and a footnote writes the expected Typst', () => {
  const doc = {
    title: 'Soil survey',
    meta: { lang: 'nb', author: 'The field team' },
    blocks: [
      h(1, 'Method', 'method'),
      p(t('We dug '), t('deep', ['strong']), t(' and '), t('wide', ['em']), t(', ran '), t('dig --all', ['code']), t(', see '), t('the site', [{ type: 'link', attrs: { href: 'https://example.com/soil' } }]), t(' and '), t('results', [{ type: 'link', href: '#results' }]), t('.[1]')),
      h(2, 'Results', 'results'),
      { type: 'list', ordered: true, items: [{ content: [t('Loam')], children: [{ type: 'list', items: [[t('dark')], [t('moist')]] }] }, [t('Clay')]] },
      { type: 'list', task: true, items: [{ content: [t('Sampled')], checked: true }, { content: [t('Weighed')] }] },
      { type: 'table', head: [[t('Plot')], [t('pH')]], rows: [[[t('north')], [t('6.5')]]] },
      { type: 'code', lang: 'md', value: '```\nfenced\n```\n' },
      { type: 'equation', tex: '\\frac{a}{b}', display: true },
      { type: 'figure', caption: 'The north plot', child: { type: 'image', src: 'img/north.png', alt: 'A trench' } },
      { type: 'callout', tone: 'warning', title: 'Wet ground', content: [t('Wear boots')] },
      { type: 'footnote', notes: [{ text: 'Dug in May.' }] },
    ],
  };
  const out = toTypst(doc);
  assert.equal(
    out,
    [
      '#set document(title: "Soil survey", author: "The field team")\n#set text(lang: "nb")',
      '#align(center)[#text(size: 1.6em)[*Soil survey*]]',
      '= Method <method>',
      'We dug *deep* and _wide_, ran `dig --all`, see #link("https://example.com/soil")[the site] and #link(<results>)[results]\\.#footnote[Dug in May.]<fn-1>',
      '== Results <results>',
      '+ Loam\n  - dark\n  - moist\n+ Clay',
      '- ☒ Sampled\n- ☐ Weighed',
      '#table(\n  columns: 2,\n  table.header([Plot], [pH]),\n  [north], [6.5],\n)',
      '````md\n```\nfenced\n```\n````',
      '$ frac(a, b) $',
      '#figure(image("img/north.png", alt: "A trench"), caption: [The north plot])',
      '#block(stroke: 0.5pt, inset: 8pt, radius: 4pt, width: 100%)[\n*Warning:* Wet ground\n\nWear boots\n]',
    ].join('\n\n') + '\n',
  );
  // render --format typst and MCP render write it through the formats table.
  const row = formatRow('typst');
  assert.deepEqual([row.ending, row.mcp, row.write(doc)], ['typ', true, out]);
  // A heading that says the title shows it once.
  assert.ok(!toTypst({ ...doc, title: 'Method' }).includes('#align'));
});

test('text holding # * _ $ @ and the other markup is escaped, in text, headings, items, cells, titles and alts', () => {
  assert.equal(toTypst([p(t('# * _ $ @ < [x] \\ ` ~ "q" -- 1-2 // ... a_b'))]), '\\# \\* \\_ \\$ \\@ \\< \\[x\\] \\\\ \\` \\~ \\"q\\" \\-- 1\\-2 \\// \\... a\\_b\n');
  assert.equal(toTypst([p(t('= not a heading\n- not a list\n+ not an item\n/ not a term\n2. not numbered'))]), '\\= not a heading \\\n\\- not a list \\\n\\+ not an item \\\n\\/ not a term \\\n2\\. not numbered\n');
  const out = toTypst({
    title: 'a "quoted" \\ title',
    blocks: [h(2, '= *h* <x>', 'a b'), { type: 'list', items: [[t('- $x$')]] }, { type: 'table', rows: [[[t('[c]')], [t('@d')]]] }, { type: 'callout', tone: 'tip', title: '_t_', content: [t('#c')] }, { type: 'image', src: 'i.png', alt: 'a "b" \\ c' }],
  });
  assert.ok(out.startsWith('#set document(title: "a \\"quoted\\" \\\\ title")\n'), out);
  assert.ok(out.includes('\n== \\= \\*h\\* \\<x>\n'), 'an id Typst cannot take as a label is left out');
  assert.ok(out.includes('\n- \\- \\$x\\$\n'));
  assert.ok(out.includes('  [\\[c\\]], [\\@d],\n'));
  assert.ok(out.includes('*Success:* \\_t\\_\n\n\\#c'));
  assert.ok(out.includes('#image("i.png", alt: "a \\"b\\" \\\\ c")'));
  // A run after a #call opens with an escaped ( or ., so it cannot continue the call.
  assert.equal(toTypst([p(t('site', [{ type: 'link', href: 'https://example.com/' }]), t('(1).x'))]), '#link("https://example.com/")[site]\\(1).x\n');
  // A * or _ between two letters is no markup to Typst: #"" parts it from the word.
  assert.equal(toTypst([p(t('un'), t('real', ['strong']), t('ly'))]), 'un#""*real*#""ly\n');
});

test('maths: the common TeX commands as Typst, the rest as the TeX in quotes, inline or displayed', () => {
  assert.equal(typstMath('E = mc^2'), 'E = m c^2');
  assert.equal(typstMath('x_{i}^{2} + y^{n+1} \\le \\alpha'), 'x_i^2 + y^(n+1) ≤ α');
  assert.equal(typstMath('\\sqrt{\\frac{a+b}{2}}'), 'sqrt(frac(a+b, 2))');
  assert.equal(typstMath('a/b'), 'a slash b');
  assert.equal(typstMath('\\begin{pmatrix} a & b \\end{pmatrix}'), null);
  assert.equal(toTypst([{ type: 'equation', tex: '\\alpha \\leq \\beta' }, { type: 'equation', tex: '\\unknownmacro{x} + "1"', display: true }]), '$α ≤ β$\n\n$ "\\\\unknownmacro{x} + \\"1\\"" $\n');
  assert.equal(toTypst([{ type: 'equation', tex: '  ' }]), '');
});

test('an image reads nothing outside the doc\'s folder: a web, ../ or / address is a link, an unsafe one its words; a field-image and card media too', () => {
  assert.equal(
    toTypst([{ type: 'image', src: 'https://example.com/a.png', alt: 'web' }, { type: 'image', src: '../secret.png', alt: 'up' }, { type: 'image', src: '/etc/x.png', alt: 'root' }, { type: 'image', src: 'javascript:alert(1)', alt: 'evil' }]),
    '#link("https://example.com/a.png")[web]\n\n#link("../secret.png")[up]\n\n#link("/etc/x.png")[root]\n\nevil\n',
  );
  // A field-image and a card's media keep their address whole, not escaped as text; a card's title is a bold line.
  assert.equal(toTypst([{ type: 'field-image', label: 'Cover', value: 'https://example.com/cover.jpg' }]), 'Cover: #link("https://example.com/cover.jpg")[Cover]\n');
  assert.equal(
    toTypst([{ type: 'card', slots: { media: [{ src: 'https://example.com/a.png', alt: 'Plot' }, { src: 'img/b.png', alt: 'Pit' }], title: [h(3, 'Card', 'card-title')], body: [p(t('Body'))] } }]),
    '#block(stroke: 0.5pt, inset: 8pt, radius: 4pt, width: 100%)[\n#link("https://example.com/a.png")[Plot]\n\n#image("img/b.png", alt: "Pit")\n\n*Card*\n\nBody\n]\n',
  );
  // A link to an id no heading holds is its words: Typst stops on a missing label.
  assert.equal(toTypst([p(t('there', [{ type: 'link', href: '#nowhere' }]))]), 'there\n');
});

test('a 2 MB doc of markup, headings, lists and footnote markers is written in under 1 s of CPU, its markup all escaped', () => {
  const evil = '*a* $b$ @c <d> [e] _f_ #g ~h `i` // = - + 1. ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 200) {
    blocks.push(h((i % 6) + 1, `${evil}${i}`), p(t(`${evil.repeat(3)} w${i}[1]`)), { type: 'list', items: [[t(`${evil}${i}`)]] });
  }
  blocks.push({ type: 'footnote', notes: [{ text: 'a note' }] });
  const out = underBudget(1000, () => toTypst(blocks));
  assert.equal(out.match(/^=+ /gm).length, (blocks.length - 1) / 3);
  const text = out.replace(/^(?:=+ |- )/gm, '').replace(/#footnote\[a note\]<fn-1>|#footnote\(<fn-1>\)/g, '');
  assert.ok(!/(?<!\\)[#*_`$@<[\]~]/.test(text), 'every markup character of the text is escaped');
});

test('code holding 200,000 blank lines is written in linear time, its line ends at the end dropped', () => {
  const blank = '\n'.repeat(200_000);
  const out = underBudget(200, () => toTypst([{ type: 'code', value: `a${blank}b${blank}`, lang: 'py' }]));
  assert.equal(out, `\`\`\`py\na${blank}b\n\`\`\`\n`);
});

test('text marked sup or sub is written #super[…] and #sub[…], so H₂O and mc² keep their raised and lowered digits', () => {
  assert.equal(toTypst([p(t('H'), t('2', ['sub']), t('O and mc'), t('2', [{ type: 'superscript' }]))]), 'H#sub[2]O and mc#super[2]\n');
  assert.equal(toTypst([p(t('x'), t('n', [{ type: 'subscript' }]), t(' and e'), t('-x', ['sup']))]), 'x#sub[n] and e#super[\\-x]\n');
  // A node of its own, as the inline tree holds one; the spaces around it stay outside the call.
  assert.equal(toTypst([p(t('1'), { type: 'sup', children: [t('st ')] }, { type: 'subscript', children: [t('[i]', ['strong'])] })]), '1#super[st] #sub[*\\[i\\]*]\n');
});
