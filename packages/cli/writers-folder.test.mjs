// SPDX-License-Identifier: Apache-2.0
// Writers are files: packages/text/writers/<name>.js (a writer @portable-doc/text runs, with its render
// format), packages/cli/render-formats/<name>.js (a render format the command line writes itself) and,
// for a registry writer built in another package, scripts/lib/writers/<name>.mjs. Render's table, the
// playground's text tabs and the writer registry are every file in those folders, in each one's order,
// and nothing else; a writer file planted in a folder is in them by its file alone; a file that is not
// one writer fails by name; and no source lists a writer by hand.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as text from '@portable-doc/text';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { FORMATS } from './formats.js';
import { TEXT_FORMATS } from './text-formats.js';
import { WRITER_FOLDERS, loadWriters, writerFileUrls } from './writer-files.js';
import { formatTable, registryTable, writerFiles } from './writer-rows.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const rel = (file) => path.relative(root, fileURLToPath(file)).split(path.sep).join('/');

test("render's table, the text tabs and the registry are every writer file, in order", async () => {
  assert.deepEqual(WRITER_FOLDERS.map((folder) => rel(folder)), ['packages/text/writers', 'packages/cli/render-formats']);
  const writers = await loadWriters();
  assert.deepEqual(FORMATS, formatTable(writers));
  assert.deepEqual(FORMATS.map((row) => row.name).sort(), writerFileUrls().map((url) => path.basename(fileURLToPath(url), '.js')).sort());
  assert.deepEqual(TEXT_FORMATS, FORMATS.filter((row) => row.label));
  const registered = registryTable(writers).map((w) => w.name);
  assert.deepEqual(WRITERS.map((w) => w.name).filter((name) => registered.includes(name)), registered);
  // @portable-doc/text's writers need no Node, so the playground bundles them.
  for (const url of writerFileUrls([WRITER_FOLDERS[0]])) assert.doesNotMatch(fs.readFileSync(url, 'utf8'), /from\s+['"]node:|\bBuffer\b|\bprocess\.|@portable-doc\/cli|\.\.\/\.\.\//, rel(url));
});

test('a writer file planted in a folder is in the tables at its order, by its file alone; a file that is not one writer fails by name', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-writers-'));
  try {
    const dir = (name) => {
      const at = path.join(tmp, name);
      fs.mkdirSync(at);
      return pathToFileURL(`${at}${path.sep}`);
    };
    const file = (folder, name, order, entry = '') =>
      fs.writeFileSync(new URL(`${name}.js`, folder), `export const writer = { order: ${order}, format: { name: '${name}', writer: '@portable-doc/text to${name}', about: '${name} text', key: '${name}', ending: '${name}', mcp: true, options: [], flags: [], write: (doc) => '${name}', label: '${name.toUpperCase()}', file: ['${name}', 'text/plain'] }${entry} };\n`);
    const [a, b] = [dir('a'), dir('b')];
    file(a, 'zeta', 5, ", registry: [{ order: 3, name: 'Zeta', package: '@portable-doc/text', export: 'toZeta', writes: 'zeta', write: (blocks) => ({ output: 'z' }) }]");
    file(b, 'alpha', 10);
    file(a, 'beta', 10, ", registry: [{ order: 1, name: 'Beta', package: '@portable-doc/text', export: 'toBeta', writes: 'beta', write: (blocks) => ({ output: 'b' }) }]");
    fs.writeFileSync(new URL('notes.md', a), 'not a writer');
    const writers = await loadWriters([a, b]);
    assert.deepEqual(formatTable(writers).map((row) => row.name), ['zeta', 'alpha', 'beta'], 'order first, then the name');
    assert.deepEqual(registryTable(writers).map((w) => w.name), ['Beta', 'Zeta']);
    assert.deepEqual(Object.keys(registryTable(writers)[0]), ['name', 'package', 'export', 'writes', 'write'], 'a registry writer goes in without its order');
    const bad = async (name, source, why) => {
      const folder = dir(`bad-${name}`);
      fs.writeFileSync(new URL(`${name}.js`, folder), source);
      await assert.rejects(loadWriters([folder]), (error) => error.message.includes(`${name}.js: ${why}`), why);
    };
    await bad('gamma', 'export const order = 1;\n', 'exports no writer');
    await bad('delta', "export const writer = { order: 1, format: { name: 'epsilon', writer: 'x y', about: 'e', key: 'e', mcp: true, options: [], flags: [], write: null } };\n", 'a writer file with a format is named for it: epsilon.js');
    await bad('eta', "export const writer = { order: 1, format: { name: 'eta', writer: 'x y', about: 'e', key: 'e', mcp: true, options: [], flags: [], write: null } };\nexport const helper = () => 1;\n", 'exports helper besides its writer');
    await bad('theta', "export const writer = { format: { name: 'theta', writer: 'x y', about: 't', key: 't', mcp: true, options: [], flags: [], write: null } };\n", 'writer.order is a number');
    await bad('iota', "export const writer = { order: 1, format: { name: 'iota', writer: 'x y', about: 'i', key: 'i', mcp: true, options: [], flags: [], write: null, colour: 'red' } };\n", "format has keys render's table does not know: colour");
    await bad('kappa', "export const writer = { registry: [{ name: 'Kappa', package: 'p', export: 'toKappa', writes: 'kappa', write: () => ({}) }] };\n", 'registry writer Kappa: order is a number');
    await bad('lambda', 'export const writer = {};\n', 'writer has neither a format nor registry writers');
    // A writer file may export the function its registry writer names, and no other.
    const own = dir('own');
    fs.writeFileSync(new URL('mu.js', own), "export const toMu = () => 'mu';\nexport const writer = { registry: [{ order: 1, name: 'Mu', package: '@portable-doc/text', export: 'toMu', writes: 'mu', write: (blocks) => ({ output: toMu(blocks) }) }] };\n");
    assert.equal(registryTable(await loadWriters([own]))[0].name, 'Mu');
    const one = (name, order) => [`x/${name}.js`, { writer: { order, format: { name, writer: 'x y', about: 'a', key: 'k', mcp: true, options: [], flags: [], write: null }, registry: [{ order, name: 'Same', package: 'p', export: 'e', writes: 'w', write: () => ({}) }] } }];
    assert.throws(() => writerFiles([one('one', 1), one('two', 2)]), /two writer files give the writer Same/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// The writers @portable-doc/text exported from its root when each writer became a file. A writer added
// since is reached through its file (@portable-doc/text/writers/<name>, which may export its function),
// never by a root export, so adding one edits neither index.js nor index.d.ts. This list only shrinks.
const ROOT_WRITERS = [
  'toAsciiDoc', 'toBBCode', 'toChatMessages', 'toChunks', 'toConfluence', 'toDita', 'toDocBook', 'toEmailHtml', 'toExcerpt', 'toJira', 'toLatex', 'toMan', 'toMarkdown', 'toMjml', 'toOpml',
  'toOrg', 'toPlainText', 'toRevealJs', 'toRst', 'toRtf', 'toSlackBlocks', 'toSsml', 'toTextile', 'toTypst', 'toWikitext',
];

// Every source a writer could be listed in by hand: the packages' and scripts' code, past the writer
// folders, the tests and the editor (Barkpark's copy).
function sources(dir = root, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    const name = path.relative(root, at).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (/(^|\/)(node_modules|dist|\.git)$|^packages\/editor$|^packages\/text\/writers$|^packages\/cli\/render-formats$|^scripts\/lib\/writers$|^(?!packages|scripts)[^/]+$/.test(name)) continue;
      sources(at, found);
    } else if (/\.(?:[cm]?js|jsx|ts|tsx)$/.test(entry.name) && !/\.test\.mjs$|\.d\.ts$/.test(entry.name)) found.push(name);
  }
  return found;
}

test('no source lists a writer by hand: no render row or registry writer outside the writer folders, no new root export', () => {
  const files = sources();
  assert.ok(files.includes('packages/cli/formats.js') && files.includes('scripts/lib/writers.mjs') && files.length > 300, `read ${files.length} files`);
  // A render row names its writer; a registry writer its package and export.
  const ROW = [/\{[^{}]*\bname:\s*['"][^'"]+['"],\s*writer:\s*['"]@portable-doc\//, /\{[^{}]*\bname:\s*['"][^'"]+['"],\s*package:\s*['"]@portable-doc\/[^'"]+['"],\s*export:/];
  const rows = files.filter((file) => ROW.some((re) => re.test(fs.readFileSync(path.join(root, file), 'utf8'))));
  assert.deepEqual(rows, [], 'a writer written as a row outside its own file. Fix: move it to packages/text/writers/<name>.js, packages/cli/render-formats/<name>.js or scripts/lib/writers/<name>.mjs, exporting `writer`');
  const writers = Object.keys(text).filter((name) => /^to[A-Z]/.test(name) && typeof text[name] === 'function');
  assert.deepEqual(writers.filter((name) => !ROOT_WRITERS.includes(name)), [], "a writer exported from @portable-doc/text's root. Fix: leave it out of index.js and index.d.ts; its writer file (packages/text/writers/<name>.js) exports it, and is how render, MCP, the playground and the registry reach it");
});

// writer-files.js and text-writer-files.js wait (a top-level await) on every writer file, and formats.js
// and text-formats.js on them: a writer file whose imports lead back to any of them never loads.
test('no writer file reaches formats.js, text-formats.js or the writer loaders through its imports', () => {
  const cli = path.join(root, 'packages/cli');
  const WAITS = new Set(['formats.js', 'text-formats.js', 'writer-files.js', 'text-writer-files.js'].map((f) => path.join(cli, f)));
  const specs = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+['"](\.{1,2}\/[^'"]+)['"]|\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2]);
  const bad = [];
  for (const start of writerFileUrls().map((url) => fileURLToPath(url))) {
    const seen = new Set();
    const walk = (file, via) => {
      if (seen.has(file)) return;
      seen.add(file);
      if (WAITS.has(file)) return bad.push([...via, file].map((f) => path.relative(root, f).split(path.sep).join('/')).join(' -> '));
      if (!fs.existsSync(file)) return;
      for (const spec of specs(file)) walk(path.resolve(path.dirname(file), spec), [...via, file]);
    };
    walk(start, []);
  }
  assert.deepEqual(bad, [], 'Fix: import the writer function from its own module (packages/text or packages/cli), not from formats.js');
});
