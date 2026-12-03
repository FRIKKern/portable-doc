// toTypst writes a doc as Typst markup for papers and reports: #set document and #set text from the
// title and meta, = headings with <label>s, links, lists, a #table with a header row, raw blocks,
// maths from the TeX, a #figure and a #footnote at its marker. Every piece of the doc's text is
// escaped for Typst, and a web image is a link, as Typst reads only files in the doc's folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTypst } from './index.js';
import { typstMath } from './typst.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value, id) => ({ type: 'heading', level, content: [t(value)], ...(id ? { id } : {}) });

test('a doc with a title, nested headings with ids, links, a list, a table, code, maths, a figure and a footnote writes as Typst', () => {
  const out = toTypst({
    title: 'Harbour guide',
    meta: { lang: 'en-GB', author: 'Ada Lovelace' },
    blocks: [
      h(1, 'Moorings', 'moorings'),
      p(t('Read '), t('the tides', [{ type: 'link', href: '#tides' }]), t(' and '), t('the chart', [{ type: 'link', href: 'https://example.com/chart' }]), t('. Ropes[1] hold.')),
      h(2, 'Tides', 'tides'),
      { type: 'list', items: [{ content: [t('Check the '), t('wind', ['strong'])], children: [{ type: 'list', ordered: true, start: 3, items: [[t('north')], [t('south')]] }] }, [t('Tie up')]] },
      { type: 'list', task: true, items: [{ content: [t('fenders')], checked: true }, { content: [t('lines')] }] },
      { type: 'table', head: [[t('Berth')], [t('Depth')]], rows: [[[t('A')], [t('4 m')]]] },
      { type: 'code', lang: 'md', value: 'Fenced:\n```\ncode\n```' },
      { type: 'equation', tex: '\\frac{a}{b}', display: true },
      { type: 'figure', caption: 'The pier', child: { type: 'image', src: 'img/pier.png', alt: 'a long pier' } },
      { type: 'callout', tone: 'warning', title: 'Low water', content: [t('Mind the keel')] },
      { type: 'footnote', notes: [{ text: 'Rope is checked weekly.' }] },
    ],
  });
  assert.equal(
    out,
    [
      '#set document(title: "Harbour guide", author: "Ada Lovelace")',
      '#set text(lang: "en", region: "GB")',
      '',
      '#align(center, text(1.6em, weight: "bold")[Harbour guide])',
      '',
      '= Moorings <moorings>',
      '',
      'Read #link(<tides>)[the tides]; and #link("https://example.com/chart")[the chart];. Ropes#footnote[Rope is checked weekly.]<fn-1> hold.',
      '',
      '== Tides <tides>',
      '',
      '- Check the *wind*',
      '  3. north',
      '  + south',
      '- Tie up',
      '',
      '- ☒ fenders',
      '- ☐ lines',
      '',
      '#table(',
      '  columns: 2,',
      '  table.header([Berth], [Depth]),',
      '  [A], [4 m],',
      ')',
      '',
      '````md',
      'Fenced:',
      '```',
      'code',
      '```',
      '````',
      '',
      '$ frac(a, b) $',
      '',
      '#figure(image("img/pier.png", alt: "a long pier"), caption: [The pier])',
      '',
      '#block(stroke: 0.5pt + orange, inset: 8pt, radius: 4pt, width: 100%)[',
      '*Warning — Low water:* Mind the keel',
      ']',
      '',
    ].join('\n'),
  );
});

test('text holding # * _ ` $ @ < [ ] \\ ~ and line-start marks is escaped, strings too, and a web image is a link', () => {
  const words = 'a # b * c _ d ` e $ f @ g < h [ i ] j \\ k ~ l // m -- n';
  const out = toTypst({ title: 'Say "hi" \\ now', blocks: [
    h(2, words),
    p(t(words)),
    p(t('= not a heading\n- not a list\n+ not an item\n1. not a number\n/ not a term')),
    { type: 'list', items: [[t('- not nested')]] },
    { type: 'image', src: 'https://example.com/a.png', alt: words },
    { type: 'image', src: '../outside.png', alt: 'up a folder' },
    { type: 'image', src: 'javascript:alert(1)', alt: 'unsafe' },
    p(t('un'), t('bold', ['strong']), t('ly')),
  ] });
  const escaped = 'a \\# b \\* c \\_ d \\` e \\$ f \\@ g \\< h \\[ i \\] j \\\\ k \\~ l \\// m \\-- n';
  assert.ok(out.includes(`== ${escaped}\n`), out);
  assert.ok(out.includes(`\n${escaped}\n`), out);
  assert.ok(out.includes('\n\\= not a heading\n\\- not a list\n\\+ not an item\n1\\. not a number\n\\/ not a term\n'), out);
  assert.ok(out.includes('\n- \\- not nested\n'), out);
  assert.ok(out.includes(`#link("https://example.com/a.png")[${escaped}]`), out);
  assert.ok(out.includes('#link("../outside.png")[up a folder]'), 'a file outside the folder is a link, never #image');
  assert.doesNotMatch(out, /javascript:|#image/);
  assert.ok(out.includes('#set document(title: "Say \\"hi\\" \\\\ now")'), out);
  assert.ok(out.includes('\nun#strong[bold];ly\n'), 'a mark between letters is a call, as * between letters is no markup');
});

test('the TeX becomes Typst maths through the table, and any other TeX a string of it', () => {
  assert.equal(typstMath('\\frac{a+b}{2}'), 'frac(a + b, 2)');
  assert.equal(typstMath('x_{i}^{2} + y^{n+1}'), 'x_i^2 + y^(n + 1)');
  assert.equal(typstMath('\\alpha + \\beta \\le \\gamma \\neq \\pi'), 'alpha + beta <= gamma != pi');
  assert.equal(typstMath('E = mc^2'), 'E = "mc"^2');
  assert.equal(typstMath('\\sqrt{x} \\cdot \\text{rate}'), 'sqrt(x) dot.op "rate"');
  assert.equal(typstMath('\\unknownmacro{x} + 1'), '"\\\\unknownmacro{x} + 1"');
  assert.equal(typstMath('\\begin{pmatrix} a & b \\end{pmatrix}'), '"\\\\begin{pmatrix} a & b \\\\end{pmatrix}"');
  assert.equal(typstMath('a "b" {'), '"a \\"b\\" {"');
  assert.equal(toTypst([{ type: 'equation', tex: 'E = mc^2' }]), '$E = "mc"^2$\n');
  assert.equal(toTypst([{ type: 'equation', tex: '   ', display: true }]), '');
});

test('a 2 MB doc of markup, headings with ids, footnote markers and deep TeX is written in under 1 s of CPU', () => {
  const evil = '# * _ ` $ @ < [1] \\ ~ // -- ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 200) {
    blocks.push(h((i % 6) + 1, `${evil}${i}`, `s${i}`), p(t(`${evil.repeat(3)} w${i}`)), { type: 'equation', tex: `${'{'.repeat(40)}x${'}'.repeat(40)}^{${i}}`, display: i % 2 === 0 });
  }
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toTypst({ title: evil, blocks }));
  assert.equal(out.split('#footnote[').length, 2, 'the note once, at its first marker');
  assert.equal((out.match(/^=+ .* <s\d+>$/gm) ?? []).length, (blocks.length - 1) / 3);
});
