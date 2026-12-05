// SPDX-License-Identifier: Apache-2.0
// Codelists: portable-doc.json's codelists maps a codelist id to a JSON file of [{ code, label }] in the repo.
// render fills a codelist block's missing label from its list, and check's codelist check reports values
// not in their list and stored labels that differ from it. The files are read inside the repo only, never fetched.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { CONFIG_FILE, outside, readConfig, repoRoot } from './config.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** The largest list file read: 1 MB. */
export const MAX_CODELIST_BYTES = 1024 * 1024;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const codeOf = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? `${v}` : '');
const labelOf = (b) => (typeof b._code_label === 'string' ? b._code_label.trim() : '');

/**
 * Each codelist id `config` sets to a Map of its codes to their labels, read from its file; null when it sets none.
 * A file outside the repo, not there, over 1 MB, or not a list of { code, label } is a usage error naming portable-doc.json.
 */
export function codelistsOf(config) {
  if (!isMap(config?.codelists)) return null;
  const where = config.file ? shown(path.relative(process.cwd(), config.file) || config.file) : CONFIG_FILE;
  const root = repoRoot(config.dir);
  const lists = new Map();
  for (const [id, file] of Object.entries(config.codelists)) {
    const bad = (why) => new UsageError(`${where}: codelists.${shown(id)} ${shown(path.relative(config.dir, file) || file)} ${why}`);
    let real;
    try {
      real = fs.realpathSync(file);
    } catch (error) {
      throw bad(`cannot be read (${error.code ?? error.message})`);
    }
    if (outside(path.relative(root, real))) throw bad('is outside the repo; a codelist is read inside it only, never fetched');
    const stat = fs.statSync(real);
    if (!stat.isFile()) throw bad('is not a file');
    if (stat.size > MAX_CODELIST_BYTES) throw bad('is over 1 MB');
    let data;
    try {
      data = JSON.parse(fs.readFileSync(real, 'utf8'));
    } catch (error) {
      throw bad(`cannot be read as JSON (${error.message})`);
    }
    if (!Array.isArray(data) || !data.every((e) => isMap(e) && codeOf(e.code) !== '' && (e.label === undefined || typeof e.label === 'string'))) throw bad('must be a list of { "code": "NO", "label": "Norway" }');
    lists.set(id, new Map(data.map((e) => [codeOf(e.code), (e.label ?? '').trim()])));
  }
  return lists;
}

/** Each codelist block under the doc's blocks, nested ones too, whose list `lists` holds: { block, path, list, code }. */
function listed(doc, lists) {
  const out = [];
  eachBlock(blocksOf(doc), (block, at) => {
    const list = block.type === 'codelist' && typeof block.codelistId === 'string' ? lists.get(block.codelistId) : undefined;
    if (list && codeOf(block.value) !== '') out.push({ block, path: at, list, code: codeOf(block.value) });
  });
  return out;
}

/** Whether any block of `doc` is a codelist, the only docs the codelist check has anything to read in. */
export function hasCodelist(doc) {
  let found = false;
  eachBlock(blocksOf(doc), (block) => {
    if (block.type === 'codelist') found = true;
  });
  return found;
}

/** The codelist check's problems in one doc: { rule, path, message }; `lists` is codelistsOf's. */
export function codelistProblems(doc, lists) {
  const out = [];
  for (const { block, path: at, list, code } of listed(doc, lists)) {
    const id = shown(block.codelistId);
    if (!list.has(code)) out.push({ rule: 'codelist-unknown', path: at, message: `${shown(code)} is not in codelist ${id}` });
    else if (labelOf(block) !== '' && list.get(code) !== '' && labelOf(block) !== list.get(code)) out.push({ rule: 'codelist-label', path: at, message: `${shown(code)} is labelled ${shown(labelOf(block))}, and codelist ${id} says ${shown(list.get(code))}` });
  }
  return out;
}

/**
 * `doc` with each codelist block that stores no label given its list's label for its code, from the codelists of
 * the portable-doc.json found from `file`'s folder (stdin, "-": the working folder). The doc itself is not changed;
 * with no codelists, or nothing to fill, it is returned as is.
 */
export function withCodelistLabels(doc, file) {
  if (!hasCodelist(doc)) return doc;
  const lists = codelistsOf(readConfig(file === '-' ? process.cwd() : path.dirname(path.resolve(file))));
  if (!lists) return doc;
  const filled = new Map(listed(doc, lists).filter((r) => labelOf(r.block) === '' && r.list.get(r.code)).map((r) => [r.block, { ...r.block, _code_label: r.list.get(r.code) }]));
  if (!filled.size) return doc;
  const copy = (v, d) => {
    if (d >= MAX_VALUE_DEPTH) return v;
    if (filled.has(v)) return filled.get(v);
    if (Array.isArray(v)) return v.map((x) => copy(x, d + 1));
    return isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x, d + 1)])) : v;
  };
  return copy(doc, 0);
}
