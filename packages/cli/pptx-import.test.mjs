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

const text = (value) => [{ type: 'text', value }];
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const presentation = (count) => `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${Array.from({ length: count }, (_, n) => `<p:sldId id="${256 + n}" r:id="rId${n + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`;
const deckRels = (count) => rels(Array.from({ length: count }, (_, n) => [`rId${n + 1}`, 'slide', `slides/slide${n + 1}.xml`]));
const run_ = (t, rPr = '') => `<a:r>${rPr ? `<a:rPr lang="en-US" ${rPr}/>` : '<a:rPr lang="en-US"/>'}<a:t>${t}</a:t></a:r>`;
const para = (runs, pPr = '') => `<a:p>${pPr}${runs}</a:p>`;
const shape = (id, name, ph, paras) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>`;
const slide = (tree, show = '') => `<?xml version="1.0"?><p:sld ${NS}${show}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${tree}</p:spTree></p:cSld></p:sld>`;
const cell = (t) => `<a:tc><a:txBody><a:bodyPr/>${para(run_(t))}</a:txBody></a:tc>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// Slide 1 a title slide; slide 2 a two-level list with bold, italic and a link, and notes; slide 3 a table, a picture, a chart and an empty shape; slide 4 hidden.
const slides = [
  slide(shape(2, 'Title 1', '<p:ph type="ctrTitle"/>', para(run_('Reef survey'))) + shape(3, 'Subtitle 2', '<p:ph type="subTitle" idx="1"/>', para(run_('Autumn &amp; winter')))),
  slide(
    shape(2, 'Title 1', '<p:ph type="title"/>', para(run_('Findings'))) +
      shape(3, 'Content 2', '<p:ph idx="1"/>', para(run_('Kelp', 'b="1"') + run_(' grew')) + para(run_('in the north', 'i="1"'), '<a:pPr lvl="1"/>') + para(`<a:r><a:rPr lang="en-US"><a:hlinkClick r:id="rId9"/></a:rPr><a:t>see the log</a:t></a:r>`)),
  ),
  slide(
    shape(2, 'Title 1', '<p:ph type="title"/>', para(run_('Counts'))) +
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid/><a:tr h="1">${cell('Site') + cell('Fish')}</a:tr><a:tr h="1">${cell('Reef') + cell('12')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>` +
      `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture 4" descr="A reef map"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm></p:spPr></p:pic>` +
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Chart 5"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="x" r:id="rId3"/></a:graphicData></a:graphic></p:graphicFrame>` +
      shape(7, 'Rectangle 6', '', '<a:p><a:endParaRPr/></a:p>'),
  ),
  slide(shape(2, 'Title 1', '<p:ph type="title"/>', para(run_('Spare'))), ' show="0"'),
];
const notes = `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree>${shape(2, 'Slide Image 1', '<p:ph type="sldImg"/>', '')}${shape(3, 'Notes 2', '<p:ph type="body" idx="1"/>', para(run_('Mention the storm.')) + para(run_('Thank the divers.')))}</p:spTree></p:cSld></p:notes>`;
const deck = (parts = {}) =>
  zip(
    Object.entries({
      'ppt/presentation.xml': presentation(4),
      'ppt/_rels/presentation.xml.rels': deckRels(4),
      ...Object.fromEntries(slides.map((s, n) => [`ppt/slides/slide${n + 1}.xml`, s])),
      'ppt/slides/_rels/slide2.xml.rels': rels([['rId4', 'notesSlide', '../notesSlides/notesSlide2.xml'], ['rId9', 'hyperlink', 'https://example.com/log', true]]),
      'ppt/slides/_rels/slide3.xml.rels': rels([['rId2', 'image', '../media/image1.png'], ['rId3', 'chart', '../charts/chart1.xml']]),
      'ppt/notesSlides/notesSlide2.xml': notes,
      'ppt/media/image1.png': PNG,
      ...parts,
    }).map(([name, data]) => ({ name, data })),
  );
const file = path.join(tmp, 'deck.pptx');
fs.writeFileSync(file, deck());

test('import deck.pptx -o: titled from the title slide, two h2 sections, the nested list, the table, the picture beside -o and a Notes callout', () => {
  const out = path.join(tmp, 'out', 'deck.json');
  fs.mkdirSync(path.dirname(out));
  const r = run(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const notices = JSON.parse(r.stdout).notices;
  assert.deepEqual(notices.map((n) => n.code), ['pptx_hidden_skipped', 'pptx_left_out', 'pptx_left_out']);
  assert.match(notices[1].fix, /a chart left out: Chart 5/);
  assert.match(notices[2].fix, /a shape with no text left out: Rectangle 6/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Reef survey');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: text('Autumn & winter') },
    { type: 'heading', level: 2, content: text('Findings') },
    {
      type: 'list',
      items: [
        { content: [{ type: 'strong', children: text('Kelp') }, { type: 'text', value: ' grew' }], children: [{ type: 'list', items: [{ content: [{ type: 'em', children: text('in the north') }] }] }] },
        { content: [{ type: 'link', href: 'https://example.com/log', children: text('see the log') }] },
      ],
    },
    { type: 'callout', tone: 'info', title: 'Notes', content: text('Mention the storm.'), slots: { body: [{ type: 'paragraph', content: text('Thank the divers.') }] } },
    { type: 'heading', level: 2, content: text('Counts') },
    { type: 'table', head: [text('Site'), text('Fish')], rows: [[text('Reef'), text('12')]] },
    { type: 'image', src: './deck-images/image1.png', alt: 'A reef map', width: 100, height: 50 },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'deck-images', 'image1.png')), PNG);
  assert.equal(run(['validate', out]).status, 0);
});

test('--hidden imports the hidden slide; --hidden on anything but a deck is a usage error', () => {
  const doc = readPptx(fs.readFileSync(file), { hidden: true }).doc;
  assert.deepEqual(doc.blocks.at(-1), { type: 'heading', level: 2, content: text('Spare') });
  fs.writeFileSync(path.join(tmp, 'a.md'), '# A\n');
  assert.equal(run(['import', path.join(tmp, 'a.md'), '--hidden']).status, 2);
});

test('a pptx zip bomb is refused by the zip reader\'s cap', () => {
  const bomb = deck({ 'ppt/slides/slide1.xml': Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024, 0x20) });
  assert.match(underBudget(1000, () => readPptx(bomb)).error, /inflates past/);
});

test('10,000 empty slides are cut by the work meter within 1 s', () => {
  const many = 10_000;
  const empty = slide('');
  const big = zip([
    { name: 'ppt/presentation.xml', data: presentation(many) },
    { name: 'ppt/_rels/presentation.xml.rels', data: deckRels(many) },
    ...Array.from({ length: many }, (_, n) => ({ name: `ppt/slides/slide${n + 1}.xml`, data: empty, store: true })),
  ]);
  const got = underBudget(1000, () => readPptx(big));
  assert.deepEqual(got.notices.map((n) => n.code), ['import_work_spent']);
  assert.deepEqual(got.doc.blocks, []);
});

test('XML nested 200,000 deep reads in one pass within 1 s, with no stack', () => {
  const deep = slide(`${'<p:grpSp>'.repeat(200_000)}${shape(2, 'Box', '', para(run_('Deep words')))}${'</p:grpSp>'.repeat(200_000)}`);
  const got = underBudget(1000, () => readPptx(deck({ 'ppt/presentation.xml': presentation(1), 'ppt/_rels/presentation.xml.rels': deckRels(1), 'ppt/slides/slide1.xml': deep })));
  assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: text('Deep words') }]);
});
