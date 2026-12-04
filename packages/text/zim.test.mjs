import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { FORMATS } from '../cli/formats.js';
import { fromZim } from './zim-import.js';
import { toZim } from './zim.js';
import { toZim as fromWriterFile } from './writers/zim.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const linked = (value, href) => t(value, { type: 'link', href });
const para = (...content) => ({ type: 'paragraph', content });
const ZWSP = String.fromCharCode(0x200b);

const DOC = {
  title: 'Field Guide',
  meta: { date: '2026-03-01' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Planting')] },
    para(t('bold', 'strong'), t(', '), t('lean', 'em'), t(', '), t('lit', 'highlight'), t(', '), t('soil()', 'code'), t(', '), t('weeds', 'strike'), t(', m'), t('2', 'sup'), t(' and loam[1].')),
    para(linked('beds', 'https://example.com/beds'), t(', '), linked('trap', 'javascript:alert(1)'), t(' and '), linked('setup', './guide/setup.json#first-steps')),
    { type: 'heading', level: 3, content: [t('Rows')] },
    { type: 'image', src: 'img/beds.png', alt: 'Raised beds', width: 200 },
    { type: 'list', items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]] },
    { type: 'list', task: true, items: [{ content: [t('Water')], checked: true }, { content: [t('Weed')], checked: false }] },
    { type: 'code', lang: 'python', value: "print('hi')" },
    { type: 'table', head: [[t('Crop')], [t('Rows')]], rows: [[[t('Bean')], [t('4 | 5')]], [[t('Pea')], []]] },
    { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds.')], slots: { body: [para(t('Fleece will do.'))] } },
    { type: 'footnote', notes: [{ text: 'Loam holds water.' }] },
  ],
};

test('a doc writes as a Zim page: the header, three heading levels, every mark, links, an image, lists, code, a table, a callout and its notes', () => {
  const out = toZim(DOC);
  assert.equal(
    out,
    [
      'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\nCreation-Date: 2026-03-01',
      '====== Field Guide ======',
      '===== Planting =====',
      "**bold**, //lean//, __lit__, ''soil()'', ~~weeds~~, m^{2} and loam[1].",
      // A safe link, an unsafe one as its words, a doc in a subfolder as its page path.
      '[[https://example.com/beds|beds]], trap and [[guide:setup#first-steps|setup]]',
      '==== Rows ====',
      '{{./img/beds.png?width=200}}',
      '* Dig\n\t1. Turn\n\t2. Rake\n* Plant',
      '[*] Water\n[ ] Weed',
      '{{{code: lang="python"\nprint(\'hi\')\n}}}',
      '| Crop | Rows |\n|---|---|\n| Bean | 4 \\| 5 |\n| Pea |  |',
      '**Warning — Frost**',
      'Cover the beds.',
      'Fleece will do.',
      '1. Loam holds water.',
    ].join('\n\n') + '\n',
  );
  // render --format zim and MCP render run it from its writer file, which re-exports it for the registry.
  assert.equal(FORMATS.find((f) => f.name === 'zim').write(DOC), out);
  assert.equal(fromWriterFile, toZim);
  // No clock: two runs give the same bytes, and a doc with no meta.date has no Creation-Date.
  assert.equal(toZim(structuredClone(DOC)), out);
  assert.ok(!toZim({ blocks: DOC.blocks }).includes('Creation-Date'));
  assert.equal(toZim([]), 'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\n');
  // The Zim import reads it back: title, date, headings, marks, links, image, lists and code.
  const { doc } = fromZim(out);
  assert.equal(doc.title, 'Field Guide');
  assert.equal(doc.meta.date, '2026-03-01');
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => b.level), [2, 3]);
  assert.deepEqual(doc.blocks[1].content.slice(0, 5).map((n) => n.type), ['strong', 'text', 'em', 'text', 'text']);
  assert.deepEqual(doc.blocks[2].content.filter((n) => n.type === 'link').map((n) => n.href), ['https://example.com/beds', './guide/setup.json#first-steps']);
  assert.deepEqual(doc.blocks.find((b) => b.type === 'image'), { type: 'image', src: './img/beds.png', width: 200 });
  assert.deepEqual(doc.blocks.find((b) => b.type === 'list' && b.task).items.map((i) => i.checked), [true, false]);
  assert.deepEqual(doc.blocks.find((b) => b.type === 'code'), { type: 'code', value: "print('hi')", lang: 'python' });
  // With no language, code is a ''' block.
  assert.equal(toZim([{ type: 'code', value: 'a\n}}}' }]).split('\n\n')[1], "'''\na\n}}}\n'''\n");
});

/** Every inline node of a doc the import read, by type. */
const nodes = (x, out = []) => (Array.isArray(x) ? x.forEach((y) => nodes(y, out)) : x && typeof x === 'object' && (x.type && out.push(x), Object.values(x).forEach((y) => nodes(y, out))), out);

test('doc text Zim reads as markup stays text: no mark, tag, link or image comes back that the doc did not hold', () => {
  const words = "a **b** //c// __d__ ~~e~~ ''f'' [[x]] {{y.png}} ^{z} _{w} @tag x@y.z";
  const out = toZim([para(t(words)), para(t('= not a heading\n* not an item\n1. nor this\n[ ] nor a box')), para(t('*'), t('*split*'), t('*'))]);
  assert.match(out, /''@''tag/);
  assert.ok(out.includes(`*${ZWSP}*b*${ZWSP}*`), out);
  assert.match(out, /^''='' not a heading\n''\*'' not an item\n''1\.'' nor this\n''\[ \]'' nor a box$/m);
  const back = fromZim(out).doc;
  const types = new Set(nodes(back.blocks).map((n) => n.type));
  for (const type of ['strong', 'em', 'strike', 'link', 'tag', 'image', 'heading', 'list']) assert.ok(!types.has(type), `${type} read back:\n${out}`);
  assert.ok(!nodes(back.blocks).some((n) => n.marks), 'no highlight, sup or sub');
  assert.equal(back.meta?.tags, undefined);
  assert.equal(back.blocks[0].content.map((n) => n.value).join('').replaceAll(ZWSP, ''), words);
  // An unsafe address is never written, nor a path outside the doc's folder as an image.
  const unsafe = toZim([para(linked('x', 'javascript:alert(1)')), { type: 'image', src: 'javascript:alert(2)', alt: 'y' }, { type: 'image', src: '//evil.example/x.png', alt: 'z' }, { type: 'image', src: '../up.png', alt: 'u' }]);
  assert.ok(!/javascript|evil|\{\{/.test(unsafe), unsafe);
});

test('a hostile doc of every markup run, 2,000 blocks, writes in under 1 s and reads back with no tag', () => {
  const run = "**//__~~''[[{{^{_{@x = * 1. [ ] |";
  const blocks = Array.from({ length: 2000 }, (_, i) => (i % 3 ? para(t(run.repeat(20)), linked(run, `https://example.com/${i}`)) : { type: 'table', rows: [[[t(run)], [t('*')]]] }));
  const out = underBudget(1000, () => toZim(blocks));
  assert.equal(fromZim(out).doc.meta?.tags, undefined);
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
    // The words of the doc, not of the header this writer wrote.
    const written = wordsIn(out.slice(out.indexOf('\n\n'))).filter((w) => own.has(w));
    const read = new Set(wordsIn(stringsOf(fromZim(out).doc).join(' ')));
    const missing = [...new Set(written)].filter((w) => !read.has(w));
    if (missing.length) lost.push(`${name}: ${missing.slice(0, 5).join(' ')}`);
  }
  assert.deepEqual(lost, []);
});
