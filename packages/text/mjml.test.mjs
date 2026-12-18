// toMjml writes a doc as MJML for newsletters: <mj-title> and <mj-preview> in <mj-head>, one
// <mj-section> per top-level section, <mj-text> of HTML for prose, <mj-button> for actions,
// <mj-image>, <mj-divider> and <mj-table>, a callout with a left border and its label. Every piece
// of the doc's text is escaped, and only http, https and mailto addresses are written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { elements, parseXml } from '../cli/xml-read.js';
import { toMjml } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
const named = (root, name) => [...elements(root)].filter((e) => e.name === name);

const LETTER = {
  title: 'Spring letter',
  meta: { lang: 'en' },
  blocks: [
    h(2, 'Plans'),
    p(t('We plant '), t('beans', ['bold']), t(' and '), t('peas', ['italic']), t('; read '), t('the guide', link('https://example.com/guide')), t(' or '), t('write', link('mailto:hello@example.com')), t('.')),
    { type: 'list', ordered: true, items: [{ content: [t('Dig')], children: [{ type: 'list', items: [[t('rake')]] }] }, [t('Sow')]] },
    { type: 'card', slots: { title: [h(3, 'Seeds')], body: [p(t('Order by May.'))], action: [{ type: 'action', label: 'Order seeds', href: 'https://example.com/seeds' }] } },
    { type: 'image', src: 'https://example.com/bed.png', alt: 'The bed', width: 480 },
    h(2, 'Details'),
    { type: 'table', head: [[t('Crop')], [t('Week')]], rows: [[[t('Beans')], [t('12')]]] },
    { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds')] },
    { type: 'code', lang: 'sh', value: 'water --daily\n' },
    { type: 'divider' },
  ],
};

test('a letter with a title, two sections, a list, a card with an action, an image, a table and a warning callout writes MJML that parses as XML', () => {
  const out = toMjml(LETTER);
  const root = parseXml(out);
  assert.equal(root.name, 'mjml');
  assert.equal(root.attrs.lang, 'en');
  assert.deepEqual(named(root, 'mj-title').map((e) => e.text), ['Spring letter']);
  assert.match(named(root, 'mj-preview')[0].text, /^Plans We plant beans and peas; read the guide or write\./);
  assert.equal(named(root, 'mj-section').length, 2, 'one section a top-level h2');
  assert.equal(named(root, 'mj-column').length, 2);
  assert.deepEqual(named(root, 'mj-button').map((e) => [e.attrs.href, e.text]), [['https://example.com/seeds', 'Order seeds']]);
  assert.deepEqual(named(root, 'mj-image').map((e) => [e.attrs.src, e.attrs.alt, e.attrs.width]), [['https://example.com/bed.png', 'The bed', '480px']]);
  assert.equal(named(root, 'mj-divider').length, 1);
  const [table] = named(root, 'mj-table');
  assert.deepEqual(named(table, 'th').map((e) => e.text), ['Crop', 'Week']);
  assert.deepEqual(named(table, 'td').map((e) => e.text), ['Beans', '12']);
  // The title shown once in the body, before the first section's heading.
  assert.ok(out.includes('font-size:28px;line-height:1.3">Spring letter</h1>'), out);
  assert.ok(out.includes('We plant <strong>beans</strong> and <em>peas</em>; read <a href="https://example.com/guide" style="color:#1e5347">the guide</a> or <a href="mailto:hello@example.com" style="color:#1e5347">write</a>.'), out);
  assert.ok(/<ol [^>]*>\n<li>Dig\n<ul [^>]*>\n<li>rake<\/li>\n<\/ul><\/li>\n<li>Sow<\/li>\n<\/ol>/.test(out), out);
  assert.ok(out.includes('<div style="border-left:4px solid #8a6420;padding:8px 14px;margin:0 0 12px">\n<strong>Warning — Frost</strong>\n<p style="margin:0 0 12px">Cover the beds</p>\n</div>'), out);
  assert.ok(out.includes('<mj-text font-family="Menlo, Consolas, monospace">\n<pre style="margin:0 0 12px;font-family:Menlo, Consolas, monospace;white-space:pre-wrap">water --daily</pre>\n</mj-text>'), out);
});

test('a javascript: action, link and image are left as words, text with < & " is escaped, and bare blocks write no head of a doc', () => {
  const out = toMjml([
    p(t('a < b & "c" <mj-button href="javascript:x">'), t('click', link('javascript:alert(1)'))),
    p(t('bell\u0007 ring\ud800')),
    { type: 'action', label: 'Run <it>', href: 'javascript:alert(2)' },
    { type: 'card', slots: { action: [{ type: 'action', label: 'Also', href: 'JaVaScRiPt:alert(3)' }] } },
    { type: 'image', src: 'javascript:alert(4)', alt: 'Bad <img>' },
    { type: 'image', src: 'beds/north.png', alt: 'North bed' },
    { type: 'footnote', notes: [{ text: 'Note & <more>' }] },
  ]);
  const root = parseXml(out);
  assert.ok(!/(?:href|src)="javascript|alert\(/i.test(out), 'no unsafe address');
  assert.deepEqual([named(root, 'mj-button').length, named(root, 'mj-image').length, named(root, 'a').length, named(root, 'mj-title').length, named(root, 'mj-preview').length], [0, 0, 0, 0, 0]);
  assert.ok(out.includes('<p style="margin:0 0 12px">a &lt; b &amp; &quot;c&quot; &lt;mj-button href=&quot;javascript:x&quot;&gt;click</p>'), out);
  assert.ok(out.includes('<p style="margin:0 0 12px">Run &lt;it&gt;</p>') && out.includes('<p style="margin:0 0 12px">Also</p>'), out);
  assert.ok(out.includes('<p style="margin:0 0 12px">Bad &lt;img&gt;</p>') && out.includes('North bed (beds/north.png)'), out);
  assert.ok(out.includes('<ol class="footnotes" style="margin:0;padding-left:24px;font-size:13px">\n<li>Note &amp; &lt;more&gt;</li>\n</ol>'), out);
  assert.ok(out.includes('<p style="margin:0 0 12px">bell ring</p>'), 'a control character and a lone surrogate, which XML cannot hold, left out');
});

test('a 2 MB doc of markup as words, headings, lists, code, actions and footnote markers is written in under 1 s of CPU, as well-formed XML', () => {
  const evil = '<mj-button href="javascript:x">y</mj-button> </mj-text> <script>z</script> & &amp; ]]> <!-- ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 450) {
    blocks.push(
      h((i % 6) + 1, `${evil}${i}`),
      p(t(`${evil.repeat(2)} w${i}[1]`), t(evil, link('javascript:x'))),
      { type: 'list', items: [[t(`${evil}${i}`)]] },
      { type: 'code', value: `${evil}${i}` },
      { type: 'action', label: evil, href: i % 2 ? 'https://example.com/a' : 'javascript:x' },
    );
  }
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toMjml(blocks));
  const n = (blocks.length - 1) / 5;
  const root = parseXml(out);
  assert.equal(named(root, 'script').length, 0, 'no element the words made');
  assert.equal(named(root, 'mj-button').length, Math.floor(n / 2), 'one button a safe action, none from the words');
  assert.equal(named(root, 'pre').length, n, 'one <pre> a code block');
  assert.ok(!/(?:href|src)="javascript/i.test(out), 'no unsafe address in an attribute');
  assert.equal(out.match(/w\d+\[1\]/g).length, n, 'each footnote marker kept as typed');
});

// A paragraph's words between <p> and </p>, and a code block's between <pre> and </pre>, as toMjml writes them.
const paraOf = (out) => out.match(/<p style="margin:0 0 12px">([\s\S]*?)<\/p>/)?.[1];
const preOf = (out) => out.match(/<pre style="[^"]*">([\s\S]*?)<\/pre>/)?.[1];

test('a line break in a paragraph is one <br/>: the spaces and tabs before it and the white space after it go, a run with no break stays', () => {
  assert.equal(paraOf(toMjml([p(t('a \t \n \u2028\n\tb'))])), 'a<br/>\nb');
  assert.equal(paraOf(toMjml([p(t('a\t \tb  \t'))])), 'a\t \tb');
  assert.equal(paraOf(toMjml([p(t('a \n b \t\n\n c'))])), 'a<br/>\nb<br/>\nc');
  assert.equal(preOf(toMjml([{ type: 'code', value: '\n x \n\n\n' }])), '\n x ');
  assert.equal(toMjml([{ type: 'code', value: '\n\n\n' }]), toMjml([]));
});

test('a paragraph holding a long run of spaces and tabs, with or without a line end after it, is written in linear time', () => {
  const run = ' \t'.repeat(60000);
  assert.equal(paraOf(underBudget(250, () => toMjml([p(t(`x${run}x`))]))), `x${run}x`);
  assert.equal(paraOf(underBudget(250, () => toMjml([p(t(`x${run}\n${run}y`))]))), 'x<br/>\ny');
});

test('code holding a long run of line ends is written in linear time, the ones at its end cut', () => {
  const run = '\n'.repeat(120000);
  assert.equal(preOf(underBudget(250, () => toMjml([{ type: 'code', value: `x${run}x${run}` }]))), `x${run}x`);
});

test('text holding a long run of marks is written in linear time, each mark a tag round its words and the spaces left outside', () => {
  const n = 80000;
  const blank = [p(t(' '.repeat(n), Array(n).fill('bold')))];
  assert.equal(underBudget(250, () => toMjml(blank)), toMjml([]), 'blank text in any number of marks writes nothing');
  const word = [p(t(`${' '.repeat(n)}x${' '.repeat(n)}`, Array.from({ length: n / 2 }, (_, i) => (i % 2 ? 'em' : 'bold'))))];
  assert.equal(paraOf(underBudget(250, () => toMjml(word))), `${'<strong><em>'.repeat(n / 4)}x${'</em></strong>'.repeat(n / 4)}`);
  assert.equal(paraOf(toMjml([p(t('a'), t(' b ', ['bold', 'italic', 'underline', 'strike']), t('c'))])), 'a <strong><em><u><s>b</s></u></em></strong> c');
});
