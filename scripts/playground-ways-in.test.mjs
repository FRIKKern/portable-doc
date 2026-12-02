// The playground's Open file and drop take a file in every format `portable-doc import` reads with an
// importer a page can bundle, through one table (FILE_TYPES in ways-in.js): each goes in as the doc its
// importer gives, with the notice count in the status; an EPUB or Word file says to use the command line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromLatex, fromOrg, readHtml } from '@portable-doc/text';
import { readCsv } from '../packages/cli/csv-import.js';
import { bundlePlayground } from './playground/build.mjs';
import { docFromImport, docFromMarkdown, docFromMdx, docFromNotebook } from './playground/outputs.js';
import { FILE_TYPES, OPEN_ACCEPT, WAYS_IN, enter } from './playground/ways-in.js';

const NOTEBOOK = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Sales\n', '\n', 'Up this year.'] }] });
const HTML = '<html><head><title>Page</title></head><body><h1>Hi</h1><p>A <em>page</em>.</p></body></html>';

// Each format with a browser importer: a small file, and the doc that importer makes of it.
const FILES = [
  { name: 'notes.md', text: '# Notes\n\nIntro\n', doc: (t) => docFromMarkdown(t), from: 'the Markdown' },
  { name: 'notes.markdown', text: '---\ntitle: Notes\n---\n\nIntro\n', doc: (t) => docFromMarkdown(t), from: 'the Markdown' },
  { name: 'page.mdx', text: "import X from './x'\n\n# Page\n\n<Tabs><TabItem label=\"A\">Hi</TabItem></Tabs>\n", doc: (t) => docFromMdx(t), from: 'the MDX' },
  { name: 'sales.ipynb', text: NOTEBOOK, doc: (t) => docFromNotebook(t), from: 'the notebook' },
  { name: 'page.html', text: HTML, doc: (t) => docFromImport({ doc: { title: readHtml(t).title, blocks: readHtml(t).blocks }, notices: readHtml(t).notices }, ''), from: 'the HTML page' },
  { name: 'page.HTM', text: HTML, doc: (t) => docFromImport({ doc: { title: readHtml(t).title, blocks: readHtml(t).blocks }, notices: readHtml(t).notices }, ''), from: 'the HTML page' },
  { name: 'plan.org', text: '#+TITLE: Plan\n* Step\n:PROPERTIES:\n:ID: one\n:END:\nDo it.\n', doc: (t) => docFromImport(fromOrg(t), ''), from: 'the Org file' },
  { name: 'paper.tex', text: '\\title{Paper}\n\\begin{document}\n\\section{Intro}\nWords \\weird{here}.\n\\end{document}\n', doc: (t) => docFromImport(fromLatex(t), ''), from: 'the LaTeX' },
  { name: 'data.csv', text: 'Name,Count\nA,1\nB\n', doc: (t) => docFromImport(readCsv(t, 'data.csv'), ''), from: 'the table' },
  { name: 'data.tsv', text: 'Name\tCount\nA\t1\n', doc: (t) => docFromImport(readCsv(t, 'data.tsv'), ''), from: 'the table' },
];

/** The status the file way gives for `made` from `from`, as the Markdown way says it. */
function statusOf(name, made, from) {
  const said = `Opened ${name}. Made a doc of ${made.blocks} ${made.blocks === 1 ? 'block' : 'blocks'} from ${from}.`;
  const [first] = made.notices;
  if (!first) return said;
  const n = made.notices.length;
  return `${said} ${n} ${n === 1 ? 'notice' : 'notices'}, the first ${first.code}${first.cell ? ` in cell ${first.cell}` : ''}${first.line ? ` at line ${first.line}` : ''}.`;
}

for (const file of FILES) {
  test(`a ${file.name} file goes in as the doc its importer gives, the notice count in the status`, async () => {
    const made = file.doc(file.text);
    assert.equal(made.error, undefined);
    const taken = await enter('file', new File([file.text], file.name), 'kept');
    assert.equal(taken.entered, true, taken.status);
    assert.equal(taken.text, made.text);
    assert.equal(taken.status, statusOf(file.name, made, file.from));
  });
}

test('the import notices show: a short CSV row is one notice at its line', async () => {
  assert.equal((await WAYS_IN.file(new File(['Name,Count\nA,1\nB\n'], 'data.csv'))).status, 'Opened data.csv. Made a doc of 1 block from the table. 1 notice, the first csv_rows_padded at line 3.');
  assert.equal(JSON.parse((await WAYS_IN.file(new File(['a,b\n'], 'Sales.CSV'))).text).title, 'Sales', 'the file name is the title, as import gives it');
});

test('an EPUB or Word file says to use portable-doc import, and the doc stays', async () => {
  const book = await enter('file', new File(['PK'], 'book.epub'), 'kept');
  assert.equal(book.entered, false);
  assert.equal(book.text, 'kept');
  assert.equal(book.status, 'book.epub is an EPUB book, which the playground cannot open; import it with portable-doc import book.epub -o book.json. The editor still holds your doc.');
  assert.match((await enter('file', new File(['PK'], 'Report.DOCX'), 'kept')).status, /^Report\.DOCX is a Word file, .*portable-doc import Report\.DOCX -o Report\.json\./);
});

test('every row of the table is an importer or names the command line, and the Open dialog accepts each importer', () => {
  for (const [ending, type] of Object.entries(FILE_TYPES)) {
    assert.ok(ending === 'json' || typeof type.read === 'function' || typeof type.cli === 'string', ending);
    assert.equal(OPEN_ACCEPT.split(',').includes(`.${ending}`), !type.cli, `.${ending} in the accept list`);
  }
  for (const file of FILES) assert.ok(OPEN_ACCEPT.split(',').includes(file.name.slice(file.name.lastIndexOf('.')).toLowerCase()), file.name);
});

test('the playground bundles with every importer in it and no node: import', () => {
  // esbuild for the browser cannot resolve a node: import, so the bundle building at all is the proof.
  const bundle = bundlePlayground().toString('utf8');
  for (const code of ['csv_rows_padded', 'org_drawer_dropped', 'latex_command_kept_as_text', 'mdx_esm_dropped']) assert.ok(bundle.includes(code), `the bundle has ${code}`);
  assert.doesNotMatch(bundle, /\bfrom\s*["']node:|require\(["']node:/);
});
