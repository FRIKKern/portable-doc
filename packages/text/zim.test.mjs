import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { FORMATS } from '../cli/formats.js';
import { toZim } from './zim.js';
import { fromZim } from './zim-import.js';
import { toZim as fromWriterFile } from './writers/zim.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const linked = (value, href) => t(value, { type: 'link', href });
const para = (...content) => ({ type: 'paragraph', content });
const HEAD = 'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6';

const DOC = {
  title: 'Field Guide',
  meta: { date: '2026-03-01T09:30:00+01:00' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Planting')] },
    para(t('bold', 'strong'), t(', '), t('lean', 'em'), t(', '), t('bright', 'highlight'), t(', '), t('soil()', 'code'), t(', '), t('weeds', 'strike'), t(', m'), t('2', 'sup'), t(' and H'), t('2', 'sub'), t('O in loam[1].')),
    para(linked('beds', 'https://example.com/beds'), t(', '), linked('trap', 'javascript:alert(1)'), t(' and '), linked('setup', './guide/setup.json#first-steps')),
    { type: 'heading', level: 3, content: [t('Rows')] },
    { type: 'image', src: 'img/beds.png', alt: 'Raised beds', width: 200 },
    { type: 'list', items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]] },
    { type: 'list', task: true, items: [{ content: [t('Sow')], checked: true }, { content: [t('Water')], checked: false }] },
    { type: 'table', head: [[t('Crop')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea | vine')], []]] },
    { type: 'code', value: 'dig(2)\nrake()' },
    { type: 'code', lang: 'python', value: 'print("hi")' },
    { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds.')], slots: { body: [para(t('Fleece will do.'))] } },
    { type: 'footnote', notes: [{ text: 'Loam holds water.' }] },
    para(t('The end.')),
  ],
};

test('a doc writes as a Zim page: the header, three heading levels, every mark, links, an image, lists, a checklist, code, a table, a callout and the footnotes at the end', () => {
  assert.equal(
    toZim(DOC),
    [
      `${HEAD}\nCreation-Date: 2026-03-01T09:30:00+01:00`,
      '====== Field Guide ======',
      '===== Planting =====',
      "**bold**, //lean//, __bright__, ''soil()'', ~~weeds~~, m^{2} and H_{2}O in loam[1].",
      // A safe link, an unsafe one as its words, a doc in a subfolder as its page, its parts joined by :.
      '[[https://example.com/beds|beds]], trap and [[guide:setup#first-steps|setup]]',
      '==== Rows ====',
      '{{./img/beds.png?width=200}}',
      '* Dig\n\t1. Turn\n\t2. Rake\n* Plant',
      '[*] Sow\n[ ] Water',
      // An empty cell holds a space; a | in a cell's text is \|.
      '|Crop|Rows|\n|---|---|\n|Bean|4|\n|Pea \\| vine| |',
      "'''\ndig(2)\nrake()\n'''",
      '{{{code: lang="python"\nprint("hi")\n}}}',
      '**Warning — Frost**',
      'Cover the beds.',
      'Fleece will do.',
      'The end.',
      '1. Loam holds water.',
    ].join('\n\n') + '\n',
  );
  // render --format zim and MCP render run it from its writer file.
  assert.equal(FORMATS.find((f) => f.name === 'zim').write(DOC), toZim(DOC));
  // Its writer file re-exports it: the registry finds the export there, as the package root has none.
  assert.equal(fromWriterFile, toZim);
  // Two runs give the same bytes, and the doc is not changed.
  const before = structuredClone(DOC);
  assert.equal(toZim(DOC), toZim(structuredClone(DOC)));
  assert.deepEqual(DOC, before);
});

test('the Zim import reads the page back: headings, marks, links, the image, lists, code and the date', () => {
  const { doc } = fromZim(toZim(DOC));
  assert.equal(doc.title, 'Field Guide');
  assert.equal(doc.meta.date, '2026-03-01T09:30:00+01:00');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => b.level), [2, 3]);
  const [marks, links] = doc.blocks.filter((b) => b.type === 'paragraph');
  assert.deepEqual(marks.content.map((n) => n.type), ['strong', 'text', 'em', 'text', 'text', 'text', 'code', 'text', 'strike', 'text', 'text', 'text', 'text', 'text']);
  assert.deepEqual(links.content.filter((n) => n.type === 'link').map((n) => n.href), ['https://example.com/beds', './guide/setup.json#first-steps']);
  assert.deepEqual(doc.blocks.find((b) => b.type === 'image'), { type: 'image', src: './img/beds.png', width: 200 });
  assert.equal(doc.blocks.find((b) => b.task).items.map((i) => i.checked).join(), 'true,false');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'code').map((b) => [b.value, b.lang]), [['dig(2)\nrake()', undefined], ['print("hi")', 'python']]);
  // A doc with no meta.date gets no Creation-Date: no clock is read.
  assert.equal(toZim([para(t('x'))]), `${HEAD}\n\nx\n`);
  // body: true is the page without its header, what the writer registry reads the doc's words in.
  assert.equal(toZim([para(t('x'))], { body: true }), 'x\n');
  assert.equal(toZim(DOC), `${HEAD}\nCreation-Date: 2026-03-01T09:30:00+01:00\n\n${toZim(DOC, { body: true })}`);
});

// The doc's text as the import reads it back: text and verbatim runs, the zero-width spaces out.
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : `<${n.type}>`)).join('').replaceAll('​', '');

test('doc text Zim reads as markup stays text: ** and @tag, links, images, marks and line starts', () => {
  const words = "**not bold** and @tag, //x// [[y]] {{z}} __u__ ~~s~~ it''s x^{2} a_{1} https://example.com/a//b";
  const lines = '= h =\n* item\n1. one\na. two\n[ ] box\n{{{code:';
  const out = toZim([para(t(words)), para(t(lines)), para(t('a*'), t('*b'), t('['), t('[c]]'))]);
  const back = fromZim(out).doc.blocks;
  assert.deepEqual(back.map((b) => b.type), ['paragraph', 'paragraph', 'paragraph']);
  assert.equal(plain(back[0].content), words);
  assert.equal(plain(back[1].content), lines);
  // Marks split over two text nodes (a* then *b) are parted, so they pair with nothing.
  assert.equal(plain(back[2].content), 'a**b[[c]]');
  assert.equal(fromZim(out).doc.meta, undefined, 'no @tag read');
  // The heading reads only its own words; a heading's words holding = stay its words.
  assert.equal(fromZim(toZim([{ type: 'heading', level: 2, content: [t('a = **b**')] }])).doc.blocks[0].content.map((n) => n.value).join(''), 'a = **b**');
  // An unsafe address is never written, and a link or image outside the doc's folder is its words.
  const unsafe = toZim([
    para(linked('x', 'javascript:alert(1)'), t(' '), linked('up', '../secret.json'), t(' '), linked('root', '/etc/passwd')),
    { type: 'image', src: 'javascript:alert(2)', alt: 'y' },
    { type: 'image', src: '//evil.example/x.png', alt: 'z' },
    { type: 'image', src: '../../x.png', alt: 'w' },
  ]);
  assert.equal(unsafe, `${HEAD}\n\nx up root\n\ny\n\nz\n\nw\n`);
  // Code holding a ''' line is a {{{code: object, so it cannot close early.
  assert.equal(toZim([{ type: 'code', value: "a\n'''\nb" }]), `${HEAD}\n\n{{{code:\na\n'''\nb\n}}}\n`);
});

test("a mark's own closer in its words, kept in ''verbatim'', is parted, so the mark reads back over all of them", () => {
  // Zim ends a mark at the next closer, one inside ''verbatim'' too: bold a**b was **a''**''b**, read as bold a''.
  // The pair is parted by a zero-width space, which fromZim keeps, as it keeps the one in a parted ''; so the words
  // are compared with it taken out (plain does that), while the marks and the code node are checked as read.
  const back = (doc) => fromZim(toZim(doc, { body: true })).doc.blocks[0].content;
  const types = (nodes) => nodes.map((n) => n.type);
  for (const [mark, words] of [['strong', 'a**b'], ['em', 'a//b'], ['strike', 'a~~b'], ['strong', 'a***b c**']]) {
    // As a mark on the text, and as a node around it.
    for (const doc of [[para(t(words, mark))], [para({ type: mark, children: [t(words)] })]]) {
      const read = back(doc);
      assert.deepEqual(types(read), [mark], `${mark} ${words}: ${JSON.stringify(read)}`);
      assert.equal(plain(read[0].children), words);
    }
  }
  // Highlight is a mark on text in Zim, not a node: one highlighted run of the same words.
  const hi = back([para(t('a__b', 'highlight'))]);
  assert.deepEqual(hi.map((n) => [n.type, n.value.replaceAll('\u200b', ''), n.marks]), [['text', 'a__b', ['highlight']]]);
  // Bold and italic both: the inner closer and the outer one are parted, and both marks stay.
  for (const words of ['a**b', 'a//b']) {
    const read = back([para(t(words, 'strong', 'em'))]);
    assert.deepEqual(types(read), ['strong'], `${words}: ${JSON.stringify(read)}`);
    assert.deepEqual(types(read[0].children), ['em']);
    assert.equal(plain(read[0].children[0].children), words);
  }
  // Code inside bold holding ** is parted too, and stays a code node inside the bold.
  const code = back([para(t('a**b', 'code', 'strong'))]);
  assert.deepEqual(types(code), ['strong'], JSON.stringify(code));
  assert.deepEqual(types(code[0].children), ['code']);
  assert.equal(code[0].children[0].value.replaceAll('\u200b', ''), 'a**b');
  // The // of a web address ends no italic, so it is left whole: italic code https://example.com reads back as written.
  for (const doc of [[para(t('https://example.com', 'code', 'em'))], [para({ type: 'em', children: [t('see https://example.com/a', 'code')] })]]) {
    const read = back(doc);
    assert.deepEqual(types(read), ['em'], JSON.stringify(read));
    assert.deepEqual(types(read[0].children), ['code']);
    assert.ok(!read[0].children[0].value.includes('\u200b'), JSON.stringify(read));
  }
  assert.deepEqual(back([para(t('https://example.com', 'code', 'em'))])[0].children[0].value, 'https://example.com');
  // A // after a : that is no address's is still parted: italic code a://b reads back as one italic run.
  const colon = back([para(t('a://b', 'code', 'em'))]);
  assert.deepEqual(types(colon), ['em'], JSON.stringify(colon));
  assert.equal(colon[0].children[0].value.replaceAll('\u200b', ''), 'a://b');
  // Outside a mark, and inside one whose closer the words do not hold, they are written as before.
  assert.equal(toZim([para(t('a**b'))], { body: true }), "a''**''b\n");
  assert.equal(toZim([para(t('a**b', 'em'))], { body: true }), "//a''**''b//\n");
  assert.equal(toZim([para(t('https://example.com', 'code', 'em'))], { body: true }), "//''https://example.com''//\n");
});

test('a long run of mark closers inside bold italic writes in linear time and reads back as its words', () => {
  const words = `a${'**//~~__'.repeat(12_500)}b`;
  const out = underBudget(500, () => toZim([para(t(words, 'strong', 'em', 'strike'))], { body: true }));
  const read = fromZim(out).doc.blocks[0].content;
  assert.equal(read.length, 1);
  const flat = (nodes) => nodes.map((n) => (n.children ? flat(n.children) : n.value)).join('').replaceAll('\u200b', '');
  assert.equal(flat(read), words);
});

test('a hostile doc of every markup run, 2,000 blocks, writes in under 1 s', () => {
  const run = "**//__''~~[[{{^{_{@x = * 1. [ ] |\\ ";
  const blocks = Array.from({ length: 2000 }, (_, i) => (i % 3 ? para(t(run.repeat(20)), linked(run, `https://example.com/${i}`)) : { type: 'table', rows: [[[t(run)], [t('|')]]] }));
  const out = underBudget(1000, () => toZim(blocks));
  const back = fromZim(out).doc.blocks;
  assert.ok(back.every((b) => b.type === 'paragraph'));
  assert.ok(!back.some((b) => b.content.some((n) => n.type === 'strong' || n.type === 'em' || n.type === 'tag' || n.type === 'file')));
});

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const stringsOf = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(stringsOf) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => (k === 'type' ? [] : stringsOf(v))) : []);

test('the Zim import reads every shared case back with each word of it the writer wrote', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 390, `${cases.length} cases`);
  const lost = [];
  for (const { name, blocks, input } of cases) {
    const doc = input ?? blocks;
    const out = toZim(doc);
    const own = new Set(wordsIn(stringsOf(doc).join(' ')));
    // The words of the text, not of the header or of a code object's lang="…" this writer wrote round it.
    const written = wordsIn(out.replace(/^Content-Type: .*\nWiki-Format: .*\n/, '').replace(/^\{\{\{code:.*$/gm, ' ')).filter((w) => own.has(w));
    const back = fromZim(out).doc;
    const read = new Set(wordsIn(stringsOf(back).join(' ')));
    const missing = [...new Set(written)].filter((w) => !read.has(w));
    if (missing.length) lost.push(`${name}: ${missing.slice(0, 5).join(' ')}`);
  }
  assert.deepEqual(lost, []);
});

test('code, a displayed equation, a diff or a code tab holding a long run of line ends writes in linear time', () => {
  // /\n+$/ tried each newline of a run as a start: a run inside the code, not at its end, took time squared.
  const run = '\n'.repeat(50_000);
  const page = (s) => `${HEAD}\n\n${s}\n`;
  assert.equal(underBudget(250, () => toZim([{ type: 'code', value: `a${run}b` }])), page(`'''\na${run}b\n'''`));
  // The line ends at the close are still dropped, and those at the open.
  assert.equal(underBudget(250, () => toZim([{ type: 'code', lang: 'python', value: `${run}a${run}b${run}` }])), page(`{{{code: lang="python"\na${run}b\n}}}`));
  assert.equal(underBudget(250, () => toZim([{ type: 'equation', display: true, tex: `x${run}y` }])), page(`'''\nx${run}y\n'''`));
  assert.equal(underBudget(250, () => toZim([{ type: 'diff', diff: `-a${run}+b` }])), page(`{{{code: lang="diff"\n-a${run}+b\n}}}`));
  assert.equal(underBudget(250, () => toZim([{ type: 'code-tabs', tabs: [{ label: 'A', language: 'js', value: `a()${run}b()${run}` }] }])), page(`**A**\n\n{{{code: lang="js"\na()${run}b()\n}}}`));
  // Code of line ends alone, or of \r\n, U+2028 and U+2029 at its close: only \n is dropped, as before.
  assert.equal(toZim([{ type: 'code', value: run }]), `${HEAD}\n\n`);
  assert.equal(toZim([{ type: 'code', value: '\n' }]), `${HEAD}\n\n`);
  assert.equal(toZim([{ type: 'code', value: 'a\r\n  \n\n' }]), page("'''\na\r\n  \n'''"));
});
