// SPDX-License-Identifier: Apache-2.0
// toZim writes a doc as a Zim desktop wiki page (zim.js): the header, headings, every mark, links, an image, lists,
// a checklist, code, a table, a callout and footnotes in Zim's markup; doc text Zim reads as markup stays text; no
// unsafe address is written; the Zim import reads every shared case back with its words; and a hostile doc writes
// in under 1 s, the same bytes each run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { FORMATS } from '../cli/formats.js';
import { toZim } from './zim.js';
import { fromZim } from './zim-import.js';
import { toZim as fromWriterFile, writer } from './writers/zim.js';

const J = '\u2060';
const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const linked = (value, href) => t(value, { type: 'link', href });
const para = (...content) => ({ type: 'paragraph', content });

const DOC = {
  title: 'Field Guide',
  meta: { date: '2024-01-05T10:00:00+01:00' },
  blocks: [
    { type: 'heading', level: 2, content: [t('Planting')] },
    para(t('bold', 'strong'), t(', '), t('lean', 'em'), t(', '), t('glow', 'highlight'), t(', '), t('weeds', 'strike'), t(', '), t('soil()', 'code'), t(', m'), t('2', 'sup'), t(' and H'), t('2', 'sub'), t('O in loam[1].')),
    para(linked('beds', 'https://example.com/beds'), t(', '), linked('trap', 'javascript:alert(1)'), t(' and '), linked('setup', './guide/setup.json#first-steps')),
    { type: 'heading', level: 3, content: [t('Rows')] },
    { type: 'image', src: 'img/beds.png', alt: 'Raised beds', width: 200 },
    { type: 'list', items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Turn')], [t('Rake')]] }] }, [t('Plant')]] },
    { type: 'list', task: true, items: [{ content: [t('Sow')], checked: true }, { content: [t('Weed')], checked: false }] },
    { type: 'code', value: 'dig(2)\nrake()' },
    { type: 'table', head: [[t('Crop')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea | vine')], []]] },
    { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds.')], slots: { body: [para(t('Fleece will do.'))] } },
    { type: 'footnote', notes: [{ text: 'Loam holds water.' }] },
  ],
};

test('a doc writes as a Zim page: the header, three heading levels, every mark, links, an image, lists, a checklist, code, a table, a callout and footnotes', () => {
  assert.equal(
    toZim(DOC),
    [
      'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\nCreation-Date: 2024-01-05T10:00:00+01:00',
      '====== Field Guide ======',
      '===== Planting =====',
      "**bold**, //lean//, __glow__, ~~weeds~~, ''soil()'', m^{2} and H_{2}O in loam[1].",
      // A safe link, an unsafe one as its words, a doc in a subfolder as its page name, its parts joined with :.
      '[[https://example.com/beds|beds]], trap and [[guide:setup#first-steps|setup]]',
      '==== Rows ====',
      '{{./img/beds.png?width=200}}',
      '* Dig\n\t1. Turn\n\t2. Rake\n* Plant',
      '[*] Sow\n[ ] Weed',
      "'''\ndig(2)\nrake()\n'''",
      '| Crop | Rows |\n|---|---|\n| Bean | 4 |\n| Pea \\| vine |  |',
      '**Warning — Frost**',
      'Cover the beds.',
      'Fleece will do.',
      '1. Loam holds water.',
    ].join('\n\n') + '\n',
  );
  // render --format zim and MCP render run it from its writer file.
  const row = FORMATS.find((f) => f.name === 'zim');
  assert.equal(row.mcp, true);
  assert.equal(row.write(DOC), toZim(DOC));
  // Its writer file re-exports it: the registry finds the export there, as the package root has none.
  assert.equal(fromWriterFile, toZim);
  // Two runs give identical bytes, with no clock: no meta.date, no Creation-Date.
  assert.equal(toZim(DOC), toZim(structuredClone(DOC)));
  assert.equal(toZim({ blocks: [para(t('Hi'))] }), 'Content-Type: text/x-zim-wiki\nWiki-Format: zim 0.6\n\nHi\n');
  // The registry's writer gives the page's text alone: the header's words are the file's, not the doc's.
  assert.equal(writer.registry[0].write([para(t('Hi'))]).output, 'Hi\n');
});

test('the Zim import reads the page back: its title, date, headings, marks, links, image, lists, checklist and code', () => {
  const { doc } = fromZim(toZim(DOC));
  assert.equal(doc.title, 'Field Guide');
  assert.equal(doc.meta.date, '2024-01-05T10:00:00+01:00');
  assert.deepEqual(doc.blocks.slice(0, 4).map((b) => b.type), ['heading', 'paragraph', 'paragraph', 'heading']);
  assert.deepEqual(doc.blocks[2].content.filter((n) => n.type === 'link').map((n) => n.href), ['https://example.com/beds', './guide/setup.json#first-steps']);
  assert.deepEqual(doc.blocks[4], { type: 'image', src: './img/beds.png', width: 200 });
  assert.equal(doc.blocks[5].items[0].children[0].ordered, true);
  assert.deepEqual(doc.blocks[6].items.map((i) => i.checked), [true, false]);
  assert.deepEqual(doc.blocks[7], { type: 'code', value: 'dig(2)\nrake()' });
});

test('doc text Zim reads as markup stays text: ** and @tag, link and image openers, and list or heading lines', () => {
  const words = "Keep **this**, //that//, __these__, ~~those~~, ''x'', [[no]], {{no.png}}, m^{2}, @tag and email@example.com";
  const out = toZim([para(t(words)), para(t('* not a list\n1. nor this\n[ ] nor a box\n== nor a heading ==\n\'\'\''))]);
  const back = fromZim(out).doc;
  // Each run is text or ''verbatim'' code, never a mark, a link, an image, a tag, a list or a heading.
  const kinds = new Set(JSON.stringify(back.blocks).match(/"type":"[a-z]+"/g));
  assert.deepEqual([...kinds].sort(), ['"type":"code"', '"type":"paragraph"', '"type":"text"']);
  assert.equal(back.meta, undefined);
  const plain = (b) => b.content.map((n) => n.value).join('').replaceAll(J, '');
  assert.equal(plain(back.blocks[0]), words);
  assert.equal(plain(back.blocks[1]), "* not a list\n1. nor this\n[ ] nor a box\n== nor a heading ==\n'''");
  assert.match(out, /''@tag''/);
  assert.ok(out.includes(`*${J}*this*${J}*`), out);
  // Marks split over two text nodes (* then *b*, ' then 'x) cannot pair up either.
  assert.equal(fromZim(toZim([para(t('a*'), t('*b'), t("'"), t("'c"))])).doc.blocks[0].content.length, 1);
  // A web address in the words stays whole, its // no mark, and reads back as the address.
  const bare = toZim([para(t('see https://example.com/a//b and on'))]);
  assert.ok(bare.includes('see https://example.com/a//b and on'), bare);
  assert.deepEqual(fromZim(bare).doc.blocks[0].content.map((n) => n.href ?? n.value), ['see ', 'https://example.com/a//b', ' and on']);
  // An unsafe address and a path out of the doc's folder are never written; a web image keeps its address.
  const unsafe = toZim([para(linked('x', 'javascript:alert(1)'), linked('up', '../secret.json')), { type: 'image', src: 'javascript:alert(2)', alt: 'y' }, { type: 'image', src: '../../etc/passwd.png', alt: 'z' }, { type: 'image', src: '//evil.example/x.png', alt: 'w' }]);
  assert.ok(!/javascript|evil|\.\.|\[\[|\{\{/.test(unsafe), unsafe);
  assert.match(toZim([{ type: 'image', src: 'https://example.com/a.png', width: 40, height: 30 }]), /^\{\{https:\/\/example\.com\/a\.png\?width=40&height=30\}\}$/m);
});

test('a hostile doc of every markup run, 2,000 blocks, writes in under 1 s, the same bytes each run', () => {
  const run = "**//__~~''[[{{^{_{@x ]]}}|\\ ";
  const blocks = Array.from({ length: 2000 }, (_, i) => (i % 3 ? para(t(run.repeat(20)), linked(run, `https://example.com/${i}`)) : { type: 'table', rows: [[[t(run)], [t(run)]]] }));
  const out = underBudget(1000, () => toZim(blocks));
  assert.equal(toZim(blocks), out);
  const back = fromZim(out).doc;
  assert.ok(!JSON.stringify(back).includes('"type":"tag"'));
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
    // The words of the text, not of the header or a code object's lang this writer wrote round it.
    const written = wordsIn(out.replace(/^[\s\S]*?\n\n/, '').replace(/^\{\{\{code:.*$/gm, ' ')).filter((w) => own.has(w));
    const back = fromZim(out).doc;
    const read = new Set(wordsIn(stringsOf(back).join(' ')));
    const missing = [...new Set(written)].filter((w) => !read.has(w));
    if (missing.length) lost.push(`${name}: ${missing.slice(0, 5).join(' ')}`);
  }
  assert.deepEqual(lost, []);
});
