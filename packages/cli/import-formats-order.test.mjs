// SPDX-License-Identifier: Apache-2.0
// The order import tells its formats apart by, each format's row, and the format it picks for a file by
// its ending and text, pinned as they were when the formats were one hand-kept table. Each format is
// now one file (packages/text/formats/, packages/cli/import-formats/), loaded by its `order`; these
// pins hold the formats that were in that table, so a format added since may sit anywhere among them
// and needs no edit here. A change to an ending an older format reads (a new .xml or .json root rule)
// shows up here by name.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { fromFormats } from './commands/convert.js';
import { TEXT_ENDINGS, importText } from './commands/import.js';
import { INPUT_FORMATS, TEXT_READS, formatOf } from './import-formats.js';

// The table's order on main before the move, which formatOf picks by among rows sharing an ending.
const ORDER = ['markdown', 'html', 'notebook', 'asciidoc', 'rst', 'mdx', 'csv', 'tsv', 'org', 'latex', 'feed', 'confluence', 'wikitext', 'opml', 'quarto', 'docbook', 'text', 'zim', 'rtf', 'bibtex', 'bbcode', 'jira', 'gemtext', 'canvas', 'typst', 'dita', 'epub', 'docx', 'odt', 'xlsx', 'pptx', 'mhtml', 'enex', 'bear', 'textbundle', 'scrivener', 'sidebar-site', 'github-wiki', 'joplin', 'keep', 'zettel', 'medium', 'notion'];

// Each row as it was, but its functions: `read` and `root` say only whether the row has one.
const ROWS = {
  markdown: { name: 'Markdown (GFM)', ends: ['md', 'markdown'], text: true, browser: true, read: true },
  html: { name: 'HTML page', ends: ['html', 'htm'], text: true, browser: true, read: true },
  notebook: { from: 'ipynb', name: 'Jupyter notebook', ends: ['ipynb'], text: true, browser: true, read: true },
  asciidoc: { name: 'AsciiDoc', ends: ['adoc', 'asciidoc'], text: true, browser: true, read: true },
  rst: { name: 'reStructuredText', ends: ['rst'], text: true, browser: true, read: true },
  mdx: { name: 'MDX', ends: ['mdx'], text: true, browser: true, read: true },
  csv: { name: 'CSV table', ends: ['csv'], text: true, browser: true, read: true },
  tsv: { name: 'TSV table', ends: ['tsv'], text: true, browser: true, read: true },
  org: { name: 'Emacs Org', ends: ['org'], text: true, browser: true, read: true },
  latex: { name: 'LaTeX article', ends: ['tex'], text: true, browser: true, read: true },
  feed: { name: 'RSS or Atom feed', ends: ['rss', 'atom', 'xml'], root: true, module: 'feed-import.js', is: 'isFeed', run: 'runFeed' },
  confluence: { name: 'Confluence storage format', ends: ['confluence', 'xml'], root: true, browser: true, read: true },
  wikitext: { name: 'MediaWiki page', ends: ['wiki', 'mediawiki'], text: true, browser: true, read: true },
  opml: { name: 'OPML outline', ends: ['opml'], text: true, browser: true, read: true },
  quarto: { name: 'Quarto document', ends: ['qmd'], text: true, browser: true, read: true },
  docbook: { name: 'DocBook 5', ends: ['dbk', 'xml'], root: true, browser: true, read: true },
  text: { name: 'Plain text note', ends: ['txt'], browser: true, read: true },
  zim: { name: 'Zim wiki page', ends: ['txt'], root: true, browser: true, read: true },
  rtf: { name: 'RTF document', ends: ['rtf'], text: true, browser: true, read: true },
  bibtex: { name: 'BibTeX references', ends: ['bib'], text: true, browser: true, read: true },
  bbcode: { name: 'BBCode forum post', ends: ['bbcode', 'bb'], text: true, browser: true, read: true },
  jira: { name: 'Jira wiki markup', ends: ['jira'], text: true, browser: true, read: true },
  gemtext: { name: 'Gemini gemtext page', ends: ['gmi', 'gemini'], text: true, browser: true, read: true },
  canvas: { name: 'Obsidian JSON Canvas', ends: ['canvas'], text: true, browser: true, read: true },
  typst: { name: 'Typst document', ends: ['typ'], text: true, browser: true, read: true },
  dita: { name: 'DITA topic', ends: ['dita'], text: true, browser: true, read: true },
  epub: { name: 'EPUB book', ends: ['epub'], module: 'epub-import.js', is: 'isEpub', run: 'runEpub', owns: { flags: ['split'], said: '--split goes with an EPUB book' } },
  docx: { name: 'Word file', ends: ['docx'], module: 'docx-import.js', is: 'isDocx', run: 'runDocx' },
  odt: { name: 'OpenDocument text', ends: ['odt'], module: 'odt-import.js', is: 'isOdt', run: 'runOdt' },
  xlsx: { name: 'Excel workbook', ends: ['xlsx'], module: 'xlsx-import.js', is: 'isXlsx', run: 'runXlsx', owns: { flags: ['sheet', 'allSheets', 'noHead'], said: '--sheet, --all-sheets and --no-head go with an Excel .xlsx workbook' } },
  pptx: { name: 'PowerPoint deck', ends: ['pptx'], module: 'pptx-import.js', is: 'isPptx', run: 'runPptx', owns: { flags: ['hidden'], said: '--hidden goes with a PowerPoint .pptx deck' } },
  mhtml: { name: 'MHTML web archive', ends: ['mhtml', 'mht'], module: 'mhtml-import.js', is: 'isMhtml', run: 'runMhtml' },
  enex: { name: 'Evernote export', ends: ['enex'], module: 'enex-import.js', is: 'isEnex', run: 'runEnex' },
  bear: { name: 'Bear backup', ends: ['bear2bk'], module: 'bear-import.js', is: 'isBear', run: 'runBear' },
  textbundle: { name: 'TextBundle or TextPack', ends: ['textbundle', 'textpack'], module: 'textbundle-import.js', is: 'isTextBundle', run: 'runTextBundle' },
  scrivener: { name: 'Scrivener project (.scriv)', ends: [], folder: true, module: 'scrivener-import.js', is: 'isScrivener', run: 'runScrivener', owns: { flags: ['research'], said: '--research goes with a Scrivener .scriv project' } },
  'sidebar-site': { name: 'Docsify or VuePress site', ends: [], folder: true, module: 'sidebar-site-import.js', is: 'isSidebarSite', run: 'runSidebarSite' },
  'github-wiki': { name: 'GitHub or GitLab wiki clone', ends: [], folder: true, module: 'github-wiki-import.js', is: 'isWiki', run: 'runWiki' },
  joplin: { name: 'Joplin export folder', ends: [], folder: true, module: 'joplin-import.js', is: 'isJoplin', run: 'runJoplin' },
  keep: { name: 'Google Keep export folder', ends: [], folder: true, module: 'keep-import.js', is: 'isKeep', run: 'runKeep' },
  zettel: { name: 'Zettelkasten folder', ends: [], folder: true, module: 'zettel-import.js', is: 'isZettel', run: 'runZettel', owns: { flags: ['keepIds', 'keepWikilinks'], said: '--keep-ids and --keep-wikilinks go with a Zettelkasten folder' } },
  medium: { name: 'Medium export folder', ends: [], folder: true, module: 'medium-import.js', is: 'isMedium', run: 'runMedium', owns: { flags: ['drafts'], said: '--drafts goes with a Medium export folder' } },
  notion: { name: 'Notion export folder', ends: [], folder: true },
};

// The texts each file name below is tried with.
const TEXTS = {
  empty: '',
  markdown: '# Notes\n\nPack *water*.\n',
  rss: '<?xml version="1.0"?>\n<!-- a feed -->\n<rss version="2.0"><channel><title>News</title></channel></rss>\n',
  atom: '<feed xmlns="http://www.w3.org/2005/Atom"><title>News</title></feed>',
  confluence: '<p>Hi</p><ac:structured-macro ac:name="info"/>',
  docbook: '<article xmlns="http://docbook.org/ns/docbook" version="5.0"><title>Guide</title><para>Run it.</para></article>\n',
  zim: 'Content-Type: text/x-zim-wiki\n\n====== Hi ======\n',
  zimLate: 'Notes\n\nContent-Type: text/x-zim-wiki\n',
  doc: '{"title":"Doc","blocks":[]}',
  openapi: '{"openapi":"3.0.0","info":{"title":"API","version":"1"},"paths":{}}',
  roam: '[{"title":"Page","children":[]}]',
};

// The format picked for the shared endings, by formatOf over the whole table and over the rows read from
// text (MCP, diff), as `<all> <text rows>`, '-' for none (import reads it as Markdown). Each text in TEXTS order.
const CHOICE = {
  'doc.xml': ['- -', '- -', 'feed -', 'feed -', 'confluence confluence', 'docbook docbook', '- -', '- -', '- -', '- -', '- -'],
  'doc.XML': ['- -', '- -', 'feed -', 'feed -', 'confluence confluence', 'docbook docbook', '- -', '- -', '- -', '- -', '- -'],
  'doc.dbk': Array(11).fill('docbook docbook'),
  'doc.confluence': ['- -', '- -', '- -', '- -', 'confluence confluence', '- -', '- -', '- -', '- -', '- -', '- -'],
  'doc.rss': Array(11).fill('feed -'),
  'doc.txt': ['text text', 'text text', 'text text', 'text text', 'text text', 'text text', 'zim zim', 'text text', 'text text', 'text text', 'text text'],
  'data/pages/ns/start.txt': ['text text', 'text text', 'text text', 'text text', 'text text', 'text text', 'zim zim', 'text text', 'text text', 'text text', 'text text'],
  // An OpenAPI 3 description's .json is the openapi format's, by its root; every other .json text is still no row's.
  'doc.json': ['- -', '- -', '- -', '- -', '- -', '- -', '- -', '- -', '- -', 'openapi openapi', '- -'],
  'doc.JSON': ['- -', '- -', '- -', '- -', '- -', '- -', '- -', '- -', '- -', 'openapi openapi', '- -'],
};

// Every ending of the rows above, and the shared ones in capitals: the names the digest below is taken over.
const ENDINGS = ['md', 'markdown', 'html', 'htm', 'ipynb', 'adoc', 'asciidoc', 'rst', 'mdx', 'csv', 'tsv', 'org', 'tex', 'rss', 'atom', 'xml', 'confluence', 'wiki', 'mediawiki', 'opml', 'qmd', 'dbk', 'txt', 'rtf', 'bib', 'bbcode', 'bb', 'jira', 'gmi', 'gemini', 'canvas', 'typ', 'dita', 'epub', 'docx', 'odt', 'xlsx', 'pptx', 'mhtml', 'mht', 'enex', 'bear2bk', 'textbundle', 'textpack', 'json', 'XML', 'JSON', 'TXT'];
// sha256 of every `<name> <text>=<all> <text rows> <first 12 hex of sha256 of importText's whole result>` line, sorted:
// what each name, each text, imported to, on main before the move, but an OpenAPI 3 .json now the openapi format's
// (with that row left out, the digest is the move's, 6a453910...).
const DIGEST = 'c76c0d9bb0aadf17c8949ab41e46a43280c1f38f89eeb8ffaa264926a2d4057e';

const legacy = (ids) => ids.filter((id) => ORDER.includes(id));
const ids = (rows) => rows.map((row) => row.id);
const pick = (name, text, rows) => formatOf(name, text, rows)?.id ?? '-';

test('the formats are in the order they were, a format added since anywhere among them', () => {
  assert.deepEqual(legacy(ids(INPUT_FORMATS)), ORDER);
  assert.deepEqual(legacy(ids(TEXT_READS)), ORDER.filter((id) => ROWS[id].read));
  assert.deepEqual(Object.keys(fromFormats()).filter((from) => from === 'json' || ORDER.includes(from === 'ipynb' ? 'notebook' : from)), ['markdown', 'html', 'ipynb', 'asciidoc', 'rst', 'mdx', 'csv', 'tsv', 'org', 'latex', 'feed', 'confluence', 'wikitext', 'opml', 'quarto', 'docbook', 'text', 'zim', 'rtf', 'bibtex', 'bbcode', 'jira', 'gemtext', 'canvas', 'typst', 'dita', 'epub', 'docx', 'odt', 'xlsx', 'pptx', 'mhtml', 'enex', 'bear', 'textbundle', 'json']);
  const own = new Set(Object.values(ROWS).filter((row) => row.text).flatMap((row) => row.ends.map((end) => `.${end}`)));
  assert.deepEqual(TEXT_ENDINGS.filter((end) => own.has(end)), [...own]);
});

test('each format that was in the table has the row it had', () => {
  for (const id of ORDER) {
    const { read, root, ...row } = INPUT_FORMATS.find((r) => r.id === id);
    const plain = Object.fromEntries(Object.entries(row).filter(([key]) => !['id', 'order', 'help', 'sample'].includes(key)));
    assert.deepEqual({ ...plain, ...(read ? { read: true } : {}), ...(root ? { root: true } : {}) }, ROWS[id], id);
  }
});

test('a .xml, .txt, .json, .dbk, .confluence or .rss file goes to the format it went to', () => {
  const texts = Object.values(TEXTS);
  for (const [name, want] of Object.entries(CHOICE)) assert.deepEqual(texts.map((text) => `${pick(name, text)} ${pick(name, text, TEXT_READS)}`), want, name);
});

test('every name and text imports to what it did: one digest over the lot', () => {
  const names = [...ENDINGS.map((end) => `doc.${end}`), 'data/pages/ns/start.txt', 'notes', 'site/', 'a.tar.gz'];
  const lines = [];
  for (const name of names) {
    for (const [key, text] of Object.entries(TEXTS)) {
      const got = crypto.createHash('sha256').update(JSON.stringify(importText(name, text))).digest('hex').slice(0, 12);
      lines.push(`${name} ${key}=${pick(name, text)} ${pick(name, text, TEXT_READS)} ${got}\n`);
    }
  }
  assert.equal(lines.length, 572);
  const digest = crypto.createHash('sha256').update(lines.sort().join('')).digest('hex');
  assert.equal(digest, DIGEST, `a choice or an import changed:\n${lines.join('')}`);
});
