// SPDX-License-Identifier: Apache-2.0
// The writers from their files: each file's `writer`, checked. A writer file holds a render format
// (`format`, a row of render's table, formats.js), the registry's writers it runs (`registry`, the
// writers every writers-keep test walks, scripts/lib/writers.mjs), or both. The files are found by
// writer-files.js and text-writer-files.js under Node, and by the playground's build in the browser;
// all hand them here. Nothing here imports a node: module.

const ID = /^[a-z0-9][a-z0-9-]*$/;
const WRITER_KEYS = new Set(['order', 'format', 'registry']);
const FORMAT_KEYS = new Set(['name', 'writer', 'about', 'key', 'ending', 'binary', 'mcp', 'options', 'flags', 'write', 'print', 'label', 'file', 'readme']);
const ENTRY_KEYS = new Set(['order', 'name', 'package', 'export', 'method', 'writes', 'write']);

/**
 * The writers of `files`, [file name, module] pairs, each its module's `writer`, checked: a file that is
 * not one writer named for its format (or, with no format, for what it writes), with an order where it
 * has a format, throws naming the file. A module may export, beside `writer`, only the functions its
 * registry entries name as their `export`.
 */
export function writerFiles(files) {
  const out = files.map(([file, module]) => {
    const w = module?.writer;
    const id = file.replace(/^.*[/\\]/, '').replace(/\.m?js$/, '');
    const fail = (why) => {
      throw new Error(`${file}: ${why}`);
    };
    if (!w || typeof w !== 'object') fail('exports no writer');
    if (!ID.test(id)) fail('a writer file is named in lowercase letters, digits and hyphens');
    const unknown = Object.keys(w).filter((key) => !WRITER_KEYS.has(key));
    if (unknown.length) fail(`writer has keys the writer tables do not know: ${unknown.join(', ')}`);
    if (!w.format && !w.registry?.length) fail('writer has neither a format nor registry writers');
    const named = new Set((w.registry ?? []).map((entry) => entry.export));
    const extra = Object.keys(module).filter((key) => key !== 'writer' && key !== 'keeps' && !(typeof module[key] === 'function' && named.has(key)));
    if (extra.length) fail(`exports ${extra.join(', ')} besides its writer and the functions its registry writers name`);
    if (w.format) {
      const f = w.format;
      if (f.name !== id) fail(`a writer file with a format is named for it: ${f.name}.js`);
      if (!Number.isFinite(w.order)) fail("writer.order is a number: its format's place in render --format's list");
      for (const key of ['writer', 'about', 'key']) if (typeof f[key] !== 'string' || !f[key]) fail(`format.${key} is a string`);
      if (!Array.isArray(f.options) || !Array.isArray(f.flags)) fail('format.options and format.flags are lists');
      if (f.write !== null && typeof f.write !== 'function') fail('format.write is a function, or null where render writes it itself');
      const keys = Object.keys(f).filter((key) => !FORMAT_KEYS.has(key));
      if (keys.length) fail(`format has keys render's table does not know: ${keys.join(', ')}`);
    }
    for (const entry of w.registry ?? []) {
      if (!Number.isFinite(entry.order)) fail(`registry writer ${entry.name}: order is a number, its place in the registry`);
      for (const key of ['name', 'package', 'export', 'writes']) if (typeof entry[key] !== 'string' || !entry[key]) fail(`registry writer ${entry.name}: ${key} is a string`);
      if (typeof entry.write !== 'function') fail(`registry writer ${entry.name}: write is a function`);
      const keys = Object.keys(entry).filter((key) => !ENTRY_KEYS.has(key));
      if (keys.length) fail(`registry writer ${entry.name} has keys the registry does not know: ${keys.join(', ')}`);
    }
    // `keeps`: what each writers-keep test reads of a registry writer, by its name, then by test. Test-side:
    // writer-files.js hands it on for scripts/lib/writers.mjs, and the playground's bundle leaves it out.
    const keeps = module.keeps;
    if (keeps !== undefined) {
      if (!keeps || typeof keeps !== 'object') fail('keeps is an object of registry writers by name');
      const names = new Set((w.registry ?? []).map((entry) => entry.name));
      for (const [name, topics] of Object.entries(keeps)) {
        if (!names.has(name)) fail(`keeps names ${name}, which is no registry writer of this file`);
        if (!topics || typeof topics !== 'object' || Array.isArray(topics) || Object.values(topics).some((k) => !k || typeof k !== 'object' || Array.isArray(k))) fail(`keeps['${name}'] holds, by writers-keep test, an object of what that test reads of it`);
      }
    }
    return { id, ...w, ...(keeps === undefined ? {} : { keeps }) };
  });
  const seen = new Set();
  for (const name of [...out.filter((w) => w.format).map((w) => `format ${w.format.name}`), ...out.flatMap((w) => (w.registry ?? []).map((e) => `writer ${e.name}`))]) {
    if (seen.has(name)) throw new Error(`two writer files give the ${name}`);
    seen.add(name);
  }
  return out;
}

const byOrder = (a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** The render formats of `writers`, in each writer's `order` (then by name): formats.js's table. */
export const formatTable = (writers) => writers.filter((w) => w.format).map((w) => ({ order: w.order, key: w.format.name, row: w.format })).sort(byOrder).map((x) => x.row);

/** The registry's writers of `writers`, in each one's `order` (then by name), without their order, each with its file's `keeps` for it. */
export const registryTable = (writers) =>
  writers
    .flatMap((w) => (w.registry ?? []).map((entry) => (w.keeps && Object.hasOwn(w.keeps, entry.name) ? { ...entry, keeps: w.keeps[entry.name] } : entry)))
    .map(({ order, ...entry }) => ({ order, key: entry.name, entry }))
    .sort(byOrder)
    .map((x) => x.entry);
