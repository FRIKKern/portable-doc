// SPDX-License-Identifier: Apache-2.0
// render's --cite, --references and --latex-bib: the references doc read, and the doc's [@key] citations
// turned into references by @portable-doc/text's citeDoc before any writer runs. Reads only the doc
// --references names inside the doc's folder, or the one portable-doc.json names; fetches nothing.

import fs from 'node:fs';
import path from 'node:path';
import { citeDoc } from '@portable-doc/text';
import { readConfig } from './config.js';
import { UsageError, configFrom, load } from './shared.js';
import { shown } from './words.js';

const STYLES = ['numeric', 'author-year'];

/** The usage error --cite, --references or --latex-bib makes with `format`, or null. */
export function citeError(opts, format) {
  if (opts.cite === undefined) return opts.references !== undefined ? '--references is for --cite' : opts.latexBib ? '--latex-bib is for --cite' : null;
  if (!STYLES.includes(opts.cite)) return `--cite must be numeric or author-year, not "${shown(opts.cite)}"`;
  if (opts.roundTrip) return '--cite is not for --round-trip: the citations would not read back as written';
  if (opts.latexBib && format !== 'latex') return '--latex-bib is for --format latex';
  return null;
}

/** The path of the references doc: --references, inside the doc's folder, else portable-doc.json's. */
export function referencesFile(opts, file, io) {
  const folder = file === '-' ? configFrom(io) : path.dirname(path.resolve(file));
  if (opts.references === undefined) {
    const named = readConfig(folder)?.references ?? null;
    if (named === null) throw new UsageError('--cite needs the references doc: give --references <doc>, or "references" in portable-doc.json');
    return named;
  }
  let inside = false;
  try {
    const rel = path.relative(fs.realpathSync(folder), fs.realpathSync(opts.references));
    inside = rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel);
  } catch {
    inside = false;
  }
  if (!inside) throw new UsageError(`--references takes a doc that exists inside the doc's folder, not "${shown(opts.references)}"`);
  return opts.references;
}

/**
 * `doc` with its citations as --cite asks: { doc, entries } (with --latex-bib the doc as it is and
 * toLatex's bibliography option instead), each unknown key named on stderr; or { failure } to print.
 * `referencesCache`, when given, reuses already-loaded references docs keyed by resolved path.
 */
export async function citeFor(doc, opts, file, io, inputName, referencesCache = null) {
  const target = referencesFile(opts, file, io);
  const key = path.resolve(target);
  const cached = referencesCache?.get(key);
  const name = cached?.name ?? shown(path.relative(process.cwd(), target) || target);
  const loaded = cached ? { doc: cached.doc } : await load(target, io);
  if (loaded.failure) return { failure: `${name}: not read as the references doc: ${loaded.failure.message}` };
  const cited = citeDoc(doc, loaded.doc, { style: opts.cite });
  for (const { key, path: at } of cited.missing) io.stderr(`${inputName}: ${at}: [@${shown(key)}] names no entry of ${name}; kept as written\n`);
  if (cited.more) io.stderr(`${inputName}: ${cited.more} more unknown citation keys; kept as written\n`);
  // `entries`: how many blocks at the end of the doc are the References section's entries.
  if (!opts.latexBib) return { doc: cited.doc, entries: cited.keys.size };
  return { doc, bibliography: { name: path.basename(target).replace(/\.[^.]*$/, ''), keys: cited.keys } };
}
