// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's kinds and check's structure check: a kind (an RFC, a runbook) lists the sections its docs
// must have, in order, and check names what each doc lacks. Nothing Node-only, so the playground can bundle it.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { closest } from './closest.js';
import { stats } from './doc-stats.js';
import { shown } from './shown.js';

export const KIND_KEYS = ['match', 'sections'];
export const SECTION_KEYS = ['heading', 'level', 'aliases', 'optional', 'minWords'];
/** The structure check's rules. */
export const STRUCTURE_RULES = ['missing-section', 'section-order', 'short-section', 'unknown-kind'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim() !== '';
const texts = (v) => Array.isArray(v) && v.every(text);

/** What is wrong with portable-doc.json's kinds, as { what, at, near? } (at the path under kinds), or null. */
export function kindsWrong(kinds) {
  if (!isMap(kinds)) return { what: '"kinds" must be an object such as { "rfc": { "match": "rfcs/**", "sections": [{ "heading": "Problem" }] } }', at: [] };
  for (const [name, kind] of Object.entries(kinds)) {
    if (!isMap(kind)) return { what: `"kinds.${name}" must be an object with match and sections`, at: [name] };
    for (const key of Object.keys(kind)) if (!KIND_KEYS.includes(key)) return { what: `unknown key "kinds.${name}.${key}"; the kind keys: ${KIND_KEYS.join(', ')}`, at: [name, key], near: closest(key, KIND_KEYS) };
    if (kind.match !== undefined && !(text(kind.match) || (texts(kind.match) && kind.match.length))) return { what: `"kinds.${name}.match" must be a glob, from this file's folder, or a list of them, such as "rfcs/**"`, at: [name, 'match'] };
    if (!(Array.isArray(kind.sections) && kind.sections.length)) return { what: `"kinds.${name}.sections" must be a list of sections, such as [{ "heading": "Problem" }]`, at: [name, 'sections'] };
    for (const [i, s] of kind.sections.entries()) {
      const at = [name, 'sections', i];
      const where = `kinds.${name}.sections[${i}]`;
      if (!isMap(s) || !text(s.heading)) return { what: `"${where}" must be an object with a heading, such as { "heading": "Problem" }`, at };
      for (const key of Object.keys(s)) if (!SECTION_KEYS.includes(key)) return { what: `unknown key "${where}.${key}"; the section keys: ${SECTION_KEYS.join(', ')}`, at: [...at, key], near: closest(key, SECTION_KEYS) };
      if (s.level !== undefined && !(Number.isInteger(s.level) && s.level >= 1 && s.level <= 6)) return { what: `"${where}.level" must be a whole number from 1 to 6`, at: [...at, 'level'] };
      if (s.aliases !== undefined && !texts(s.aliases)) return { what: `"${where}.aliases" must be a list of headings, such as ["Background"]`, at: [...at, 'aliases'] };
      if (s.optional !== undefined && typeof s.optional !== 'boolean') return { what: `"${where}.optional" must be true or false`, at: [...at, 'optional'] };
      if (s.minWords !== undefined && !(Number.isInteger(s.minWords) && s.minWords >= 1)) return { what: `"${where}.minWords" must be a whole number from 1`, at: [...at, 'minWords'] };
    }
  }
  return null;
}

const fold = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The structure problems of `doc` (a blocks array or { meta, blocks }) as { rule, path, message }. Its kind is the one its
 * meta.kind names, else `matched` (the name of the kind whose match globs take its path, or undefined: no problems).
 * A section is the first top-level heading whose text is its heading or an alias, case-insensitive, at its level when it
 * gives one; its words are those up to the next heading as deep or shallower.
 */
export function structureProblems(doc, kinds, matched) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const names = Object.keys(kinds);
  if (typeof meta.kind === 'string' && !Object.hasOwn(kinds, meta.kind)) {
    const near = closest(meta.kind, names);
    return [{ rule: 'unknown-kind', path: '/meta/kind', message: `meta.kind "${shown(meta.kind)}" is not a kind portable-doc.json defines; the kinds: ${names.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}` }];
  }
  const name = typeof meta.kind === 'string' ? meta.kind : matched;
  if (name === undefined) return [];
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const at = Array.isArray(doc) ? '' : '/blocks';
  const headings = [];
  for (const [i, b] of blocks.entries()) if (isMap(b) && typeof b.type === 'string' && isHeading(b)) headings.push({ i, level: levelOf(b), text: fold(toPlainText([b])) });
  const out = [];
  const found = [];
  for (const s of kinds[name].sections) {
    const wanted = [s.heading, ...(s.aliases ?? [])].map(fold);
    const h = headings.find((x) => wanted.includes(x.text) && (s.level === undefined || x.level === s.level));
    const label = `"${shown(s.heading)}"`;
    if (!h) {
      if (!s.optional) out.push({ rule: 'missing-section', path: '', message: `the ${name} kind needs a ${label} section${s.level ? ` (a level ${s.level} heading)` : ''}, and the doc has none` });
      continue;
    }
    const last = found.findLast((f) => f.h.i > h.i);
    if (last) out.push({ rule: 'section-order', path: `${at}/${h.i}`, message: `the ${name} kind puts ${label} after "${shown(last.s.heading)}", and the doc has it before` });
    found.push({ s, h });
    if (s.minWords !== undefined) {
      const end = headings.find((x) => x.i > h.i && x.level <= h.level)?.i ?? blocks.length;
      const words = stats(blocks.slice(h.i + 1, end)).words;
      if (words < s.minWords) out.push({ rule: 'short-section', path: `${at}/${h.i}`, message: `the ${label} section has ${words} word${words === 1 ? '' : 's'}, under the ${name} kind's ${s.minWords} (minWords)` });
    }
  }
  return out;
}
