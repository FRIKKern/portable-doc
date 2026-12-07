// SPDX-License-Identifier: Apache-2.0
// Import's table from its format files: each file's `format`, checked, in `order` (then by id). The
// files are found by import-format-files.js under Node and by the playground's build in the browser;
// both hand them here, so the two tables are the same. Nothing here imports a node: module.

const ID = /^[a-z0-9][a-z0-9-]*$/;
const KEYS = new Set(['order', 'id', 'from', 'name', 'ends', 'names', 'text', 'browser', 'root', 'read', 'module', 'is', 'run', 'owns', 'folder', 'help', 'sample']);

/**
 * The rows of `files`, [file name, module] pairs, as import's table: each module's `format`, frozen, in
 * `order` and then by id. A file that is not one format named for its id, with an order, a name, its
 * endings and (but a folder format) a way to read, throws naming the file.
 */
export function formatRows(files) {
  const rows = files.map(([file, module]) => {
    const row = module?.format;
    const fail = (why) => {
      throw new Error(`${file}: ${why}`);
    };
    if (!row || typeof row !== 'object') fail('exports no format');
    const extra = Object.keys(module).filter((key) => key !== 'format');
    if (extra.length) fail(`exports ${extra.join(', ')} besides its format; keep helpers in a module of their own`);
    if (!ID.test(row.id ?? '')) fail('format.id is lowercase letters, digits and hyphens');
    if (file.replace(/^.*[/\\]/, '') !== `${row.id}.js`) fail(`a format file is named for its id: ${row.id}.js`);
    if (!Number.isFinite(row.order)) fail('format.order is a number: where it sits in the table, which picks among formats sharing an ending');
    if (typeof row.name !== 'string' || !row.name) fail('format.name says what the format is, in words');
    if (!Array.isArray(row.ends) || row.ends.some((end) => typeof end !== 'string' || end !== end.toLowerCase() || end.startsWith('.'))) fail('format.ends lists its endings, lowercase with no dot');
    if (row.folder ? row.ends.length : !row.ends.length) fail(row.folder ? 'a folder format has no endings' : 'format.ends names at least one ending');
    if (row.names !== undefined && (row.folder || !Array.isArray(row.names) || row.names.some((n) => typeof n !== 'string' || !n || n !== n.toLowerCase() || /[/\\]/.test(n)))) {
      fail(row.folder ? 'a folder format has no file names' : 'format.names lists exact file names, lowercase with no path');
    }
    if (!row.folder && typeof row.read !== 'function' && !(row.module && row.is && row.run)) fail('format reads a file: `read`, or `module`, `is` and `run` for one Node reads');
    const unknown = Object.keys(row).filter((key) => !KEYS.has(key));
    if (unknown.length) fail(`format has keys import's table does not know: ${unknown.join(', ')}`);
    return Object.freeze(row);
  });
  rows.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error(`two format files give the id ${row.id}`);
    seen.add(row.id);
  }
  return Object.freeze(rows);
}
