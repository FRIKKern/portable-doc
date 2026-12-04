// SPDX-License-Identifier: Apache-2.0
// The writer files, found when this module loads: every .js file in packages/text/writers/ (a writer
// @portable-doc/text runs, with its render format) and in packages/cli/render-formats/ (a render format
// the command line writes itself: html, docx, odt, pptx, ipynb, slides). Adding a writer is adding its
// file; no list names them. formats.js reaches this module as #writer-files (package.json `imports`).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { writerFiles } from './writer-rows.js';

/** The two folders, @portable-doc/text's first. */
export const WRITER_FOLDERS = Object.freeze([new URL('./writers/', import.meta.resolve('@portable-doc/text')), new URL('./render-formats/', import.meta.url)]);

/** Each writer file in `folders`, as a file URL: the .js and .mjs files, sorted by name within each folder. */
export const writerFileUrls = (folders = WRITER_FOLDERS) =>
  folders.flatMap((folder) => fs.readdirSync(folder).filter((name) => /\.m?js$/.test(name) && !name.startsWith('.')).sort().map((name) => new URL(name, folder)));

/** The writers of the files in `folders` (writerFiles: checked). */
export async function loadWriters(folders = WRITER_FOLDERS) {
  const files = writerFileUrls(folders);
  const modules = await Promise.all(files.map((url) => import(url.href)));
  return writerFiles(files.map((url, i) => [fileURLToPath(url), modules[i]]));
}

export const WRITER_FILES = await loadWriters();
