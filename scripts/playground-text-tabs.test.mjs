// The playground's text tabs come from the formats table: every text format a browser can write
// (packages/cli/text-formats.js, rows of packages/cli/formats.js) is a tab showing its writer's
// output, with Copy and a Download named by the table's extension and media type, and a row added
// to the table is a tab with no other edit. Binary formats (docx) are not tabs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORMATS } from '../packages/cli/formats.js';
import { TEXT_FORMATS } from '../packages/cli/text-formats.js';
import { copyOf, downloadOf, textTabsOf, writerRowsOf } from './playground/outputs.js';

// Synthetic.
const doc = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides & times' },
    { type: 'paragraph', text: 'Boats wait for the *high* tide.' },
    { type: 'code', lang: 'sh', value: 'make tide' },
  ],
};

test('the text tabs are the browser-safe text formats of the formats table, in the playground order', () => {
  const textRows = FORMATS.filter((row) => row.file);
  assert.deepEqual(textRows, TEXT_FORMATS, 'every row with a text download is one of text-formats.js, in formats.js');
  assert.ok(!textRows.some((row) => row.binary), 'no binary format is a tab');
  assert.ok(!textRows.some((row) => ['docx', 'ipynb', 'html', 'slides'].includes(row.name)));
  const tabs = textTabsOf();
  assert.deepEqual(tabs.map(([name]) => name).sort(), TEXT_FORMATS.map((row) => row.name).sort());
  // The tabs when text-formats.js was a hand-kept list, in the playground's order; a writer file with a
  // label added since is a tab too, anywhere among them, under its label.
  const was = [
    ['email', 'Email'],
    ['markdown', 'Markdown'],
    ['text', 'Text'],
    ['latex', 'LaTeX'],
    ['confluence', 'Confluence'],
    ['man', 'Man page'],
    ['wikitext', 'Wikitext'],
    ['rst', 'reStructuredText'],
    ['org', 'Org'],
    ['asciidoc', 'AsciiDoc'],
  ];
  assert.deepEqual(tabs.filter(([name]) => was.some(([n]) => n === name)), was);
  for (const row of TEXT_FORMATS) assert.ok(tabs.some(([name, label]) => name === row.name && label === row.label), row.name);
});

test("each writer tab shows that row's writer output, as render --format prints it", () => {
  const rows = writerRowsOf();
  const was = ['latex', 'confluence', 'man', 'wikitext', 'rst', 'org', 'asciidoc'];
  assert.deepEqual(rows.map((row) => row.name).filter((name) => was.includes(name)), was);
  assert.deepEqual(rows.map((row) => row.name), TEXT_FORMATS.map((row) => row.name).filter((name) => !['markdown', 'text', 'email'].includes(name)));
  for (const row of rows) {
    const text = row.write(doc);
    assert.equal(typeof text, 'string', row.name);
    assert.match(text, /tides/i, `${row.name} shows the heading`);
    assert.equal(text, FORMATS.find((r) => r.name === row.name).write(doc), `${row.name}: the table's own writer`);
  }
});

test("Download saves each text tab with the table's extension and media type, Copy copies it", () => {
  for (const row of TEXT_FORMATS) {
    const view = { [row.name]: `${row.name} output\n` };
    assert.deepEqual(downloadOf(row.name, view, '{}', undefined, doc), { name: `harbour-guide.${row.file[0]}`, type: row.file[1], text: view[row.name] }, row.name);
    assert.equal(copyOf(row.name, view, '{}').text, view[row.name], row.name);
    assert.equal(downloadOf(row.name, { [row.name]: '' }, '{}', undefined, doc), null, `${row.name}: an empty tab saves nothing`);
  }
  const names = Object.fromEntries(TEXT_FORMATS.map((row) => [row.name, row.file[0]]));
  // The tabs' endings when text-formats.js was a hand-kept list; a tab added since saves with its file's own.
  const was = { markdown: 'md', text: 'txt', email: 'html', latex: 'tex', confluence: 'xml', man: '1', wikitext: 'wiki', rst: 'rst', org: 'org', asciidoc: 'adoc' };
  assert.deepEqual(Object.fromEntries(Object.entries(names).filter(([name]) => Object.hasOwn(was, name))), was);
  assert.deepEqual(copyOf('asciidoc', { asciidoc: 'x' }, '{}'), { label: 'AsciiDoc', text: 'x' });
  assert.deepEqual(copyOf('confluence', { confluence: 'x' }, '{}'), { label: 'Confluence storage format', text: 'x' });
  assert.equal(downloadOf('docx', { docx: 'x' }, '{}', undefined, doc), null, 'no Word tab');
});

test('a row added to the table is a tab, with its writer, Copy and Download, with no other edit', () => {
  const dummy = { name: 'shout', label: 'Shout', file: ['shout', 'text/x-shout;charset=utf-8'], write: (d) => `${d.title.toUpperCase()}\n` };
  const rows = [...TEXT_FORMATS, dummy];
  assert.deepEqual(textTabsOf(rows).at(-1), ['shout', 'Shout']);
  assert.deepEqual(textTabsOf(rows).slice(0, -1), textTabsOf());
  const row = writerRowsOf(rows).at(-1);
  assert.equal(row, dummy);
  const view = { shout: row.write(doc) };
  assert.equal(view.shout, 'HARBOUR GUIDE\n');
  assert.deepEqual(downloadOf('shout', view, '{}', undefined, doc, rows), { name: 'harbour-guide.shout', type: 'text/x-shout;charset=utf-8', text: 'HARBOUR GUIDE\n' });
  assert.deepEqual(copyOf('shout', view, '{}', rows), { label: 'Shout', text: 'HARBOUR GUIDE\n' });
  assert.equal(downloadOf('shout', view, '{}', undefined, doc), null, 'not a tab of the real table');
});
