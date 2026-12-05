// SPDX-License-Identifier: Apache-2.0
// lint's banned-words rule: the words a team must never publish (portable-doc.json lint.bannedWords, such as
// an unreleased product's code name), named wherever a reader meets them: text, headings, alt text,
// captions, link words, a link address's path and meta.title and meta.description; code only for an entry
// with inCode true, and not at all in a doc under one of its allowIn globs. No file or process access.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { decoded } from './link-list.js';
import { NOT_WORDS, isCode, spots } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The keys an entry of lint.bannedWords takes; word is the one it needs. */
export const BANNED_KEYS = ['word', 'reason', 'allowIn', 'inCode'];
// A word character in any script: an entry matches only with none next to it.
const WORD = '[\\p{L}\\p{N}_]';
const escape = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
// The words of a phrase may be spaced, hyphened or underscored: "Project Falcon", project-falcon, project_falcon. Text is
// read with each run of those cut to its first, so one separator is matched and no run is walked back over.
const SEPARATORS = /[\s_-]{2,}/gu;
const phrase = (word) => word.trim().replace(SEPARATORS, (run) => run[0]).split(/\s+/u).map(escape).join('[\\s_-]');

/** Why `list` is no lint.bannedWords value, null when it is one: a list of { word, reason?, allowIn?, inCode? }. */
export function bannedWrong(list) {
  if (!Array.isArray(list)) return 'must be a list of { "word": ..., "reason": ... } entries';
  for (const [i, e] of list.entries()) {
    const at = `"lint.bannedWords" entry ${i + 1}`;
    if (!isMap(e)) return `${at} must be an object with a word, such as { "word": "Project Falcon" }`;
    const unknown = Object.keys(e).find((k) => !BANNED_KEYS.includes(k));
    if (unknown !== undefined) return `${at} has the unknown key "${unknown}"; it takes ${BANNED_KEYS.join(', ')}`;
    if (typeof e.word !== 'string' || e.word.trim() === '') return `${at} needs a word, a word or phrase`;
    if (e.reason !== undefined && typeof e.reason !== 'string') return `${at}'s reason must be words`;
    if (e.allowIn !== undefined && !(Array.isArray(e.allowIn) && e.allowIn.every((g) => typeof g === 'string' && g !== ''))) return `${at}'s allowIn must be a list of globs, such as ["internal/**"]`;
    if (e.inCode !== undefined && typeof e.inCode !== 'boolean') return `${at}'s inCode must be true or false`;
  }
  return null;
}

/** A glob as a RegExp over a /-separated path: ** any folders, * and ? within one name (as config.js reads exclude). */
function globRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') (re += '(?:.*/)?'), (i += 2);
      else (re += '.*'), (i += 1);
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[\\^$.|+()[\]{}]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** Does a glob of `allowIn` take `fileName`: the doc's path as given, or its end from any folder on it (internal/** takes ../docs/internal/a.json). */
export function allowedIn(allowIn, fileName) {
  if (!Array.isArray(allowIn) || typeof fileName !== 'string' || fileName === '' || fileName === '-') return false;
  const file = fileName.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  const tails = [file];
  for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1)) tails.push(file.slice(i + 1));
  return allowIn.some((glob) => {
    const re = globRegex(glob.replace(/^\.\//, ''));
    return tails.some((t) => re.test(t));
  });
}

/** One case-insensitive RegExp matching every entry's word as whole words, each in its own group; null when there are none. */
export function bannedPattern(entries) {
  return entries.length ? new RegExp(`(?<!${WORD})(?:${entries.map((e) => `(${phrase(e.word)})`).join('|')})(?!${WORD})`, 'giu') : null;
}

/** Each string under `blocks` that is code: code blocks' strings and inline code's words, { path, value }. */
function codeSpots(blocks) {
  const nested = new Set();
  eachBlock(blocks, (b) => nested.add(b));
  const out = [];
  eachBlock(blocks, (block, path) => {
    const all = NOT_WORDS.includes(block.type);
    const walk = (v, depth, code) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) return v.forEach((x) => !nested.has(x) && walk(x, depth + 1, code));
      if (!isMap(v)) return;
      const inside = code || isCode(v);
      for (const [k, x] of Object.entries(v)) {
        if (inside && typeof x === 'string' && !['type', 'id', 'language', 'lang'].includes(k)) out.push({ path, value: x });
        else if (k !== 'marks' && typeof x === 'object' && !nested.has(x)) walk(x, depth + 1, inside);
      }
    };
    walk(block, 0, all);
  });
  return out;
}

const WHERE = { alt: ' in the alt text', caption: ' in the caption', title: ' in the title', label: ' in the label' };

/**
 * banned-words' problems: each use of a word of `bannedWords` (lint.bannedWords: [{ word, reason?, allowIn?, inCode? }])
 * in `blocks`' words, `linked` (links()) addresses' paths and `meta`.title and .description, case aside; code only for
 * an entry with inCode true, and no entry whose allowIn takes `fileName`. { rule, path, message, severity: 'error' }.
 */
export function bannedWordProblems(blocks, linked, { bannedWords, meta, fileName }, show = String) {
  // Longest first, so "Falcon X" is named as itself, not as "Falcon".
  const entries = (Array.isArray(bannedWords) ? bannedWords : []).filter((e) => isMap(e) && typeof e.word === 'string' && e.word.trim() !== '' && !allowedIn(e.allowIn, fileName)).sort((a, b) => b.word.length - a.word.length);
  const pattern = bannedPattern(entries);
  if (!pattern) return [];
  const out = [];
  const scan = (value, path, where, code = false) => {
    for (const m of value.replace(SEPARATORS, (run) => run[0]).matchAll(pattern)) {
      const entry = entries[m.findIndex((g, i) => i > 0 && g !== undefined) - 1];
      if (code && entry.inCode !== true) continue;
      const why = typeof entry.reason === 'string' && entry.reason.trim() !== '' ? `: ${show(entry.reason.trim())}` : '';
      out.push({ rule: 'banned-words', path, message: `"${show(m[0])}"${where} is a word the team must not publish${why}; take it out`, severity: 'error' });
    }
  };
  if (isMap(meta)) for (const key of ['title', 'description']) if (typeof meta[key] === 'string') scan(meta[key], `/meta/${key}`, '');
  for (const { path, holder, key } of spots(blocks)) scan(holder[key], path, WHERE[key] ?? '');
  for (const l of linked) {
    // The address's path: no scheme and host, no ?query or #fragment.
    const at = l.href.replace(/^[a-z][a-z0-9+.-]*:(?:\/\/[^/?#]*)?/i, '').replace(/[?#][\s\S]*$/, '');
    for (const segment of at.split('/')) if (segment !== '') scan(decoded(segment), l.path, ` in the address ${show(l.href)}`);
  }
  if (entries.some((e) => e.inCode === true)) for (const { path, value } of codeSpots(blocks)) scan(value, path, ' in code', true);
  return out;
}
