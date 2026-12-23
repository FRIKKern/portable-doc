// The playground's one table of file types (file-types.js): a small file of each ending with a browser
// importer goes in by Open file or a drop as the doc `portable-doc import` makes of it, its notices in the
// status (AsciiDoc, reStructuredText, wikitext, OPML, Quarto, DocBook, plain text, RTF, Jira, gemtext, DITA and a Zim page too, from import's table);
// an .epub, a .docx or a feed names the command instead;
// Open file's accept list is the table's; and the importers bundle with no Node built-in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { fromAsciiDoc, fromBBCode, fromBibtex, fromCanvas, fromConfluence, fromDita, fromDocBook, fromGemtext, fromJira, fromLatex, fromOpml, fromPlainText, fromQuarto, fromRst, fromRtf, fromTypst, fromWikitext, fromZim } from '@portable-doc/text';
import { convert, convertHtml, convertOrg, importText } from '../packages/cli/commands/import.js';
import { INPUT_FORMATS } from '../packages/cli/import-formats.js';
import { readCsv } from '../packages/cli/csv-import.js';
import { readNotebook } from '../packages/cli/notebook-import.js';
import { bundlePlayground } from './playground/build.mjs';
import { ACCEPT, FILE_TYPES, OPEN_LABEL, fileTypeOf } from './playground/file-types.js';
import { MAX_DOC_BYTES } from './playground/share.js';
import { WAYS_IN, enter } from './playground/ways-in.js';

const HTML = '<!doctype html><html><head><title>Sales</title></head><body><h1>Sales</h1><p>Some <em>words</em>.</p></body></html>';
const CONFLUENCE = '<h1>Sales</h1><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Look here.</p></ac:rich-text-body></ac:structured-macro>';
const DOCBOOK = '<article xmlns="http://docbook.org/ns/docbook" version="5.0"><title>Sales</title><section><title>Q1</title><para>Some <emphasis>words</emphasis>.</para></section></article>';
const OPML = '<?xml version="1.0"?>\n<opml version="2.0"><head><title>Sales</title></head><body><outline text="Q1"><outline text="Some words"/></outline></body></opml>\n';
const NOTEBOOK = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: 'markdown', metadata: {}, source: '# Sales\n\nSome *words*.' }] });

// Each file, what the status says it was made from, and the { doc, notices } the command line makes of it.
const FILES = [
  { name: 'notes.md', from: 'the Markdown', text: '# Sales\n\nSome *words*.\n', cli: (t) => convert(t) },
  { name: 'notes.markdown', from: 'the Markdown', text: '---\ntitle: Sales\n---\n\nSome *words*.\n', cli: (t) => convert(t) },
  { name: 'notes.mdx', from: 'the MDX', text: "import Chart from './chart'\n\n# Sales\n\nSome *words*.\n", cli: (t) => convert(t, false, true), first: 'mdx_esm_dropped at line 1' },
  { name: 'page.HTML', from: 'the page', text: HTML, cli: (t) => convertHtml(t) },
  { name: 'page.htm', from: 'the page', text: HTML, cli: (t) => convertHtml(t) },
  { name: 'sales.ipynb', from: 'the notebook', text: NOTEBOOK, cli: (t) => readNotebook(t, { images: 'sales' }) },
  { name: 'notes.org', from: 'the Org file', text: '#+TITLE: Sales\n\n* Q1\n\nSome /words/.\n', cli: (t) => convertOrg(t) },
  { name: 'paper.tex', from: 'the LaTeX', text: '\\documentclass{article}\n\\title{Sales}\n\\begin{document}\n\\section{Q1}\nSome \\emph{words}.\n\\end{document}\n', cli: (t) => convertOrg(t, false, fromLatex) },
  { name: 'notes.adoc', from: 'the AsciiDoc', text: '= Sales\n\n== Q1\n\nSome _words_.\n\nifdef::env-github[]\n', cli: (t) => convertOrg(t, false, fromAsciiDoc), first: 'asciidoc_kept_as_text at line 7' },
  { name: 'notes.asciidoc', from: 'the AsciiDoc', text: '= Sales\n\nSome *words*.\n', cli: (t) => convertOrg(t, false, fromAsciiDoc) },
  { name: 'notes.rst', from: 'the reStructuredText', text: 'Sales\n=====\n\nSome *words*.\n\n.. list-table::\n\n   * - Bean\n     - Water early.\n\n       Shade at noon.\n', cli: (t) => convertOrg(t, false, fromRst), first: 'rst_kept_as_text at line 6' },
  { name: 'Sales.wiki', from: 'the wikitext', text: "= Sales =\n\nSome ''words'' and {{lang|fr|bonjour}}.\n", cli: (t) => convertOrg(t, false, fromWikitext), first: 'wikitext_template_kept at line 3' },
  { name: 'Sales.MEDIAWIKI', from: 'the wikitext', text: "== Q1 ==\n\nSome '''words'''.\n", cli: (t) => convertOrg(t, false, fromWikitext) },
  { name: 'counts.csv', from: 'the table', text: 'Name,Count\nA,1\nB\n', cli: (t) => readCsv(t, 'counts.csv'), first: 'csv_rows_padded at line 3' },
  { name: 'counts.tsv', from: 'the table', text: 'Name\tCount\nA\t1\n', cli: (t) => readCsv(t, 'counts.tsv') },
  { name: 'page.confluence', from: 'the Confluence page', text: CONFLUENCE, cli: (t) => convertOrg(t, false, fromConfluence) },
  { name: 'page.xml', from: 'the Confluence page', text: CONFLUENCE, cli: (t) => convertOrg(t, false, fromConfluence) },
  { name: 'notes.markdown', from: 'the Markdown', text: '# Sales\n', cli: (t) => convert(t) },
  { name: 'guide.dbk', from: 'the DocBook 5', text: DOCBOOK, cli: (t) => convertOrg(t, false, fromDocBook) },
  { name: 'guide.xml', from: 'the DocBook 5', text: DOCBOOK, cli: (t) => convertOrg(t, false, fromDocBook) },
  { name: 'plan.opml', from: 'the OPML outline', text: OPML, cli: (t) => convertOrg(t, false, fromOpml) },
  { name: 'report.qmd', from: 'the Quarto document', text: '---\ntitle: Sales\n---\n\n## Q1\n\nSome *words*.\n', cli: (t) => convertOrg(t, false, fromQuarto) },
  { name: 'notes.txt', from: 'the Plain text note', text: 'Sales\n\nSome words.\n', cli: (t) => convertOrg(t, false, fromPlainText) },
  { name: 'Sales.txt', from: 'the Zim wiki page', text: 'Content-Type: text/x-zim-wiki\n\n====== Sales ======\nSome //words//.\n', cli: (t) => convertOrg(t, false, (s) => fromZim(s, undefined, { page: 'Sales' })) },
  { name: 'notes.rtf', from: 'the RTF document', text: '{\\rtf1\\ansi {\\pict 00}Sales\\par Some {\\i words}.\\par}', cli: (t) => convertOrg(t, false, fromRtf), first: 'rtf_object_skipped at line 1' },
  { name: 'post.bbcode', from: 'the BBCode forum post', text: '[b]Sales[/b]\n\nSome [i]words[/i] in [color=red]red[/color].\n', cli: (t) => convertOrg(t, false, fromBBCode), first: 'markup_kept_as_text at line 3' },
  { name: 'post.bb', from: 'the BBCode forum post', text: '[quote="Ana"]Some words.[/quote]\n', cli: (t) => convertOrg(t, false, fromBBCode) },
  { name: 'refs.bib', from: 'the BibTeX references', text: '@article{lamport1986, author = {Leslie Lamport}, title = {LaTeX}, journal = {Notes}, year = 1986}\n', cli: (t) => convertOrg(t, false, fromBibtex) },
  { name: 'issue.jira', from: 'the Jira wiki markup', text: 'h1. Sales\n\nSome _words_. {toc}\n', cli: (t) => convertOrg(t, false, fromJira), first: 'markup_kept_as_text at line 3' },
  { name: 'capsule.gmi', from: 'the Gemini gemtext page', text: '# Sales\n\nSome words.\n=> gemini://example.org/words words\n', cli: (t) => convertOrg(t, false, fromGemtext) },
  { name: 'index.gemini', from: 'the Gemini gemtext page', text: '## Sales\n* one\n> two\n', cli: (t) => convertOrg(t, false, fromGemtext) },
  { name: 'paper.typ', from: 'the Typst document', text: '= Sales\n\nSome _words_.\n', cli: (t) => convertOrg(t, false, fromTypst) },
  { name: 'page.dita', from: 'the DITA topic', text: '<topic id="s"><title>Sales</title><body><p>Some <i>words</i>.</p></body></topic>', cli: (t) => convertOrg(t, false, fromDita) },
  { name: 'board.canvas', from: 'the Obsidian JSON Canvas', text: '{"nodes":[{"id":"g","type":"group","label":"Sales","x":0,"y":0,"width":400,"height":300},{"id":"a","type":"text","text":"Some _words_.","x":20,"y":40,"width":200,"height":60}]}', cli: (t) => convertOrg(t, false, (x) => fromCanvas(x, undefined, { title: 'board' })) },
];

// A format added since by its file alone (packages/text/formats/, packages/cli/import-formats/) brings its
// own file here: its `sample`, under each of its endings the files above leave out, read as import reads it.
const COVERED = new Set(FILES.map(({ name }) => /\.([^.]+)$/.exec(name)[1].toLowerCase()));
for (const row of INPUT_FORMATS.filter((r) => r.browser && r.read)) {
  for (const end of row.ends.filter((e) => !COVERED.has(e))) {
    assert.equal(typeof row.sample, 'string', `${row.id}: a browser format whose .${end} has no file above gives its format a \`sample\``);
    FILES.push({ name: `sample.${end}`, from: `the ${row.name}`, text: row.sample, cli: (t) => importText(`sample.${end}`, t) });
  }
}

// The status the file way gives, as the Markdown way words it.
function said(name, from, { doc, notices }) {
  const n = doc.blocks.length;
  const made = `Opened ${name}. Made a doc of ${n} ${n === 1 ? 'block' : 'blocks'} from ${from}.`;
  const [first] = notices;
  if (!first) return made;
  return `${made} ${notices.length} ${notices.length === 1 ? 'notice' : 'notices'}, the first ${first.code}${first.cell ? ` in cell ${first.cell}` : ''}${first.line ? ` at line ${first.line}` : ''}.`;
}

for (const { name, from, text, cli, first } of FILES) {
  test(`${name} goes in as the doc portable-doc import makes of it, its notices in the status`, async () => {
    const want = cli(text);
    const taken = await WAYS_IN.file(new File([text], name));
    assert.deepEqual(JSON.parse(taken.text), want.doc);
    assert.equal(taken.status, said(name, from, want));
    if (first) assert.ok(taken.status.endsWith(`1 notice, the first ${first}.`), taken.status);
  });
}

test('every ending in the table with a browser importer has a file above', () => {
  const covered = new Set(FILES.flatMap(({ name }) => /\.([^.]+)$/.exec(name)[1].toLowerCase()));
  for (const type of FILE_TYPES) for (const end of type.ends) if (type.read) assert.ok(covered.has(end), `.${end} has a file`);
  assert.equal(fileTypeOf('a.CSV'), fileTypeOf('b.tsv'));
  assert.equal(fileTypeOf('notes.pages'), undefined);
});

test('an .epub, a .docx or a feed names the command line import, even over the cap, and the doc stays', async () => {
  const epub = await enter('file', new File(['PK'], 'book.epub'), 'kept');
  assert.equal(epub.entered, false);
  assert.equal(epub.text, 'kept');
  assert.equal(epub.status, 'book.epub: the playground cannot open it, as it is a zip, which only the command line opens; import it with portable-doc import book.epub -o book.json. The editor still holds your doc.');
  const big = await enter('file', { name: 'My report.DOCX', size: MAX_DOC_BYTES + 1, text: () => Promise.reject(new Error('not read')) }, 'kept');
  assert.equal(big.status, 'My report.DOCX: the playground cannot open it, as it is a zip, which only the command line opens; import it with portable-doc import "My report.DOCX" -o "My report.json". The editor still holds your doc.');
  const feed = await enter('file', new File(['<?xml version="1.0"?>\n<rss version="2.0"><channel><title>News</title></channel></rss>'], 'news.xml'), 'kept');
  assert.equal(feed.entered, false);
  assert.match(feed.status, /^news\.xml: the playground cannot open it, as only the command line reads it; import it with portable-doc import news\.xml -o news\.json/);
});

test("Open file's accept list and label are the table's endings with a browser importer", () => {
  const ends = FILE_TYPES.filter((type) => !type.cli).flatMap((type) => type.ends);
  assert.deepEqual(ACCEPT.split(',').filter((a) => a.startsWith('.')), ends.map((end) => `.${end}`));
  for (const end of ['.json', '.md', '.mdx', '.html', '.ipynb', '.org', '.tex', '.adoc', '.asciidoc', '.rst', '.wiki', '.mediawiki', '.csv', '.tsv', '.xml']) assert.ok(ACCEPT.split(',').includes(end), end);
  assert.doesNotMatch(ACCEPT, /\.epub|\.docx/);
  assert.match(OPEN_LABEL, /^Open a \.json, \.md, .* or \.\w+ file$/);
});

test('the CSV, AsciiDoc, reStructuredText and wikitext readers the playground bundles import no Node built-in, and the bundle builds', () => {
  for (const file of ['cli/csv-read.js', 'text/asciidoc-import.js', 'text/rst-import.js', 'text/wikitext-import.js']) {
    const source = fs.readFileSync(new URL(`../packages/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:|\bBuffer\b|\bprocess\./, file);
  }
  // A browser build cannot resolve a node: import, so the bundle building at all is the proof.
  const bundle = bundlePlayground().toString('utf8');
  for (const code of ['csv_rows_padded', 'mdx_esm_dropped', 'asciidoc_kept_as_text', 'rst_kept_as_text', 'wikitext_template_kept']) assert.ok(bundle.includes(code), `${code} is in the bundle`);
});

const pages = [];
after(() => pages.forEach((window) => window.close()));

test('a .csv dropped on the editor of the bundled page goes in with its status, and Open file offers the table', async () => {
  const bundle = bundlePlayground().toString('utf8');
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify([{ id: 'tiny', group: 'Block types', label: 'A tiny doc', doc: { blocks: [{ type: 'divider' }] } }]);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundle);
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what()}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  await until(area, () => 'the editor');
  const input = document.querySelector('input[type="file"]');
  assert.equal(input.getAttribute('accept'), ACCEPT);
  assert.equal(input.getAttribute('aria-label'), OPEN_LABEL);
  const { name, from, text, cli } = FILES.find((file) => file.name === 'counts.csv');
  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [new File([text], name)], types: ['Files'] } });
  area().dispatchEvent(drop);
  const status = () => document.querySelector('.pg-status').textContent;
  const want = said(name, from, cli(text));
  await until(() => status() === want, () => `the CSV status, not "${status()}"`);
  assert.deepEqual(JSON.parse(area().value), cli(text).doc);
});
