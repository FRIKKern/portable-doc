// SPDX-License-Identifier: Apache-2.0
// Architecture: a CLI module reaches files through inside-folder.js (insideFolder, readInside, writeInside, ...),
// not through node:fs, so no doc, record or link can lead a command out of the folder it was given.
// The modules that read what a doc, a link or a record names import no node:fs at all. The older modules
// listed in LEGACY still do; the list may only shrink: a new module that imports node:fs fails here, and so does
// a listed one that no longer does (take it off the list).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FS = String.raw`['"\x60](?:node:)?fs(?:\/promises)?['"\x60]`;
const RAW_FS = new RegExp([String.raw`\bfrom\s*${FS}`, String.raw`\brequire\(\s*${FS}`, String.raw`\bimport\(\s*${FS}`, String.raw`\bcreateRequire\([^)]*\)\(\s*${FS}`, String.raw`\bgetBuiltinModule\b`, String.raw`process\.binding\(`, String.raw`\(\s*${FS}\s*\)`].join('|'));

// Reach files a doc, a link or a record names: never node:fs, only inside-folder.js.
const CONTAINED = ['commands/publish.js', 'lint-fix.js', 'master-ref.js', 'rename-folder.js'];

// Modules that keep node:fs to find and stat files (the config search walks up from the working folder) but read
// no file's contents with it: every read goes through readInside.
const READS_CONTAINED = ['config.js', 'config-validate.js'];
const RAW_READ = /\bfs\.(?:readFileSync|readFile|openSync|open|createReadStream|readSync|copyFileSync|copyFile|cpSync|cp|promises)\b|\b(?:readFileSync|openSync|createReadStream|readSync|copyFileSync|cpSync)\b\s*[,}]/;

// Modules that imported node:fs when inside-folder.js came in. Do not add to it.
const LEGACY = new Set([
  'address-there.js',
  'approval.js',
  'bear-import.js',
  'bookstack-import.js',
  'budget-paths.js',
  'bundle-import.js',
  'changed-docs.js',
  'chat-export-import.js',
  'check-affected.js',
  'check-baseline.js',
  'check-cache.js',
  'check-fix.js',
  'check-sarif.js',
  'check-step-summary.js',
  'check.js',
  'commands/anchors.js',
  'commands/append.js',
  'commands/apply.js',
  'commands/approve.js',
  'commands/badge.js',
  'commands/book.js',
  'commands/bundle.js',
  'commands/cards.js',
  'commands/changelog.js',
  'commands/check.js',
  'commands/cite.js',
  'commands/config.js',
  'commands/convert.js',
  'commands/digest.js',
  'commands/doctor.js',
  'commands/excerpt.js',
  'commands/faq.js',
  'commands/feed.js',
  'commands/find.js',
  'commands/format.js',
  'commands/graph.js',
  'commands/hook.js',
  'commands/ids.js',
  'commands/images.js',
  'commands/import.js',
  'commands/index.js',
  'commands/init.js',
  'commands/inventory.js',
  'commands/links.js',
  'commands/lsp.js',
  'commands/merge-file.js',
  'commands/merge.js',
  'commands/meta.js',
  'commands/move-section.js',
  'commands/new.js',
  'commands/redact.js',
  'commands/related.js',
  'commands/relink.js',
  'commands/rename.js',
  'commands/render.js',
  'commands/replace.js',
  'commands/report.js',
  'commands/schema.js',
  'commands/search.js',
  'commands/section.js',
  'commands/set.js',
  'commands/split.js',
  'commands/strings.js',
  'commands/table.js',
  'commands/tags.js',
  'commands/tasks.js',
  'commands/terms.js',
  'commands/toc.js',
  'commands/translations.js',
  'commands/upgrade.js',
  'commands/watch.js',
  'commands/words.js',
  'completion-dynamic.js',
  'config-jsonc.js',
  'config-validate.js', // stats paths; reads only through readInside (READS_CONTAINED)
  'config.js',
  'confluence-html-import.js',
  'convert-watch.js',
  'data-images.js',
  'diff-as-block.js',
  'diff-html.js',
  'doctor-files.js',
  'doctor-fix.js',
  'docx-import.js',
  'dry-run.js',
  'enex-import.js',
  'epub-import.js',
  'explain-text.js',
  'feed-import.js',
  'ghost-import.js',
  'github-wiki-import.js',
  'ids-write.js',
  'image-file.js',
  'image-variants.js',
  'images-unused.js',
  'import-check.js',
  'import-file.js',
  'import-format-files.js',
  'import-formats-readme.mjs',
  'import-split.js',
  'import-watch.js',
  'index.js',
  'joplin-import.js',
  'keep-import.js',
  'links-create-missing.js',
  'links-fix.js',
  'links-suggest.js',
  'lint-image-file.js',
  'lint-suggest-config.js',
  'lsp-backlinks.js',
  'lsp-baseline.js',
  'lsp-cache.js',
  'lsp-citations.js',
  'lsp-complete-links.js',
  'lsp-due.js',
  'lsp-fix-all-folder.js',
  'lsp-fix-links-folder.js',
  'lsp-heading-rename.js',
  'lsp-image-hover.js',
  'lsp-link-hover.js',
  'lsp-move-section.js',
  'lsp-navigate.js',
  'lsp-rename-file.js',
  'lsp-rename-tag.js',
  'lsp-rename-title.js',
  'lsp-report.js',
  'lsp-tags.js',
  'lsp-workspace-symbols.js',
  'lsp-workspace.js',
  'manifest.mjs',
  'medium-import.js',
  'mhtml-import.js',
  'notebook-import.js',
  'notes-json-import.js',
  'odt-import.js',
  'odt.js',
  'outline-wiki-import.js',
  'page-footer.js',
  'page-languages.js',
  'page-theme.js',
  'pptx-import.js',
  'pptx.js',
  'preview-health.js',
  'preview.js',
  'profiles.js',
  'publish-notion.js',
  'publish-obsidian.js',
  'publish-search.js',
  'reading-list-import.js',
  'readme.mjs',
  'registry.js',
  'render-breadcrumbs.js',
  'render-cite.js',
  'render-search.js',
  'render-srcset.js',
  'roam-import.js',
  'scrivener-import.js',
  'search-serve.js',
  'set-type.js',
  'shared.js',
  'sidebar-site-import.js',
  'sitemap.js',
  'slides.js',
  'stats-since.js',
  'stats-trend.js',
  'structured-data.js',
  'tar-import.js',
  'team-templates.js',
  'textbundle-import.js',
  'tiddlywiki-import.js',
  'words.js',
  'writer-files.js',
  'writers-readme.mjs',
  'wxr-import.js',
  'xlsx-import.js',
  'zettel-import.js',
]);

/** Each module of the CLI, test files, fixtures and node_modules left out, as a path from here with / between. */
function modules(dir = here, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'fixtures', '__snapshots__'].includes(e.name)) continue;
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...modules(path.join(dir, e.name), name));
    else if (/\.[cm]?js$/.test(e.name) && !/\.test\.[cm]?js$/.test(e.name)) out.push(name);
  }
  return out.sort();
}

const usesRawFs = (name) => RAW_FS.test(fs.readFileSync(path.join(here, name), 'utf8'));

test('the modules that read what a doc, a link or a record names import no node:fs, only inside-folder.js', () => {
  for (const name of CONTAINED) {
    assert.equal(usesRawFs(name), false, `${name} imports node:fs; reach files through inside-folder.js`);
    assert.match(fs.readFileSync(path.join(here, name), 'utf8'), /from '\.\.?\/inside-folder\.js'/, `${name} does not use inside-folder.js`);
  }
});

test('config.js reads no file with node:fs: portable-doc.json, extends, lint.terms and lint.dictionaries go through readInside', () => {
  for (const name of READS_CONTAINED) {
    const text = fs.readFileSync(path.join(here, name), 'utf8');
    assert.doesNotMatch(text, RAW_READ, `${name} reads a file with node:fs; use readInside`);
    assert.match(text, /from '\.\.?\/inside-folder\.js'/, `${name} does not use inside-folder.js`);
  }
});

test('no CLI module outside the old list imports node:fs; files go through inside-folder.js', () => {
  const raw = modules().filter((name) => name !== 'inside-folder.js' && usesRawFs(name));
  const added = raw.filter((name) => !LEGACY.has(name));
  assert.deepEqual(added, [], `these import node:fs: reach files through inside-folder.js (insideFolder, readInside, writeInside)`);
  const gone = [...LEGACY].filter((name) => !raw.includes(name));
  assert.deepEqual(gone, [], 'these no longer import node:fs: take them off LEGACY in this test');
});

test('the check catches each way to import node:fs', () => {
  for (const line of [`import fs from 'node:fs';`, `import { readFileSync } from "fs";`, `import fsp from 'node:fs/promises';`, `const fs = require('fs');`, `await import('node:fs')`, 'await import(`node:fs`)', `createRequire(import.meta.url)('node:fs')`, `process.getBuiltinModule('fs')`, `process.binding('fs')`, `const req = createRequire(import.meta.url); req('node:fs')`]) assert.match(line, RAW_FS, line);
  assert.doesNotMatch(`import { readInside } from './inside-folder.js';`, RAW_FS);
  assert.doesNotMatch(`const { version } = createRequire(import.meta.url)('../package.json');`, RAW_FS);
});
