// SPDX-License-Identifier: Apache-2.0
// `portable-doc outline <folder>`: each doc's headings under its file, or one linked contents list for the folder.

import path from 'node:path';
import { docsAndNotes } from './check.js';
import { line, linkText, outline, pick, toc } from './commands/outline.js';
import { loadDoc } from './load-doc.js';
import { jsonText } from './shared.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

// A doc's page address: its file with .json swapped for `ext`, / between folders, each part percent-encoded.
const pageOf = (file, ext) => (file.split(path.sep).join('/').replace(/\.(?:json|md|markdown)$/i, '') + ext).split('/').map(encodeURIComponent).join('/');

// The doc's own title, else its file name without .json.
export const titleOf = (doc, file) => (isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '') || path.basename(file).replace(/\.(?:json|md|markdown)$/i, '');

/**
 * One contents list for a set of docs, [{ file, doc }] with each file relative to the folder: each doc a link
 * to its page by title, its headings two spaces beneath, each a link to page#anchor. `opts`: depth, numbered.
 */
export function folderToc(docs, ext = '.html', opts = {}) {
  return docs.map(({ file, doc }) => {
    const page = pageOf(file, ext);
    const { headings, ids } = pick(outline(blocksOf(doc)), opts);
    // toc() links each heading to #anchor; the last '](#' on a line starts it, as anchors have ( encoded.
    const items = headings.length ? toc(headings, ids).split('\n').filter(Boolean) : [];
    const under = items.map((l) => `  ${l.slice(0, l.lastIndexOf('](#'))}](${page}#${l.slice(l.lastIndexOf('](#') + 3)}\n`).join('');
    return `- [${linkText(titleOf(doc, file)) || page}](${page})\n${under}`;
  }).join('');
}

const listed = (d) => (d.headings.length ? `${d.file}:\n${d.headings.map((h) => `  ${line(h)}`).join('')}` : `${d.file}: no headings\n`);

/** outline of a folder: every .json doc under it, sorted; a doc that cannot be read is named on stderr and exits 2. */
export async function runFolder(folder, opts, io) {
  const docs = [];
  let failed = false;
  for (const file of docsAndNotes(folder)) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file: input.name, page: path.relative(folder, file), doc: input.doc, headings: pick(outline(blocksOf(input.doc)), opts).headings });
  }
  if (opts.json) io.stdout(jsonText(docs.map((d) => ({ file: d.file, headings: d.headings }))));
  else if (opts.markdown) io.stdout(folderToc(docs.map((d) => ({ file: d.page, doc: d.doc })), '.html', opts));
  else io.stdout(docs.map(listed).join(''));
  return failed ? 2 : 0;
}
