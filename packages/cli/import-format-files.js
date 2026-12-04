// SPDX-License-Identifier: Apache-2.0
// Import's format files, found when this module loads: every .js file in packages/text/formats/ (a
// format @portable-doc/text reads) and in packages/cli/import-formats/ (one the command line reads).
// Adding a format is adding its file; no list names them. import-formats.js reaches this module as
// #import-format-files (package.json `imports`); the playground's build (scripts/playground/build.mjs)
// puts a module of the same files, imported one by one, in its place, as a browser has no folder to read.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { formatRows } from './import-format-rows.js';

/** The two folders, @portable-doc/text's first. */
export const FORMAT_FOLDERS = Object.freeze([new URL('./formats/', import.meta.resolve('@portable-doc/text')), new URL('./import-formats/', import.meta.url)]);

/** Each format file in `folders`, as a file URL: the .js files, sorted by name within each folder. */
export const formatFiles = (folders = FORMAT_FOLDERS) =>
  folders.flatMap((folder) => fs.readdirSync(folder).filter((name) => name.endsWith('.js') && !name.startsWith('.')).sort().map((name) => new URL(name, folder)));

/** The table from the format files in `folders` (formatRows: checked, in order). */
export async function loadFormats(folders = FORMAT_FOLDERS) {
  const files = formatFiles(folders);
  const modules = await Promise.all(files.map((url) => import(url.href)));
  return formatRows(files.map((url, i) => [fileURLToPath(url), modules[i]]));
}

export const FORMAT_ROWS = await loadFormats();
