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
const NS = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const r = (words, props = '') => `<a:r><a:rPr lang="en-US"${props}/><a:t>${words}</a:t></a:r>`;
const para = (inner, pPr = '') => `<a:p>${pPr ? `<a:pPr ${pPr}/>` : ''}${inner}</a:p>`;
const sp = (ph, body, name = 'Shape') => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph ? `<p:ph ${ph}/>` : ''}</p:nvPr></p:nvSpPr><p:spPr/>${body === null ? '' : `<p:txBody><a:bodyPr/>${body}</p:txBody>`}</p:sp>`;
const slide = (shapes, show = '') => `<?xml version="1.0"?><p:sld ${NS}${show}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld></p:sld>`;
const presentation = (n) => `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${Array.from({ length: n }, (_, k) => `<p:sldId id="${256 + k}" r:id="rId${k + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`;
const deckRels = (n) => rels(Array.from({ length: n }, (_, k) => [`rId${k + 1}`, 'slide', `slides/slide${k + 1}.xml`]));
const cell = (words) => `<a:tc><a:txBody><a:bodyPr/>${para(r(words))}</a:txBody></a:tc>`;

const slides = [
  slide(sp('type="ctrTitle"', para(r('Reef survey'))) + sp('type="subTitle" idx="1"', para(r('Spring 2026')))),
  slide(
    sp('type="title"', para(r('Findings'))) +
      sp('idx="1"', para(r('Corals') + r(' recovering', ' b="1"')) + para(r('Branching'), 'lvl="1"') + para(r('See ') + `<a:r><a:rPr i="1"><a:hlinkClick r:id="rId7"/></a:rPr><a:t>the report</a:t></a:r>`) + para(r('Kelp'))) +
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tr>${cell('Site')}${cell('Depth')}</a:tr><a:tr>${cell('North')}${cell('12')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
  ),
  slide(
    sp('type="title"', para(r('Map'))) +
      `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture 4" descr="The reef from above"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="95250" cy="47625"/></a:xfrm></p:spPr></p:pic>` +
      sp('', null, 'Arrow 6') +
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="Chart 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="c" r:id="rId9"/></a:graphicData></a:graphic></p:graphicFrame>`,
  ),
  slide(sp('type="title"', para(r('Backup only'))), ' show="0"'),
];
const notes = `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree>${sp('type="sldImg"', null)}${sp('type="body" idx="1"', para(r('Mention the storm')))}</p:spTree></p:cSld></p:notes>`;
const deckFile = path.join(tmp, 'survey.pptx');
fs.writeFileSync(
  deckFile,
  zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'ppt/presentation.xml', data: presentation(4) },
    { name: 'ppt/_rels/presentation.xml.rels', data: deckRels(4) },
    ...slides.map((data, k) => ({ name: `ppt/slides/slide${k + 1}.xml`, data })),
    { name: 'ppt/slides/_rels/slide2.xml.rels', data: rels([['rId7', 'hyperlink', 'https://example.com/report', true]]) },
    { name: 'ppt/slides/_rels/slide3.xml.rels', data: rels([['rId2', 'image', '../media/image1.png'], ['rId8', 'notesSlide', '../notesSlides/notesSlide3.xml'], ['rId9', 'chart', '../charts/chart1.xml']]) },
    { name: 'ppt/notesSlides/notesSlide3.xml', data: notes },
    { name: 'ppt/media/image1.png', data: png },
  ]),
);

test('import deck.pptx -o: a title slide, two slides of a nested list, a table, a picture and notes come through to a valid doc', () => {
  const out = path.join(tmp, 'survey.json');
  const res = run(['import', deckFile, '-o', out, '--json']);
  assert.equal(res.status, 0, res.stderr);
  const fixes = JSON.parse(res.stdout).notices.map((n) => `${n.code}: ${n.fix}`);
  assert.deepEqual(fixes.sort(), ['pptx_hidden_skipped: 1 hidden slide left out; --hidden imports them', 'pptx_left_out: 1 × a chart left out: Chart 1', 'pptx_left_out: 1 × a shape with no text left out: Arrow 6']);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Reef survey');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [text('Spring 2026')] },
    { type: 'heading', level: 2, content: [text('Findings')] },
    {
      type: 'list',
      items: [
        { content: [text('Corals'), { type: 'strong', children: [text(' recovering')] }], children: [{ type: 'list', items: [{ content: [text('Branching')] }] }] },
        { content: [text('See '), { type: 'link', href: 'https://example.com/report', children: [{ type: 'em', children: [text('the report')] }] }] },
        { content: [text('Kelp')] },
      ],
    },
    { type: 'table', head: [[text('Site')], [text('Depth')]], rows: [[[text('North')], [text('12')]]] },
    { type: 'heading', level: 2, content: [text('Map')] },
    { type: 'image', src: './survey-images/image1.png', alt: 'The reef from above', width: 10, height: 5 },
    { type: 'callout', tone: 'info', title: 'Notes', content: [text('Mention the storm')] },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'survey-images', 'image1.png')), png);
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('--hidden imports the hidden slide too; without -o, or --hidden on anything else, is a usage error', () => {
  const got = readPptx(fs.readFileSync(deckFile), { hidden: true });
  assert.deepEqual(got.doc.blocks.at(-1), { type: 'heading', level: 2, content: [text('Backup only')] });
  assert.equal(run(['import', deckFile]).status, 2);
  fs.writeFileSync(path.join(tmp, 'a.md'), '# A\n');
  assert.match(run(['import', path.join(tmp, 'a.md'), '--hidden']).stderr, /--hidden goes with a PowerPoint/);
});

const tiny = (parts) => zip(Object.entries({ 'ppt/presentation.xml': presentation(1), 'ppt/_rels/presentation.xml.rels': deckRels(1), 'ppt/slides/slide1.xml': slide(''), ...parts }).map(([name, data]) => ({ name, data })));

test('a pptx zip bomb is refused by the zip reader\'s cap; a zip with no presentation is not a deck', () => {
  const got = underBudget(1000, () => readPptx(tiny({ 'ppt/slides/slide1.xml': Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024, 0x20) })));
  assert.match(got.error, /inflates past/);
  assert.match(readPptx(zip([{ name: 'readme.txt', data: 'no' }])).error, /not a PowerPoint deck/);
});

test('10,000 empty slides are cut by the work meter within 1 s', () => {
  const n = 10_000;
  const empty = slide('');
  const bytes = zip([{ name: 'ppt/presentation.xml', data: presentation(n) }, { name: 'ppt/_rels/presentation.xml.rels', data: deckRels(n) }, ...Array.from({ length: n }, (_, k) => ({ name: `ppt/slides/slide${k + 1}.xml`, data: empty, store: true }))]);
  const got = underBudget(1000, () => readPptx(bytes));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.notices.map((x) => x.code), ['import_work_spent']);
  assert.match(got.notices[0].fix, /ppt\/slides\/slide\d+\.xml/);
});

test('groups nested 100,000 deep cost no call stack, never a stack overflow', () => {
  const deep = '<p:grpSp>'.repeat(100_000) + sp('', para(r('deep'))) + '</p:grpSp>'.repeat(100_000);
  const got = underBudget(1000, () => readPptx(tiny({ 'ppt/slides/slide1.xml': slide(deep) })));
  assert.equal(got.error, undefined);
  assert.ok(got.doc.blocks.length <= 1);
});
