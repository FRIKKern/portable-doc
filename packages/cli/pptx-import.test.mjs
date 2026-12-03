import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readPptx } from './pptx-import.js';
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
const rels = (rows) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const r = (words, props = '') => `<a:r><a:rPr lang="en-US"${props}/><a:t>${words}</a:t></a:r>`;
const para = (runs, level) => `<a:p>${level === undefined ? '' : `<a:pPr lvl="${level}"/>`}${runs}</a:p>`;
const sp = (name, ph, paras) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph ? `<p:ph ${ph}/>` : ''}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paras}</p:txBody></p:sp>`;
const sld = (shapes, show = '') => `<?xml version="1.0"?><p:sld ${NS}${show}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld></p:sld>`;
const presentation = (n) => `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${Array.from({ length: n }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`;
const deck = (slides, extra = []) => zip([
  { name: 'ppt/presentation.xml', data: presentation(slides.length) },
  { name: 'ppt/_rels/presentation.xml.rels', data: rels(slides.map((_, i) => [`rId${i + 1}`, 'slide', `slides/slide${i + 1}.xml`])) },
  ...slides.map((data, i) => ({ name: `ppt/slides/slide${i + 1}.xml`, data })),
  ...extra,
]);

const cell = (words) => `<a:tc><a:txBody><a:bodyPr/>${para(r(words))}</a:txBody></a:tc>`;
const tableFrame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tr h="1">${cell('Site')}${cell('Depth')}</a:tr><a:tr h="1">${cell('Reef')}${cell('12')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const pic = '<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture 4" descr="A small map"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="95250" cy="47625"/></a:xfrm></p:spPr></p:pic>';
const chart = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Sales chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame>';
const notes = `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree>${sp('Slide Image', 'type="sldImg"', '')}${sp('Notes', 'type="body" idx="1"', para(r('Mention the tide table.')) + para(r('Then take questions.')))}</p:spTree></p:cSld></p:notes>`;

const slides = [
  sld(sp('Title 1', 'type="ctrTitle"', para(r('Field guide'))) + sp('Subtitle 2', 'type="subTitle" idx="1"', para(r('Spring survey')))),
  sld(sp('Title 1', 'type="title"', para(r('Tides &amp; times'))) + sp('Content 2', 'idx="1"', para(r('Plain ') + r('bold', ' b="1"') + r(' and ') + r('italic', ' i="1"') + `<a:r><a:rPr><a:hlinkClick r:id="rId9"/></a:rPr><a:t>the site</a:t></a:r>`) + para(r('Nested'), 1) + para(r('Second'), 0)) + tableFrame),
  sld(sp('Title 1', 'type="title"', para(r('Map'))) + pic + chart + sp('Rectangle 7', '', '<a:p/>')),
  sld(sp('Title 1', 'type="title"', para(r('Draft'))), ' show="0"'),
];
const extra = [
  { name: 'ppt/slides/_rels/slide2.xml.rels', data: rels([['rId9', 'hyperlink', 'https://example.com/tides', true]]) },
  { name: 'ppt/slides/_rels/slide3.xml.rels', data: rels([['rId3', 'image', '../media/image1.png'], ['rId4', 'notesSlide', '../notesSlides/notesSlide3.xml']]) },
  { name: 'ppt/notesSlides/notesSlide3.xml', data: notes },
  { name: 'ppt/media/image1.png', data: png },
];

test('import deck.pptx -o: a title slide, two slides of a nested list, a table, a picture and notes come through to a doc that passes validate', () => {
  const file = path.join(tmp, 'guide.pptx');
  fs.writeFileSync(file, deck(slides, extra));
  const out = path.join(tmp, 'guide.json');
  const res = run(['import', file, '-o', out]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /pptx_left_out at \/blocks: 1 × a chart left out: Sales chart/);
  assert.match(res.stderr, /pptx_left_out at \/blocks: 1 × a shape with no text left out: Rectangle 7/);
  assert.match(res.stderr, /pptx_left_out at \/blocks: 1 × a hidden slide \(--hidden imports it\) left out: slide 4/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [text('Spring survey')] },
    { type: 'heading', level: 2, content: [text('Tides & times')] },
    {
      type: 'list',
      items: [
        {
          content: [text('Plain '), { type: 'strong', children: [text('bold')] }, text(' and '), { type: 'em', children: [text('italic')] }, { type: 'link', href: 'https://example.com/tides', children: [text('the site')] }],
          children: [{ type: 'list', items: [{ content: [text('Nested')] }] }],
        },
        { content: [text('Second')] },
      ],
    },
    { type: 'table', head: [[text('Site')], [text('Depth')]], rows: [[[text('Reef')], [text('12')]]] },
    { type: 'heading', level: 2, content: [text('Map')] },
    { type: 'image', src: './guide-images/image1.png', alt: 'A small map', width: 10, height: 5 },
    { type: 'callout', tone: 'info', title: 'Notes', content: [text('Mention the tide table.')], slots: { body: [{ type: 'paragraph', content: [text('Then take questions.')] }] } },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'guide-images', 'image1.png')), png);
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
  const all = readPptx(fs.readFileSync(file), { stem: 'guide', hidden: true });
  assert.deepEqual(all.doc.blocks.at(-1), { type: 'heading', level: 2, content: [text('Draft')] });
});

test('import deck.pptx: a zip with no ppt/presentation.xml, or a zip bomb, is refused, exit 2; without -o, or --hidden elsewhere, is a usage error', () => {
  const plainZip = path.join(tmp, 'readme.pptx');
  fs.writeFileSync(plainZip, zip([{ name: 'readme.txt', data: 'not a deck' }]));
  const none = run(['import', plainZip, '-o', path.join(tmp, 'none.json')]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /not a PowerPoint deck/);
  const bomb = path.join(tmp, 'bomb.pptx');
  fs.writeFileSync(bomb, deck([sld('')], [{ name: 'ppt/media/bomb.png', data: Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) }]));
  assert.ok(fs.statSync(bomb).size < 1024 * 1024);
  const res = run(['import', bomb, '-o', path.join(tmp, 'bomb.json')]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, new RegExp(`ppt/media/bomb\\.png: inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(path.join(tmp, 'bomb.json')));
  assert.match(run(['import', plainZip]).stderr, /needs -o/);
  assert.match(run(['import', path.join(here, 'pptx-import.js'), '--hidden']).stderr, /--hidden goes with a PowerPoint deck/);
});

test('10,000 empty slides are cut by the work meter within 1 s, with its notice', () => {
  const bytes = deck(Array.from({ length: 10_000 }, () => sld('')));
  const got = underBudget(1000, () => readPptx(bytes));
  assert.equal(got.error, undefined);
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut && cut.line > 1 && cut.line < 10_000, JSON.stringify(cut));
  assert.equal(cut.lines, 10_001 - cut.line);
});

test('groups nested 100,000 deep around a text box cost no call stack and are cut by the meter, never a crash', () => {
  const deep = '<p:grpSp>'.repeat(100_000) + sp('Box', '', para(r('deep'))) + '</p:grpSp>'.repeat(100_000);
  const got = underBudget(1000, () => readPptx(deck([sld(deep)])));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: [text('deep')] }]);
  const tight = underBudget(1000, () => readPptx(deck([sld(deep)]), { limits: { budget: 200_000 } }));
  assert.deepEqual(tight.doc.blocks, []);
  assert.equal(tight.notices[0].code, 'import_work_spent');
});
