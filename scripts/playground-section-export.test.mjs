// The Outline's Export section cuts one top-level heading and its blocks into a doc of its own,
// titled by the heading, with #links that leave the section pointed back at the original doc, and
// saves it in any format the Download button offers; the editor's doc is not changed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { EXPORT_FORMATS, exportFileOf, isExportable, sectionDoc } from './playground/section-export.js';

const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const hrefOf = (leaf) => leaf.marks[0].href;

const guide = () => ({
  title: 'Guide',
  meta: { lang: 'en' },
  blocks: [
    { type: 'heading', level: 2, text: 'Overview' },
    { type: 'paragraph', text: 'What it is.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Then read ' }, link('usage', '#usage'), { type: 'text', value: '.' }] },
    { type: 'heading', level: 3, text: 'Install' },
    { type: 'paragraph', content: [link('the step', '#install-2'), link('gone', '#nowhere')] },
    { type: 'heading', level: 2, text: 'Usage' },
    { type: 'paragraph', text: 'Run it.' },
  ],
});

test('exporting Install gives a doc titled Install with its blocks only, #usage pointing back at guide.json', () => {
  const doc = guide();
  const before = JSON.stringify(doc);
  const cut = sectionDoc(doc, '/blocks/2', 'guide.json');
  assert.equal(JSON.stringify(doc), before, 'the editor doc is unchanged');
  assert.equal(cut.doc.title, 'Install');
  assert.deepEqual(cut.doc.meta, { lang: 'en' });
  assert.deepEqual([cut.from, cut.to], [2, 6]);
  assert.deepEqual(cut.doc.blocks.map((b) => b.text ?? b.type), ['Install', 'paragraph', 'Install', 'paragraph']);
  assert.equal(hrefOf(cut.doc.blocks[1].content[1]), './guide.json#usage');
  // The nested Install was install-2 in the guide; in the section it is still the second Install.
  assert.equal(hrefOf(cut.doc.blocks[3].content[0]), '#install-2');
  assert.equal(hrefOf(cut.doc.blocks[3].content[1]), '#nowhere', 'a link with no target anywhere is left');
  assert.deepEqual(cut.links, [{ path: '/blocks/1', from: '#usage', to: './guide.json#usage' }]);
  assert.deepEqual(cut.notes, []);
});

test('a link into the section follows its heading when the anchor changes in the new doc', () => {
  const doc = { blocks: [{ type: 'h2', text: 'Setup' }, { type: 'h2', text: 'Setup' }, { type: 'paragraph', content: [link('here', '#setup-2')] }] };
  const cut = sectionDoc(doc, '/blocks/1', 'notes.json');
  assert.equal(hrefOf(cut.doc.blocks[1].content[0]), '#setup');
  assert.equal(hrefOf(doc.blocks[2].content[0]), '#setup-2');
});

test('with no file name for the original a link out is left, with a note', () => {
  const cut = sectionDoc(guide(), '/blocks/2');
  assert.equal(hrefOf(cut.doc.blocks[1].content[1]), '#usage');
  assert.equal(cut.notes.length, 1);
  assert.match(cut.notes[0], /#usage points outside the section/);
});

test('only a top-level heading exports', () => {
  assert.equal(isExportable('/blocks/2'), true);
  assert.equal(isExportable('/2'), true);
  assert.equal(isExportable('/blocks/2/slots/body/0'), false);
  assert.equal(sectionDoc(guide(), '/blocks/1', 'guide.json'), null, 'a paragraph starts no section');
  assert.equal(sectionDoc([{ type: 'h2', text: 'Fuel' }, { type: 'paragraph', text: 'Diesel.' }], '/0').doc.blocks.length, 2);
});

test('the section downloads in every format the Download button offers; Markdown as the Markdown tab writes it', () => {
  const { doc } = sectionDoc(guide(), '/blocks/2', 'guide.json');
  const md = exportFileOf('markdown', doc);
  assert.equal(md.name, 'install.md');
  assert.equal(md.text, toMarkdown(doc, { frontMatter: true }));
  assert.ok(md.text.includes('(./guide.json#usage)'), md.text);
  const json = exportFileOf('render', doc);
  assert.equal(json.name, 'install.json');
  assert.deepEqual(JSON.parse(json.text), doc);
  assert.match(exportFileOf('html', doc, '<h2>Install</h2>').text, /<title>Install<\/title>/);
  for (const [format, label] of EXPORT_FORMATS) {
    const file = exportFileOf(format, doc, '<p>x</p>');
    assert.ok(file && file.text.length > 0, `${label} saves a file`);
    assert.match(file.name, /^install\./, label);
  }
});
