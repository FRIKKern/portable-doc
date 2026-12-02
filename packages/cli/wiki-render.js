// SPDX-License-Identifier: Apache-2.0
// render --wikilinks and book: each [[target]] that names a doc, as links --check matches it, linked to that doc's output.

import fs from 'node:fs';
import path from 'node:path';
import { jsonFiles } from './check.js';
import { parseDoc, sameFile } from './shared.js';
import { unmatchedLines, wikiHtml, wikiPages, wikiResolver } from './wikilinks.js';

/** The .json docs under `folder` as [{ file, doc }]; one that cannot be read or parsed is no page. */
export function folderDocs(folder) {
  const docs = [];
  for (const file of jsonFiles(folder)) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const parsed = parseDoc(file, text);
    if (!parsed.failure) docs.push({ file, doc: parsed.doc });
  }
  return docs;
}

/**
 * render --wikilinks <folder> for the doc `doc` read from `file`: { resolve, html, unmatched(name, shownDoc) }.
 * A target names the doc itself or one in the folder; it links to that doc's file beside this one's output, .json
 * as `ext` (guide.html#install). `html` is the React renderer's wikilink option; `unmatched` the stderr lines.
 */
export function renderWikilinks(folder, file, doc, ext) {
  const pages = wikiPages([{ file, doc }, ...folderDocs(folder).filter((d) => !sameFile(file, d.file))]);
  const from = file === '-' ? process.cwd() : path.dirname(path.resolve(file));
  const href = (page) => (page.file === '-' ? '' : path.relative(from, path.resolve(page.file)).replace(/\.json$/i, ext).split(path.sep).map(encodeURIComponent).join('/'));
  const resolve = wikiResolver(pages, file, href);
  return { resolve, html: wikiHtml(resolve), unmatched: (name, shownDoc) => unmatchedLines(name, file, shownDoc, pages) };
}

/** book: the wikilinks of `docs` ([{ file, doc }], chapter order) among themselves, each to its chapter-N.xhtml. */
export function bookWikilinks(docs) {
  const pages = wikiPages(docs);
  const href = (page) => `chapter-${docs.findIndex((d) => d.file === page.file) + 1}.xhtml`;
  return docs.map(({ file, doc }) => ({ html: wikiHtml(wikiResolver(pages, file, href)), unmatched: (name) => unmatchedLines(name, file, doc, pages) }));
}
