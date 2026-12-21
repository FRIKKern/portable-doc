import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { FORMATS } from '../cli/formats.js';
import { toDokuWiki } from './dokuwiki.js';
import { fromDokuWiki } from './index.js';
import { toDokuWiki as fromWriterFile } from './writers/dokuwiki.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const linked = (value, href) => t(value, { type: 'link', href });
const para = (...content) => ({ type: 'paragraph', content });

const DOC = {
  title: 'Field Guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Planting')] },
    para(t('bold', 'strong'), t(', '), t('lean', 'em'), t(', '), t('under', 'underline'), t(', '), t('soil()', 'code'), t(', '), t('weeds', 'strike'), t(', m'), t('2', 'sup'), t(' and H'), t('2', 'sub'), t('O in loam[1].')),
    para(linked('beds', 'https://example.com/beds'), t(', '), linked('trap', 'javascript:alert(1)'), t(' and '), linked('setup', './guide/setup.json#first-steps')),
    { type: 'heading', level: 3, content: [t('Rows')] },
    { type: 'image', src: 'img/beds.png', alt: 'Raised beds', width: 200 },
    { type: 'list', items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]] },
    { type: 'table', head: [[t('Crop')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea')], []]] },
    { type: 'code', lang: 'html', value: '<p>end with </code></p>' },
    { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds.')], slots: { body: [para(t('Fleece will do.'))] } },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Loam holds water.' }] },
  ],
};

test('a doc writes as DokuWiki: headings, every mark, links, an image, a nested list, a table, code holding </code>, a callout and a footnote', () => {
  assert.equal(
    toDokuWiki(DOC),
    [
      '====== Field Guide ======',
      '===== Planting =====',
      "**bold**, //lean//, __under__, ''%%soil()%%'', <del>weeds</del>, m<sup>2</sup> and H<sub>2</sub>O in loam((Loam holds water.)).",
      // A safe link, an unsafe one as its words, a doc in a subfolder as its page id from this page's namespace.
      '[[https://example.com/beds|beds]], trap and [[.:guide:setup#first-steps|setup]]',
      '==== Rows ====',
      '{{img:beds.png?200|Raised beds}}',
      '  * Dig\n    - Turn\n    - Rake\n  * Plant',
      // An empty cell holds a space: || would span the cell before it.
      '^ Crop ^ Rows ^\n| Bean | 4 |\n| Pea |  |',
      // Code holding </code> is a <file>, so it cannot close early.
      '<file html>\n<p>end with </code></p>\n</file>',
      '**Warning — Frost**',
      '> Cover the beds.\n> Fleece will do.',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format dokuwiki and MCP render run it from its writer file.
  assert.equal(FORMATS.find((f) => f.name === 'dokuwiki').write(DOC), toDokuWiki(DOC));
  // Its writer file re-exports it: the registry finds the export there, as the package root has none.
  assert.equal(fromWriterFile, toDokuWiki);
  assert.equal(toDokuWiki(DOC), toDokuWiki(structuredClone(DOC)));
});

test('a terminal is a <file>, a note no marker names is a line in place, and a heading is its words as DokuWiki shows them', () => {
  const out = toDokuWiki([
    { type: 'terminal', title: 'Run', children: [{ type: 'code', value: 'npm test' }] },
    { type: 'heading', level: 6, content: [t('Deep ~~NOTOC~~')] },
    { type: 'footnote', notes: [{ text: 'Not named.' }] },
  ]);
  assert.equal(out, '**Run**\n\n<file>\nnpm test\n</file>\n\n== Deep ~~NOTOC~~ ==\n\n1. Not named.\n');
});

// Doc text with the markup outside %% %% and <nowiki> runs: what DokuWiki would read as markup.
const live = (s) => s.replace(/<nowiki>[\s\S]*?<\/nowiki>|%%[\s\S]*?%%/g, ' ');

test('doc text DokuWiki reads as markup is wrapped in %% %%, so it embeds no HTML, PHP or macro', () => {
  const words = 'a <php>echo 1;</php> ~~NOTOC~~ **b** //c// __d__ \'\'e\'\' %% f [[x]] {{y}} ((z)) <html>q</html> <del>g</del> \\\\ h';
  const out = toDokuWiki([para(t(words)), para(t('> quote\n^ head\n| cell\n== title ==\n----\n  code'))]);
  for (const mark of ['<php', '<html', '~~', '**', '//', '__', "''", '[[', '{{', '((', '<del', '\\\\']) assert.ok(!live(out).includes(mark), `${mark} outside %% %%:\n${out}`);
  assert.match(out, /%%<%%php>/);
  assert.match(out, /%%~~%%NOTOC%%~~%%/);
  assert.match(out, /<nowiki>%%<\/nowiki>/);
  // Markup split over two text nodes (< then php>, ~ then ~NOTOC~~, ( then (z))) is wrapped where it ends.
  const split = toDokuWiki([para(t('<'), t('php>x '), t('~'), t('~NOTOC~'), t('~'), t(' ('), t('(z))'))]);
  assert.equal(split, '%%<%%php>x %%~%%~NOTOC%%~%%%%~%% %%(%%(z%%))%%\n');
  for (const mark of ['<php', '~~', '((']) assert.ok(!live(split).includes(mark), `${mark} outside %% %%:\n${split}`);
  // No line opens a quote, a table row, a heading, a rule or code.
  assert.deepEqual(out.split('\n').filter((l) => /^(?:>|\^|\||={2,}|-{4,}| {2})/.test(l)), []);
  // In a cell, | and ^ split no cell and ::: spans none.
  assert.equal(toDokuWiki([{ type: 'table', rows: [[[t('a | b ^ c')], [t(':::')]]] }]), '| a %%|%% b %%^%% c | %%:::%% |\n');
  // An unsafe address is never written.
  const unsafe = toDokuWiki([para(linked('x', 'javascript:alert(1)')), { type: 'image', src: 'javascript:alert(2)', alt: 'y' }, { type: 'image', src: '//evil.example/x.png', alt: 'z' }]);
  assert.ok(!/javascript|evil/.test(unsafe), unsafe);
});

test("a mark holding any mark's markup reads back as written: its closer in %% %% or <nowiki> never ends it", () => {
  const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
  for (const mark of ['strong', 'em', 'underline', 'strike', 'sup', 'sub', 'code']) {
    for (const value of ['a**b', 'a//b', 'a__b', "a''b", 'a</del>b', 'a</sup>b', 'a</sub>b', 'a%%b', 'a</nowiki>b', '**//__', "a''%%b", 'a%%</nowiki>**b']) {
      const out = toDokuWiki([para(t('x '), t(value, mark), t(' y'))]);
      const content = fromDokuWiki(out).doc.blocks[0].content;
      assert.equal(content.length, 3, `${mark} ${value}: ${out}`);
      const [, read] = content;
      assert.equal(mark === 'sup' || mark === 'sub' ? read.marks?.[0] : read.type, mark, `${mark} ${value}: ${out}`);
      assert.equal(plain([read]), value, `${mark} ${value}: ${out}`);
    }
  }
  // The bug as first seen: bold holding ** is **a%%**%%b**.
  assert.equal(toDokuWiki([para(t('a**b', 'strong'))]), '**a%%**%%b**\n');
  assert.deepEqual(fromDokuWiki('**a%%**%%b**').doc.blocks[0].content, [{ type: 'strong', children: [t('a**b')] }]);
});

test('a hostile doc of every markup run, 2,000 blocks, writes in under 1 s', () => {
  const run = '**//__\'\'[[{{((~~<php>%%</nowiki>^|\\\\ ';
  const blocks = Array.from({ length: 2000 }, (_, i) => (i % 3 ? para(t(run.repeat(20)), linked(run, `https://example.com/${i}`)) : { type: 'table', rows: [[[t(run)], [t(':::')]]] }));
  const out = underBudget(1000, () => toDokuWiki(blocks));
  assert.ok(!live(out.replace(/\[\[https:\/\/example\.com\/\d+\|[^\]]*\]\]/g, '')).includes('<php'));
});

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const stringsOf = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(stringsOf) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => (k === 'type' ? [] : stringsOf(v))) : []);

test('the DokuWiki import reads every shared case back with each word of it the writer wrote', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 390, `${cases.length} cases`);
  const lost = [];
  for (const { name, blocks, input } of cases) {
    const doc = input ?? blocks;
    const out = toDokuWiki(doc);
    const own = new Set(wordsIn(stringsOf(doc).join(' ')));
    // The words of the text, not of a tag this writer wrote round it.
    const written = wordsIn(out.replace(/<\/?(?:code|file|del|sup|sub|nowiki)\b[^>]*>/g, ' ')).filter((w) => own.has(w));
    const back = fromDokuWiki(out).doc;
    const read = new Set(wordsIn(stringsOf(back).join(' ')));
    const missing = [...new Set(written)].filter((w) => !read.has(w));
    if (missing.length) lost.push(`${name}: ${missing.slice(0, 5).join(' ')}`);
  }
  assert.deepEqual(lost, []);
});

test('a web address the writer leaves as written reads back as a link, in a mark or before markup', () => {
  const back = (...content) => fromDokuWiki(toDokuWiki([para(...content)])).doc.blocks[0].content;
  const url = (href) => ({ type: 'link', href, children: [t(href)] });
  assert.deepEqual(back(t('see https://a.b/c', 'em')), [{ type: 'em', children: [t('see '), url('https://a.b/c')] }]);
  assert.deepEqual(back(t('https://a.b/c', 'em')), [{ type: 'em', children: [url('https://a.b/c')] }]);
  assert.deepEqual(back(t('see http://x.y/a**b')), [t('see '), url('http://x.y/a'), t('**b')]);
  assert.deepEqual(back(t('see http://x.y/a%%b')), [t('see '), url('http://x.y/a'), t('%%b')]);
  assert.deepEqual(back(t('at http://x.y/.')), [t('at '), url('http://x.y/'), t('.')]);
});

test('code, a displayed equation, a diff or a code tab holding a long run of line ends is written in linear time', () => {
  const blank = '\n'.repeat(100_000);
  const ends = '\n'.repeat(50_000);
  // /\n+$/ tried every line end of the run in the middle, a square: seconds for this, where a walk takes a millisecond.
  const out = underBudget(250, () =>
    toDokuWiki([
      { type: 'code', lang: 'py', value: `a${blank}b` },
      { type: 'code', value: `${ends}c${blank}d${ends}` },
      { type: 'terminal', children: [{ type: 'code', lang: 'sh', value: `$ e${blank}f\n` }] },
      { type: 'equation', display: true, tex: `x${blank}y` },
      { type: 'diff', diff: `-g${blank}+h` },
      { type: 'code-tabs', tabs: [{ label: 'One', code: `i${blank}j${ends}`, language: 'js' }] },
    ]),
  );
  assert.equal(
    out,
    [
      `<code py>\na${blank}b\n</code>`,
      `<code>\nc${blank}d\n</code>`,
      `<file sh>\n$ e${blank}f\n</file>`,
      `<code>\nx${blank}y\n</code>`,
      `<code diff>\n-g${blank}+h\n</code>`,
      `**One**\n\n<code js>\ni${blank}j\n</code>\n`,
    ].join('\n\n'),
  );
  // Line ends only, or none: as before, nothing, and the ends kept off a lone line.
  assert.equal(toDokuWiki([{ type: 'code', value: '\n\n\n' }]), '');
  assert.equal(toDokuWiki([{ type: 'code', value: '\r\n\r\n' }]), '');
  assert.equal(toDokuWiki([{ type: 'code', value: '\na\r\n\n' }]), '<code>\na\r\n</code>\n');
  assert.equal(toDokuWiki([{ type: 'code', value: ' a \n' }]), '<code>\n a \n</code>\n');
});

test('a link to a long run of ../ is read for its page id in linear time', () => {
  const up = '../'.repeat(30_000);
  // The path parts could take each ../ too, so a run that is no doc link was tried at every split of it, a square.
  const out = underBudget(250, () => toDokuWiki([para(linked('lost', `${up}x`), t(' and '), linked('home', `${up}ns/page.json#top`))]));
  assert.equal(out, `lost and [[${'..:'.repeat(30_000)}ns:page#top|home]]\n`);
  assert.equal(toDokuWiki([para(linked('up', './../../a/b.json'))]), '[[..:..:a:b|up]]\n');
  assert.equal(toDokuWiki([para(linked('dots', '.../a.json'))]), '[[.:...:a|dots]]\n');
});

test('link words or an image alt that end in ] or } read back whole, and the words after stay out of them', () => {
  const doc = [
    para(linked('a]', 'https://example.com/a'), t(' next')),
    para(linked('see [1]', './ref.json'), t(' then')),
    { type: 'image', src: 'img/a.png', alt: 'set {a}' },
  ];
  const out = toDokuWiki(doc);
  assert.equal(out, '[[https://example.com/a|a] ]] next\n\n[[ref|see [1] ]] then\n\n{{img:a.png|set {a} }}\n');
  assert.deepEqual(fromDokuWiki(out, undefined, { page: '' }).doc.blocks, [
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/a', children: [t('a]')] }, t(' next')] },
    { type: 'paragraph', content: [{ type: 'link', href: './ref.json', children: [t('see [1]')] }, t(' then')] },
    { type: 'image', src: './img/a.png', alt: 'set {a}' },
  ]);
  // A ] inside the words, or none at the end, is written as before.
  assert.equal(toDokuWiki([para(linked('a] b', 'https://example.com/a'))]), '[[https://example.com/a|a] b]]\n');
});
