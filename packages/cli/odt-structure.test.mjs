// OpenDocument import keeps numbers and structure: a list that goes on from an earlier one goes on with its next
// number, raised and lowered text is marked, and quotes, checkbox lines and preformatted text come in as what they are.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toOdt } from './odt.js';
import { readOdt } from './odt-import.js';
import { zip } from './zip.js';

const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
const text = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (inner, style) => `<text:p${style ? ` text:style-name="${style}"` : ''}>${inner}</text:p>`;
const span = (words, style) => `<text:span text:style-name="${style}">${words}</text:span>`;
const item = (inner, more = '') => `<text:list-item${more}>${inner}</text:list-item>`;
const list = (items, more = '', style = 'L1') => `<text:list text:style-name="${style}"${more}>${items}</text:list>`;
const table = (cell) => `<table:table><table:table-row><table:table-cell>${cell}</table:table-cell></table:table-row></table:table>`;
const GOES_ON = ' text:continue-numbering="true"';
const position = (name, value) => `<style:style style:name="${name}" style:family="text"><style:text-properties style:text-position="${value}"/></style:style>`;
const levels = `<text:list-level-style-number text:level="1" style:num-format="1"/><text:list-level-style-number text:level="2" style:num-format="a"/>`;
const styles = `<office:automatic-styles>${position('Up', 'super 58%')}${position('Down', 'sub 58%')}${position('Up2', '33% 58%')}${position('Down2', '-33% 58%')}${position('Flat', '0% 100%')}
<text:list-style style:name="L1">${levels}</text:list-style><text:list-style style:name="L2">${levels}</text:list-style><text:list-style style:name="Dots"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style>
<text:list-style style:name="Boxes"><text:list-level-style-bullet text:level="1" text:bullet-char="☐"/></text:list-style>
<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Preformatted_20_Text"/><style:style style:name="P2" style:family="paragraph" style:parent-style-name="Quotations"/></office:automatic-styles>`;
const stylesXml = `<office:document-styles ${NS}><office:styles><style:style style:name="Title" style:family="paragraph"/><style:style style:name="Quotations" style:family="paragraph"/><style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph"/></office:styles></office:document-styles>`;
const read = (body) => {
  const got = readOdt(zip([{ name: 'content.xml', data: `<office:document-content ${NS}>${styles}<office:body><office:text>${body}</office:text></office:body></office:document-content>` }, { name: 'styles.xml', data: stylesXml }]));
  assert.equal(got.error, undefined);
  assert.deepEqual(validate(got.doc), { ok: true });
  return { blocks: got.doc.blocks, title: got.doc.title, said: got.notices.map((n) => n.fix) };
};
const plain = (content) => content.map((n) => n.value ?? plain(n.children)).join('');
// Each list as its number and words, 3 Take out, a list inside it in brackets; other blocks as their words.
const shape = (blocks) => blocks.map((b) => (b.type === 'list' ? b.items.map((it, i) => `${b.ordered ? (b.start ?? 1) + i : '-'} ${plain(it.content)}${it.children ? ` [${shape(it.children)}]` : ''}`).join(', ') : b.type === 'table' ? 'table' : plain(b.content))).join(' | ');
const items = (...words) => words.map((w) => item(p(w))).join('');

test('a list goes on with its next number by continue-numbering, by continue-list, and over a table', () => {
  assert.equal(shape(read(list(items('Close', 'Open'), ' xml:id="a"') + p('Wait.') + list(items('Take out'), GOES_ON) + table(p('x')) + list(items('Else'), '', 'L2') + list(items('Rinse'), ' text:continue-list="a"')).blocks), '1 Close, 2 Open | Wait. | 3 Take out | table | 1 Else | 4 Rinse');
});

test('a sub-list goes on after other words, and the list around it after it', () => {
  const sub = (...words) => `<text:list>${items(...words)}</text:list>`;
  assert.equal(shape(read(list(item(p('A') + sub('a', 'b'))) + p('Wait.') + list(item(sub('c')) + item(p('B') + sub('a')), GOES_ON)).blocks), '1 A [1 a, 2 b] | Wait. | 3 c | 2 B [1 a]');
  assert.equal(shape(read(list(item(p('A') + sub('a')) + item(sub('b')) + item(p('B')))).blocks), '1 A [1 a | 2 b], 2 B');
  assert.equal(shape(read(list(item(p('A') + sub('a')) + item(p('B') + `<text:list${GOES_ON}>${items('b')}</text:list>`))).blocks), '1 A [1 a], 2 B [2 b]');
});

test('a list that starts again starts again: no attribute, another style, a start-value', () => {
  assert.equal(shape(read(list(items('A', 'B')) + p('Wait.') + list(items('C')) + list(items('D'), GOES_ON, 'L2')).blocks), '1 A, 2 B | Wait. | 1 C | 1 D');
  assert.equal(shape(read(list(item(p('A'), ' text:start-value="5"') + items('B') + item(p('C'), ' text:start-value="9"'))).blocks), '5 A, 6 B | 9 C');
});

test('an empty numbered item takes a number, and a list in a table cell is counted, with a notice for its numbers', () => {
  assert.equal(shape(read(list(items('A', '', 'C'))).blocks), '1 A | 3 C');
  const got = read(list(items('A')) + table(list(items('B', 'C'), GOES_ON)) + list(items('D'), GOES_ON));
  assert.deepEqual([shape(got.blocks), got.said], ['1 A | table | 4 D', ['2 × a list number in a table cell left out']]);
  assert.deepEqual(got.blocks[1].rows, [[[text('B'), text('\n'), text('C')]]]);
});

test('the numbers of the file our own export writes come back', () => {
  const doc = { blocks: [{ type: 'list', ordered: true, start: 3, items: [{ content: [text('c')] }, { content: [text('d')] }] }] };
  assert.deepEqual(readOdt(toOdt(doc).data).doc.blocks, doc.blocks);
});

test('raised and lowered text has the marks sup and sub; a title keeps it in the signs there are for it', () => {
  assert.deepEqual(read(p(`Area 10${span('5', 'Up')} m${span('2', 'Up2')}, H${span('2', 'Down')}O${span('i', 'Down2')}${span(' ', 'Up')}${span('flat', 'Flat')}`)).blocks[0].content, [text('Area 10'), text('5', 'sup'), text(' m'), text('2', 'sup'), text(', H'), text('2', 'sub'), text('O'), text('i', 'sub'), text(' flat')]);
  assert.equal(read(p(`From 10${span('5', 'Up')} to the 1${span('st', 'Up')}`, 'Title')).title, 'From 10⁵ to the 1st');
  const note = span('<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>Noon.</text:p></text:note-body></text:note>', 'Up');
  assert.deepEqual(read(p(`High water${note}`)).blocks[0].content, [text('High water[1]')]);
});

test('Quotations is a quote, also in the file our own export writes', () => {
  assert.deepEqual(read(p('One', 'Quotations') + p('Two', 'P2')).blocks, ['One', 'Two'].map((words) => ({ type: 'blockquote', content: [text(words)] })));
  const doc = { blocks: [{ type: 'blockquote', content: [text('Ship small.')] }] };
  assert.deepEqual(readOdt(toOdt(doc).data).doc.blocks, doc.blocks);
});

test('lines with a box, items with one and box bullets are checklists; ours comes back as it was', () => {
  const checks = (...got) => ({ type: 'list', items: got.map(([checked, words]) => ({ content: [text(words)], checked })), task: true });
  assert.deepEqual(read(p('☐ Milk') + p('☒ Bread') + p('Words') + p('☑ Tea')).blocks, [checks([false, 'Milk'], [true, 'Bread']), { type: 'paragraph', content: [text('Words')] }, checks([true, 'Tea'])]);
  assert.deepEqual(read(list(items('Call', 'Write'), '', 'Boxes')).blocks, [checks([false, 'Call'], [false, 'Write'])]);
  assert.deepEqual(read(list(items('☐ Call', 'Write'), '', 'Dots')).blocks, [{ type: 'list', items: [{ content: [text('☐ Call')] }, { content: [text('Write')] }] }]);
  assert.deepEqual(read(p('☐ Yes ☒ No')).blocks, [{ type: 'paragraph', content: [text('☐ Yes ☒ No')] }]);
  const doc = { blocks: [checks([true, 'Pack'], [false, 'Row'])] };
  assert.deepEqual(readOdt(toOdt(doc).data).doc.blocks, doc.blocks);
});

test('Preformatted Text is one code block with its indent and empty lines; a line of other words ends it', () => {
  const pre = (inner) => p(inner, 'P1');
  assert.deepEqual(read(pre('if x:') + pre('<text:s text:c="4"/>go()') + pre('') + pre('<text:tab/>end') + p('Words') + pre('more') + pre('') + p('Last')).blocks, [
    { type: 'code', value: 'if x:\n    go()\n\n\tend' },
    { type: 'paragraph', content: [text('Words')] },
    { type: 'code', value: 'more' },
    { type: 'paragraph', content: [text('Last')] },
  ]);
  const doc = { blocks: [{ type: 'code', value: 'if x:\n    go()\n\nend' }, { type: 'code', value: 'b' }] };
  assert.deepEqual(readOdt(toOdt(doc).data).doc.blocks, doc.blocks);
});

test('a list that goes on from none is a list of its own', () => {
  assert.equal(shape(read(`<text:list${GOES_ON}>${items('x')}</text:list>`).blocks), '- x');
  assert.equal(shape(read(list(items('A'), ' text:continue-list="none"') + list(items('B'), GOES_ON)).blocks), '1 A | 2 B');
});

test('many lists that go on, and many preformatted lines, are read within a second', () => {
  const got = underBudget(1000, () => read((list(items('x'), GOES_ON) + p('w')).repeat(4_000) + p('y', 'P1').repeat(4_000)));
  assert.equal(got.blocks.length, 8_001);
  assert.equal(got.blocks[7_998].start, 4_000);
});
