// SPDX-License-Identifier: Apache-2.0
// [@key] citations in `portable-doc lsp`, when portable-doc.json names a references doc: completion after
// "[@ offers each key with its entry's words as detail, filtered as typed; hover on a key shows the entry's
// full reference line; and a key with no entry gets a Warning, code citation-missing, with a quick fix to
// the closest key. Citations are found by citations.js's pass, the one check's links check runs. The
// references doc is read only under MAX_DOC_BYTES, and again only when its size or time on disk changes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointerOffsets } from './check-sarif.js';
import { citedKeys, missingCitations } from './citations.js';
import { closest } from './closest.js';
import { readConfig } from './config.js';
import { eachBlock } from './block-walk.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, rangeAt, valueEnd } from './lsp-text.js';

const WARNING = 2;
const REFERENCE = 18;
export const CITATION_MISSING = 'citation-missing';
// What, after a key, makes it a longer key, as citations.js reads keys.
const LONGER = /^[\p{L}\p{N}_:.#$%&+?<>~/-]*[\p{L}\p{N}_]/u;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A block's words: every text value under it, in order, spaces collapsed.
const wordsOf = (v, out = []) => {
  if (Array.isArray(v)) for (const x of v) wordsOf(x, out);
  else if (isMap(v)) {
    if (typeof v.value === 'string' && (v.type === 'text' || v.type === 'code')) out.push(v.value);
    for (const k of ['content', 'children']) if (k in v) wordsOf(v[k], out);
  }
  return out;
};
// Text as Markdown shows it, its marks escaped.
const plain = (s) => s.replace(/[\\`*_[\]<>#|~]/g, '\\$&');
const line = (parts) => parts.join('').replace(/\s+/g, ' ').trim();

// The references doc read last, by its path: its size and time on disk, and its entries.
const read = new Map();

/** The references doc portable-doc.json above `file` names: a Map of key to { detail, full }, or null for none, one too big or one that does not parse. */
export function referencesFor(file) {
  let refs;
  try {
    refs = file ? readConfig(path.dirname(file))?.references : null;
  } catch {
    return null;
  }
  if (!refs) return null;
  let stat;
  try {
    stat = fs.statSync(refs);
  } catch {
    read.delete(refs);
    return null;
  }
  const kept = read.get(refs);
  if (kept && kept.size === stat.size && kept.mtimeMs === stat.mtimeMs) return kept.entries;
  let entries = null;
  if (stat.size <= MAX_DOC_BYTES) {
    try {
      const doc = JSON.parse(fs.readFileSync(refs, 'utf8').replace(/^\uFEFF/, ''));
      entries = new Map();
      eachBlock(Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [], (block) => {
        if (typeof block.id !== 'string' || block.id === '' || entries.has(block.id)) return;
        const words = wordsOf(block.content ?? []);
        // The detail is the entry's first words (bibtex import's "Authors (year). Title. Venue."), the full line all of them.
        entries.set(block.id, { detail: line(words.slice(0, 1)) || block.id, full: line(words) || block.id });
      });
    } catch {
      entries = null;
    }
  }
  read.set(refs, { size: stat.size, mtimeMs: stat.mtimeMs, entries });
  return entries;
}

/** Whether a workspace/didChangeWatchedFiles notification names a references doc read before, so open docs' citations may have moved. */
export const referencesChanged = (params) =>
  (params?.changes ?? []).some((c) => {
    try {
      return typeof c?.uri === 'string' && read.has(fileURLToPath(c.uri));
    } catch {
      return false;
    }
  });

// The citation string the position is in: { from, keys }, from the text offset of its opening quote's next character.
function citationAt(text, starts, position) {
  const at = offsetAt(text, starts, position);
  const start = starts[position.line] ?? text.length;
  const end = starts[position.line + 1] ?? text.length;
  for (const m of text.slice(start, end).matchAll(/"(\s*\[[^[\]"\\\n]*\]\s*)"/g)) {
    const from = start + m.index + 1;
    if (at >= from && at <= from + m[1].length) return { from, keys: citedKeys(m[1]) };
  }
  return null;
}

/** Completion after "[@ (or "; @" further in) in a string: each key of the references doc starting with what is typed, its entry's words as detail. */
export function citationCompletion(text, position, file) {
  const starts = lineStarts(text);
  const at = offsetAt(text, starts, position);
  const typed = /"\s*\[(?:[^[\]"\\\n]*[\s;])?-?@([\p{L}\p{N}_:.#$%&+?<>~/-]*)$/u.exec(text.slice(starts[position.line] ?? text.length, at));
  if (!typed) return null;
  const entries = referencesFor(file);
  if (!entries) return null;
  const prefix = typed[1].toLowerCase();
  const range = { start: positionAt(starts, at - typed[1].length), end: positionAt(starts, at) };
  const items = [...entries]
    .filter(([key]) => key.toLowerCase().startsWith(prefix))
    .map(([key, entry]) => ({ label: key, kind: REFERENCE, detail: entry.detail, documentation: entry.full, textEdit: { range, newText: key } }));
  return { isIncomplete: false, items };
}

/** The hover on a cited key that the references doc has: its entry's full reference line. */
export function citationHover(text, position, file) {
  const starts = lineStarts(text);
  const cite = citationAt(text, starts, position);
  if (!cite) return null;
  const at = offsetAt(text, starts, position);
  const hit = cite.keys.find((k) => at >= cite.from + k.index && at <= cite.from + k.index + k.key.length);
  const entry = hit && referencesFor(file)?.get(hit.key);
  if (!entry) return null;
  const from = cite.from + hit.index;
  return { contents: { kind: 'markdown', value: `**@${plain(hit.key)}**\n\n${plain(entry.full)}` }, range: { start: positionAt(starts, from), end: positionAt(starts, from + hit.key.length) } };
}

/** A Warning, code citation-missing, on each cited key the references doc lacks, at the key, naming the closest key. None without a references doc. */
export function citationDiagnostics(text, file) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed) return [];
  const entries = referencesFor(file);
  if (!entries) return [];
  const missing = missingCitations(parsed.doc, new Set(entries.keys()));
  if (!missing.length) return [];
  const starts = lineStarts(text);
  const offsets = pointerOffsets(parsed.body);
  const keys = [...entries.keys()];
  const seen = new Map();
  return missing.map(({ key, path: block, at }) => {
    const literal = offsets.get(docPointer(parsed.doc, `${at}/value`));
    const near = closest(key, keys);
    const message = `[@${key}] is not in the references${near ? `; did you mean ${near}?` : ''}`;
    let range = rangeAt(text, starts, (offsets.get(docPointer(parsed.doc, block)) ?? 0) + parsed.shift);
    if (literal !== undefined) {
      // The key in the string's text, past any found there already and not the start of a longer key; a string
      // that escapes it keeps the block's range.
      const end = valueEnd(text, literal + parsed.shift);
      let from = text.indexOf(`@${key}`, seen.get(at) ?? literal + parsed.shift);
      while (from !== -1 && from < end && LONGER.test(text.slice(from + key.length + 1, end))) from = text.indexOf(`@${key}`, from + 1);
      if (from !== -1 && from + key.length + 1 < end) {
        seen.set(at, from + key.length + 1);
        range = { start: positionAt(starts, from + 1), end: positionAt(starts, from + 1 + key.length) };
      }
    }
    return { range, severity: WARNING, source: 'portable-doc', code: CITATION_MISSING, message, ...(near ? { data: { closest: near } } : {}) };
  });
}

/** The quick fix for each citation-missing diagnostic in the request that has a closest key: the key replaced by it. */
export function citationFixes(text, params) {
  const uri = params.textDocument?.uri;
  return (params.context?.diagnostics ?? [])
    .filter((d) => d?.code === CITATION_MISSING && typeof d.data?.closest === 'string' && d.range)
    .map((d) => ({ title: `Change to @${d.data.closest}`, kind: 'quickfix', diagnostics: [d], isPreferred: true, edit: { changes: { [uri]: [{ range: d.range, newText: d.data.closest }] } } }));
}
