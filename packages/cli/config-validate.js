// SPDX-License-Identifier: Apache-2.0
// `config --validate`: a portable-doc.json and every file its extends chain reaches, checked by the strict
// reader in a collect-all loop: each problem is noted at its key's line and column, the key taken out and the
// reader run again, so one run lists them all. The reader itself still stops at the first for every other command.

import fs from 'node:fs';
import path from 'node:path';
import { pointerOffsets } from './check-sarif.js';
import { EXTENDS_MAX, PROFILES } from './config-extends.js';
import { blankJsonc, parseJsonc } from './config-jsonc.js';
import { outside, parseConfig, repoRoot } from './config.js';
import { insideFolder, readInside, realPath } from './inside-folder.js';
import { errorOffset, lineColumn } from './json.js';
import { UsageError } from './usage-error.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const pointerOf = (at) => at.map((part) => `/${String(part).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
// The most problems one file lists; the loop stops there.
const MOST = 500;

/** `data` with the value at `at` taken out (a list item spliced), or null when nothing is there to take. */
function without(data, at) {
  const copy = structuredClone(data);
  const holder = at.slice(0, -1).reduce((v, k) => (isMap(v) || Array.isArray(v) ? v[k] : undefined), copy);
  const last = at.at(-1);
  if (Array.isArray(holder) && Number.isInteger(last) && last < holder.length) holder.splice(last, 1);
  else if (isMap(holder) && Object.hasOwn(holder, last)) delete holder[last];
  else return null;
  return copy;
}

/** A problem in the file `name` whose text is `text`: at the quoted key `at` names (a list item's or the root's value), with its line and column. */
function placed(name, text, offsets, at, message, near) {
  let found = at;
  while (found.length && !offsets.has(pointerOf(found))) found = found.slice(0, -1);
  let offset = offsets.get(pointerOf(found)) ?? 0;
  const key = found.at(-1);
  if (typeof key === 'string') offset = Math.max(text.lastIndexOf(JSON.stringify(key), offset), 0);
  return { file: name, ...lineColumn(text, offset), key: at.length ? at.join('.') : null, message, near: near ?? null };
}

/** Whether `p`, from `dir`, is a folder (`folder`) or a file there, under the repo by real path; one outside it is not looked at. */
function there(dir, p, folder) {
  const real = insideFolder(repoRoot(dir), path.resolve(dir, p), { self: true });
  if (real === null) return false;
  try {
    const stat = fs.statSync(real);
    return folder ? stat.isDirectory() : stat.isFile();
  } catch {
    return false;
  }
}

/** Every problem of the portable-doc.json `file` (a real path), then of the files its extends reaches, into `problems`; `seen` the files on the chain so far. */
function check(file, problems, seen) {
  const name = shown(path.relative(process.cwd(), file) || file);
  const text = readInside(repoRoot(path.dirname(file)), file, { encoding: 'utf8' });
  const body = blankJsonc(text);
  let data;
  try {
    data = parseJsonc(text);
  } catch (error) {
    return void problems.push({ file: name, ...lineColumn(text, errorOffset(body) ?? 0), key: null, message: `cannot be read as JSON (${error.message})`, near: null });
  }
  const offsets = pointerOffsets(body);
  const add = (at, message, near) => problems.push(placed(name, text, offsets, at, message, near));
  for (let n = 0; ; n++) {
    try {
      parseConfig(data, name, file);
      break;
    } catch (error) {
      if (n === MOST) return;
      if (!(error instanceof UsageError)) throw error;
      const at = Array.isArray(error.at) ? error.at : [];
      add(at, error.message.slice(`${name}: `.length), error.near);
      const rest = at.length ? without(data, at) : null;
      if (rest === null) return;
      data = rest;
    }
  }
  const dir = path.dirname(file);
  // Paths the reader takes as written but a run reads: each must be there.
  const folders = isMap(data.versions) ? data.versions.folders : undefined;
  for (const [i, f] of (Array.isArray(folders) ? folders : []).entries()) if (!there(dir, f, true)) add(['versions', 'folders', i], `versions.folders names ${shown(f)}, which is not a folder`);
  for (const [i, d] of (data.lint?.dictionaries ?? []).entries()) if (typeof d === 'string' && !there(dir, d, false)) add(['lint', 'dictionaries', i], `lint.dictionaries names ${shown(d)}, which is not a file`);
  if (typeof data.templates === 'string' && !there(dir, data.templates, true)) add(['templates'], `"templates" names ${shown(data.templates)}, which is not a folder`);
  if (typeof data.references === 'string' && !there(dir, data.references, false)) add(['references'], `"references" names ${shown(data.references)}, which is not a file`);
  // A glob is held against a path from this file's folder, so one from the root or above it never matches.
  for (const [i, g] of (data.exclude ?? []).entries()) if (g.startsWith('/') || g.split('/').includes('..')) add(['exclude', i], `"exclude" glob ${shown(g)} never matches: globs are paths inside this file's folder, such as "drafts/**"`);
  const value = data.extends;
  if (typeof value !== 'string' || Object.hasOwn(PROFILES, value)) return;
  const refuse = (why) => add(['extends'], `extends ${shown(value)} ${why}`);
  if (path.isAbsolute(value) || /^[a-z][a-z\d+.-]*:/i.test(value)) return refuse('must be "strict", "relaxed" or a path from this file\'s folder; nothing is fetched');
  if (!there(dir, value, false)) return refuse('is not a file');
  const next = realPath(path.resolve(dir, value));
  if (next === null) return refuse('is not a file');
  if (outside(path.relative(repoRoot(dir), next))) return refuse('is outside the repo');
  if (seen.includes(next)) return refuse(`makes a cycle: ${[...seen, next].map((f) => shown(path.relative(process.cwd(), f) || f)).join(' -> ')}`);
  if (seen.length > EXTENDS_MAX) return refuse(`reaches more than ${EXTENDS_MAX} configs`);
  check(next, problems, [...seen, next]);
}

/** The portable-doc.json `file` and its extends chain checked: every problem as { file, line, column, key, message, near }, near the closest allowed name. */
export function validateConfig(file) {
  // The file itself under the repo of the folder it is in, by real path: a portable-doc.json that is a symlink out is not read.
  const real = insideFolder(repoRoot(realPath(path.dirname(path.resolve(file))) ?? path.dirname(path.resolve(file))), file);
  if (real === null) return [{ file: shown(path.relative(process.cwd(), path.resolve(file)) || file), line: 1, column: 1, key: null, message: 'is a symlink to a file outside the repo; it is not read', near: null }];
  const problems = [];
  check(real, problems, [real]);
  return problems;
}
