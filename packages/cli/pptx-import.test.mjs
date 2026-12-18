import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readPptx } from './pptx-import.js';
import { toPptx } from './pptx.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-pptx-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const text = (value) => ({ type: 'text', value });
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;
const r = (words, props = '', inner = '') => `<a:r><a:rPr lang="en-US"${props}>${inner}</a:rPr><a:t>${words}</a:t></a:r>`;
const para = (runs, ppr = '') => `<a:p>${ppr}${runs}</a:p>`;
const sp = (name, ph, paras) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>`;
const title = (words, type = 'title') => sp('Title 1', `<p:ph type="${type}"/>`, para(r(words)));
const slide = (shapes, attrs = '') => `<?xml version="1.0"?><p:sld ${NS}${attrs}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/></p:nvGrpSpPr>${shapes}</p:spTree></p:cSld></p:sld>`;
const notes = (...lines) => `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree>${sp('Slide Image 1', '<p:ph type="sldImg"/>', '')}${sp('Notes 2', '<p:ph type="body" idx="1"/>', lines.map((l) => para(r(l))).join(''))}</p:spTree></p:cSld></p:notes>`;
const cell = (words) => `<a:tc><a:txBody><a:bodyPr/>${para(r(words))}</a:txBody><a:tcPr/></a:tc>`;

const slide1 = slide(title('Field guide', 'ctrTitle') + sp('Subtitle 2', '<p:ph type="subTitle" idx="1"/>', para(r('Tides &amp; times'))));
const body = para(r('First ') + r('bold', ' b="1"') + r(' and ') + r('the site', ' i="1"', '<a:hlinkClick r:id="rId9"/>')) + para(r('Nested'), '<a:pPr lvl="1"/>') + para(r('Second'));
const table = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData><a:tbl><a:tblGrid/>' + `<a:tr h="1">${cell('Name')}${cell('Depth')}</a:tr><a:tr h="1">${cell('Reef')}${cell('12')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const slide2 = slide(title('Reefs') + sp('Content 2', '<p:ph idx="1"/>', body) + table);
const pic = '<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture 4" descr="A small map"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="95250" cy="47625"/></a:xfrm></p:spPr></p:pic>';
const chart = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Chart 5"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId4"/></a:graphicData></a:graphic></p:graphicFrame>';
const slide3 = slide(title('Maps') + pic + chart + sp('Rectangle 6', '', ''));
const slide4 = slide(title('Secret'), ' show="0"');

const deck = (parts = {}, ids = [1, 2, 3, 4]) =>
  zip(
    Object.entries({
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${ids.map((n) => `<p:sldId id="${255 + n}" r:id="rId${n + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': rels(ids.map((n) => [`rId${n + 1}`, 'slide', `slides/slide${n}.xml`])),
      'ppt/slides/slide1.xml': slide1,
      'ppt/slides/slide2.xml': slide2,
      'ppt/slides/_rels/slide2.xml.rels': rels([['rId2', 'notesSlide', '../notesSlides/notesSlide2.xml'], ['rId9', 'hyperlink', 'https://example.com/reefs', 'External']]),
      'ppt/notesSlides/notesSlide2.xml': notes('Say hello.'),
      'ppt/slides/slide3.xml': slide3,
      'ppt/slides/_rels/slide3.xml.rels': rels([['rId2', 'notesSlide', '../notesSlides/notesSlide3.xml'], ['rId3', 'image', '../media/image1.png'], ['rId4', 'chart', '../charts/chart1.xml']]),
      'ppt/notesSlides/notesSlide3.xml': notes('Point at the map.', 'Then the reef.'),
      'ppt/media/image1.png': png,
      'ppt/slides/slide4.xml': slide4,
      ...parts,
    }).map(([name, data]) => ({ name, data })),
  );
const file = path.join(tmp, 'deck.pptx');
fs.writeFileSync(file, deck());

test('import deck.pptx -o: the title slide titles the doc, two h2 sections with a nested list, a table, a picture beside -o and Notes callouts', () => {
  const out = path.join(tmp, 'guide.json');
  const res = run(['import', file, '-o', out, '--json']);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(
    JSON.parse(res.stdout).notices.map((n) => `${n.code}: ${n.fix}`),
    ['pptx_hidden_left_out: 1 hidden slide left out (slide 4); --hidden imports them', 'pptx_left_out: 1 × a chart left out: Chart 5', 'pptx_left_out: 1 × a shape with no text left out: Rectangle 6'],
  );
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [text('Tides & times')] },
    { type: 'heading', level: 2, content: [text('Reefs')] },
    {
      type: 'list',
      items: [
        {
          content: [text('First '), { type: 'strong', children: [text('bold')] }, text(' and '), { type: 'link', href: 'https://example.com/reefs', children: [{ type: 'em', children: [text('the site')] }] }],
          children: [{ type: 'list', items: [{ content: [text('Nested')] }] }],
        },
        { content: [text('Second')] },
      ],
    },
    { type: 'table', head: [[text('Name')], [text('Depth')]], rows: [[[text('Reef')], [text('12')]]] },
    { type: 'callout', tone: 'info', title: 'Notes', content: [text('Say hello.')] },
    { type: 'heading', level: 2, content: [text('Maps')] },
    { type: 'image', src: './guide-images/image1.png', alt: 'A small map', width: 10, height: 5 },
    { type: 'callout', tone: 'info', title: 'Notes', content: [text('Point at the map.')], slots: { body: [{ type: 'paragraph', content: [text('Then the reef.')] }] } },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'guide-images', 'image1.png')), png);
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('--hidden imports a hidden slide; without a .pptx it is a usage error, and so is a deck without -o', () => {
  const got = readPptx(fs.readFileSync(file), { hidden: true });
  assert.deepEqual(got.doc.blocks.at(-1), { type: 'heading', level: 2, content: [text('Secret')] });
  assert.ok(!got.notices.some((n) => n.code === 'pptx_hidden_left_out'));
  const other = run(['import', path.join(here, 'README.md'), '--hidden']);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /--hidden goes with a PowerPoint \.pptx deck/);
  assert.match(run(['import', file]).stderr, /needs -o/);
});

test('a zip with no ppt/presentation.xml is refused, and a pptx zip bomb by the zip reader\'s cap, within 1 s', () => {
  assert.match(readPptx(zip([{ name: 'readme.txt', data: 'no deck' }])).error, /not a PowerPoint deck/);
  const bomb = deck({ 'ppt/slides/slide2.xml': Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024, 0x20) });
  const got = underBudget(1000, () => readPptx(bomb));
  assert.match(got.error, /inflates past/);
});

test('10,000 empty slides are cut by the work meter, under 1 s', () => {
  const ids = Array.from({ length: 10_000 }, (_, n) => n + 1);
  const parts = Object.fromEntries(ids.map((n) => [`ppt/slides/slide${n}.xml`, slide('')]));
  const many = deck({ ...parts, 'ppt/slides/_rels/slide2.xml.rels': rels([]), 'ppt/slides/_rels/slide3.xml.rels': rels([]) }, ids);
  const got = underBudget(1000, () => readPptx(many, { limits: { budget: 2_500_000 } }));
  assert.deepEqual(got.notices.map((n) => n.code), ['import_work_spent']);
  assert.equal(got.doc.blocks.length, 0);
});

test('a slide nested 100,000 groups deep is read in one pass, under 1 s', () => {
  const deep = slide(`${'<p:grpSp>'.repeat(100_000)}${title('Deep')}${'</p:grpSp>'.repeat(100_000)}`);
  const got = underBudget(1000, () => readPptx(deck({ 'ppt/slides/slide1.xml': deep }, [1])));
  assert.deepEqual(got.doc.blocks, [{ type: 'heading', level: 2, content: [text('Deep')] }]);
});

test('a numbered list toPptx writes from 3 reads back from 3, its nested one and a list from 1 with no start', () => {
  const blocks = [
    { type: 'heading', level: 2, content: [text('Steps')] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [text('Third')], children: [{ type: 'list', ordered: true, start: 7, items: [{ content: [text('Seventh')] }] }] }, { content: [text('Fourth')] }] },
    { type: 'heading', level: 2, content: [text('More')] },
    { type: 'list', ordered: true, items: [{ content: [text('First')] }, { content: [text('Second')] }] },
  ];
  const got = readPptx(toPptx({ blocks }, { files: false }).data);
  assert.deepEqual(got.doc.blocks, blocks);
});

test('two numbered lists toPptx writes side by side from 3 and from 7 read back as two lists, a list from 1 stays one', () => {
  const blocks = [
    { type: 'heading', level: 2, content: [text('Steps')] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [text('Third')] }] },
    { type: 'list', ordered: true, start: 7, items: [{ content: [text('Seventh')] }, { content: [text('Eighth')] }] },
    { type: 'list', ordered: true, items: [{ content: [text('First')] }, { content: [text('Second')] }] },
  ];
  assert.deepEqual(readPptx(toPptx({ blocks }, { files: false }).data).doc.blocks, blocks);
});

const numbered = (items) => slide(title('Steps') + sp('Content 2', '<p:ph idx="1"/>', items.map(([words, at]) => para(r(words), `<a:pPr>${at === undefined ? '<a:buAutoNum type="arabicPeriod"/>' : `<a:buAutoNum type="arabicPeriod" startAt="${at}"/>`}</a:pPr>`)).join('')));
const listsOf = (items) => readPptx(deck({ 'ppt/slides/slide1.xml': numbered(items) }, [1])).doc.blocks.slice(1);

test('a startAt of 1 to 32767 starts its list; 32768, 0, -1 and abc are no start', () => {
  assert.deepEqual(listsOf([['Last', '32767']]), [{ type: 'list', ordered: true, start: 32767, items: [{ content: [text('Last')] }] }]);
  for (const at of ['32768', '0', '-1', 'abc', '1']) assert.deepEqual(listsOf([['One', at]]), [{ type: 'list', ordered: true, items: [{ content: [text('One')] }] }], at);
});

test('a startAt that is neither its list\'s start nor its next number opens a new list; one repeated or missing goes on', () => {
  const items = (...words) => words.map((w) => ({ content: [text(w)] }));
  assert.deepEqual(listsOf([['a', '3'], ['b', '7']]), [
    { type: 'list', ordered: true, start: 3, items: items('a') },
    { type: 'list', ordered: true, start: 7, items: items('b') },
  ]);
  assert.deepEqual(listsOf([['a', '3'], ['b', '3'], ['c', '5'], ['d', undefined]]), [{ type: 'list', ordered: true, start: 3, items: items('a', 'b', 'c', 'd') }]);
});
