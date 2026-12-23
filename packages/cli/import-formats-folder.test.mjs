// SPDX-License-Identifier: Apache-2.0
// Import's formats are files: packages/text/formats/<id>.js and packages/cli/import-formats/<id>.js,
// one format each. The table is every file in those two folders, in each one's `order`, and nothing
// else; a format file planted in a folder is in the table by its file alone; a file that is not one
// format fails by name; and no source in the repo lists a format by hand, so two pull requests that
// each add a format touch no line in common.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as text from '@portable-doc/text';
import { FORMAT_FOLDERS, formatFiles, loadFormats } from './import-format-files.js';
import { formatRows } from './import-format-rows.js';
import { INPUT_FORMATS } from './import-formats.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const rel = (file) => path.relative(root, fileURLToPath(file)).split(path.sep).join('/');

test('the table is every file in the two format folders, one format each, named for its id, in order', async () => {
  const files = formatFiles();
  assert.deepEqual(FORMAT_FOLDERS.map((folder) => rel(folder)), ['packages/text/formats', 'packages/cli/import-formats']);
  assert.equal(files.length, INPUT_FORMATS.length);
  assert.deepEqual(INPUT_FORMATS.map((row) => row.id).sort(), files.map((file) => path.basename(fileURLToPath(file), '.js')).sort());
  assert.deepEqual(await loadFormats(), INPUT_FORMATS);
  for (let i = 1; i < INPUT_FORMATS.length; i++) {
    const [a, b] = [INPUT_FORMATS[i - 1], INPUT_FORMATS[i]];
    assert.ok(a.order < b.order || (a.order === b.order && a.id < b.id), `${a.id} (${a.order}) before ${b.id} (${b.order})`);
  }
  // The text folder holds the formats @portable-doc/text reads, which need no Node.
  for (const file of formatFiles([FORMAT_FOLDERS[0]])) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:|\bBuffer\b|\bprocess\.|@portable-doc\/cli|\.\.\/\.\.\//, rel(file));
    assert.equal((await import(file.href)).format.browser, true, `${rel(file)}: a @portable-doc/text format opens in the playground`);
  }
});

test('a format file planted in a folder is in the table at its order, by its file alone; a file that is not one format fails by name', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-formats-'));
  try {
    const [a, b] = ['a', 'b'].map((name) => {
      const dir = path.join(tmp, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const file = (dir, id, order, extra = '') => fs.writeFileSync(path.join(dir, `${id}.js`), `export const format = { order: ${order}, id: '${id}', name: '${id} note', ends: ['${id}'], text: true, browser: true, read: (text) => ({ doc: { blocks: [] }, notices: [] }) };\n${extra}`);
    file(a, 'zeta', 5);
    file(b, 'alpha', 10);
    file(a, 'beta', 10);
    fs.writeFileSync(path.join(a, 'notes.md'), 'not a format');
    fs.writeFileSync(path.join(b, '.alpha.js.swp'), 'not a format either');
    const folders = [a, b].map((dir) => pathToFileURL(`${dir}${path.sep}`));
    assert.deepEqual((await loadFormats(folders)).map((row) => row.id), ['zeta', 'alpha', 'beta'], 'order first, then the id');
    const bad = async (id, source, why) => {
      const dir = fs.mkdtempSync(path.join(tmp, 'bad-'));
      fs.writeFileSync(path.join(dir, `${id}.js`), source);
      await assert.rejects(loadFormats([pathToFileURL(`${dir}${path.sep}`)]), (error) => error.message.includes(`${id}.js: ${why}`), why);
    };
    await bad('gamma', "export const order = 1;\n", 'exports no format');
    await bad('delta', "export const format = { order: 1, id: 'epsilon', name: 'E', ends: ['e'], read: () => ({}) };\n", 'a format file is named for its id: epsilon.js');
    await bad('eta', "export const format = { order: 1, id: 'eta', name: 'E', ends: ['e'], read: () => ({}) };\nexport const helper = () => 1;\n", 'exports helper besides its format');
    await bad('theta', "export const format = { id: 'theta', name: 'T', ends: ['t'], read: () => ({}) };\n", 'format.order is a number');
    await bad('iota', "export const format = { order: 1, id: 'iota', name: 'I', ends: ['.I'], read: () => ({}) };\n", 'format.ends lists its endings, lowercase with no dot');
    await bad('lambda', "export const format = { order: 1, id: 'lambda', name: 'L', ends: ['l'] };\n", 'format reads a file');
    await bad('kappa', "export const format = { order: 1, id: 'kappa', name: 'K', ends: ['k'], read: () => ({}), reader: () => ({}) };\n", "format has keys import's table does not know: reader");
    await bad('mu', "export const format = { order: 1, id: 'mu', name: 'M', ends: ['m'], names: ['dir/.mu.js'], read: () => ({}) };\n", 'format.names lists exact file names, lowercase with no path');
    assert.throws(() => formatRows([['x/one.js', { format: { order: 1, id: 'one', name: 'One', ends: ['one'], folder: false, read: () => ({}) } }], ['y/one.js', { format: { order: 2, id: 'one', name: 'One', ends: ['one'], read: () => ({}) } }]]), /two format files give the id one/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// The readers @portable-doc/text exported from its root when each format became a file. A format added
// since is reached through its file (@portable-doc/text/formats/<id>), never by a root export, so adding
// one edits neither index.js, index.d.ts nor the NOT_A_WRITER pin. This list only shrinks.
const ROOT_READERS = [
  'fromAsciiDoc', 'fromBBCode', 'fromBibtex', 'fromCanvas', 'fromConfluence', 'fromDita', 'fromDocBook', 'fromDokuWiki', 'fromGemtext', 'fromHtml', 'fromJira', 'fromLatex',
  'fromMarkdown', 'fromOpml', 'fromOrg', 'fromOutliner', 'fromPlainText', 'fromQuarto', 'fromRst', 'fromRtf', 'fromTypst', 'fromWikitext', 'fromZim', 'readHtml', 'readMarkdown', 'readMdx',
];

// Every source a format could be listed in by hand: the packages' and scripts' code, past the two format
// folders, the tests and the editor (Barkpark's copy).
function sources(dir = root, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    const name = path.relative(root, at).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (/(^|\/)(node_modules|dist|\.git)$|^packages\/editor$|^packages\/text\/formats$|^packages\/cli\/import-formats$|^(?!packages|scripts)[^/]+$/.test(name)) continue;
      sources(at, found);
    } else if (/\.(?:[cm]?js|jsx|ts|tsx)$/.test(entry.name) && !/\.test\.mjs$|\.d\.ts$/.test(entry.name)) found.push(name);
  }
  return found;
}

test('no source lists an import format by hand: no row outside the format folders, no reader wired into the table, no new root export', () => {
  const files = sources();
  assert.ok(files.includes('packages/cli/import-formats.js') && files.includes('scripts/playground/file-types.js') && files.length > 300, `read ${files.length} files`);
  // A row is an object with an id and its endings, as a format file's `format` is.
  const ROW = [/\{[^{}]*\bid:\s*['"][a-z0-9-]+['"][^{}]*\bends:\s*\[/, /\{[^{}]*\bends:\s*\[[^\]]*\][^{}]*\bid:\s*['"][a-z0-9-]+['"]/];
  const rows = files.filter((file) => ROW.some((re) => re.test(fs.readFileSync(path.join(root, file), 'utf8'))));
  assert.deepEqual(rows, [], 'an import format written as a row outside its own file. Fix: move it to packages/text/formats/<id>.js (a @portable-doc/text reader) or packages/cli/import-formats/<id>.js, exporting `format`');
  const table = fs.readFileSync(path.join(root, 'packages/cli/import-formats.js'), 'utf8');
  const imports = [...table.matchAll(/^import\b[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  // file-names.js holds file names by format id, and reads nothing.
  assert.deepEqual(imports, ['#import-format-files', './file-names.js'], 'import-formats.js reads no format itself: each format file imports its own reader');
  assert.doesNotMatch(table, /\bfrom[A-Z]\w*\(/, 'import-formats.js calls no reader');
  const readers = Object.keys(text).filter((name) => /^(?:from|read)[A-Z]/.test(name) && typeof text[name] === 'function');
  assert.deepEqual(readers.filter((name) => !ROOT_READERS.includes(name)), [], "a reader exported from @portable-doc/text's root. Fix: leave it out of index.js and index.d.ts; its format file (packages/text/formats/<id>.js) is how import, convert, MCP and the playground reach it");
});

// import-format-files.js waits (a top-level await) on every format file, and import-formats.js on it: a
// format file whose imports lead back to either never loads, and the CLI exits with nothing said.
test('no format file reaches import-formats.js or import-format-files.js through its imports', () => {
  const cli = path.join(root, 'packages/cli');
  const WAITS = new Set(['import-formats.js', 'import-format-files.js'].map((f) => path.join(cli, f)));
  const specs = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+['"](\.{1,2}\/[^'"]+)['"]|\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2]);
  const bad = [];
  for (const start of formatFiles().map((url) => fileURLToPath(url))) {
    const seen = new Set();
    const walk = (file, via) => {
      if (seen.has(file)) return;
      seen.add(file);
      if (WAITS.has(file)) return bad.push(`${[...via, file].map((f) => path.relative(root, f).split(path.sep).join('/')).join(' -> ')}`);
      if (!fs.existsSync(file)) return;
      for (const spec of specs(file)) walk(path.resolve(path.dirname(file), spec), [...via, file]);
    };
    walk(start, []);
  }
  assert.deepEqual(bad, [], 'Fix: import the helper from import-kit.js (packages/cli) or format-kit.js (packages/text), not from import-formats.js');
});
