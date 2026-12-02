// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --fix`: the lint problems fixable without guessing words. A heading
// that jumps a level becomes the level after the one before it, and the headings under it
// move with it; an empty paragraph is removed from the list that holds it; a word the team's
// terms list replaces gets the team's word; a word said twice in a row loses one copy.

import fs from 'node:fs';
import { anchors } from './anchors.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { outline } from './commands/outline.js';
import { lossyAt } from './json.js';
import { isEmptyParagraph } from './lint-core.js';
import { fixRepeats } from './lint-repeat.js';
import { fixTerms } from './lint-terms.js';
import { UsageError, isRenderable, jsonText, parseDoc, read, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function setLevel(b, level) {
  if (/^h[1-6]$/.test(b.type)) b.type = `h${level}`;
  else b.level = typeof b.level === 'string' ? String(level) : level;
}

// The value a block path names, from the doc's { blocks }; undefined when a step is missing.
function at(blocks, pointer) {
  let node = { blocks };
  for (const step of pointer.split('/').slice(1)) {
    const key = step.replace(/~1/g, '/').replace(/~0/g, '~');
    node = (Array.isArray(node) || isMap(node)) && Object.hasOwn(node, key) ? node[key] : undefined;
  }
  return node;
}

// A heading the terms or repeated-word fix renamed keeps the anchor links reach it by: one with no id of its own
// whose anchor moved gets its old anchor as its id; again until none moves, as one can shift a repeat's -2.
function keepAnchors(blocks, before) {
  const heads = [];
  eachBlock(blocks, (b) => void (isHeading(b) && heads.push(b)));
  for (let moved = true; moved; ) {
    moved = false;
    anchors(outline(blocks)).forEach((anchor, i) => {
      const own = typeof heads[i].id === 'string' && heads[i].id.trim() !== '';
      if (anchor !== before[i] && !own) [heads[i].id, moved] = [before[i], true];
    });
  }
}

/**
 * Fixes `blocks` in place: { blocks, fixes }, each fix { rule, path, message } with the path
 * in the doc as given. `skip` holds rules not to fix (lint's --ignore); `terms` the team's words.
 */
export function fixDoc(blocks, skip = new Set(), terms = undefined) {
  const fixes = [];
  // Before empty paragraphs go, so each path is the doc's as given.
  const before = skip.has('terms') && skip.has('repeated-word') ? [] : anchors(outline(blocks));
  const words = skip.has('terms') ? [] : fixTerms(blocks, terms);
  const twice = skip.has('repeated-word') ? [] : fixRepeats(blocks);
  if (words.length || twice.length) keepAnchors(blocks, before);
  const headings = [];
  const empty = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) headings.push({ b, path, level: levelOf(b) });
    else if (isEmptyParagraph(b)) empty.push(path);
  });
  if (!skip.has('heading-jump')) {
    // Each fixed jump shifts the headings under it until one at or above its old level.
    const shifts = [];
    let previous = null;
    for (const h of headings) {
      while (shifts.length && h.level <= shifts.at(-1).level) shifts.pop();
      let level = h.level + (shifts.length ? shifts.at(-1).total : 0);
      if (previous !== null && level > previous + 1) {
        shifts.push({ level: h.level, total: previous + 1 - h.level });
        level = previous + 1;
      }
      if (level !== h.level) {
        setLevel(h.b, level);
        fixes.push({ rule: 'heading-jump', path: h.path, message: `h${h.level} -> h${level}` });
      }
      previous = level;
    }
  }
  if (!skip.has('empty-paragraph')) {
    const removed = [];
    // Last first, so each removal leaves the paths before it as they were.
    for (const path of empty.reverse()) {
      const cut = path.lastIndexOf('/');
      const list = at(blocks, path.slice(0, cut));
      const index = Number(path.slice(cut + 1));
      if (!Array.isArray(list) || !Number.isInteger(index)) continue;
      list.splice(index, 1);
      removed.push({ rule: 'empty-paragraph', path, message: 'removed' });
    }
    for (const fix of removed.reverse()) fixes.push(fix);
  }
  for (const fix of words) fixes.push(fix);
  for (const fix of twice) fixes.push(fix);
  return { blocks, fixes };
}

/** Where --fix puts each fixed doc: { write } for --write, else { output } (null for stdout). Throws UsageError. */
export function fixTarget(opts, files, one) {
  if (!opts.fix) {
    if (opts.write || opts.output !== undefined) throw new UsageError('-o and --write write the fixed doc, so they go with --fix');
    return null;
  }
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.write) {
    if (!files.length || files.includes('-')) throw new UsageError('--write rewrites files, so it needs files, not stdin');
    return { write: true };
  }
  if (!one) throw new UsageError('--fix without --write fixes one doc; give one file, or --write');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output === null && opts.json) throw new UsageError('--fix prints the doc on stdout, so --json needs -o or --write');
  if (output !== null && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  return { output };
}

/** Read, fix and write one input, naming each fix on stderr: { name, doc } or { name, failure }. */
export async function loadFixed(file, io, target, skip, terms) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return input;
  if (!isRenderable(input.doc)) return { name: input.name, failure: { kind: 'doc', message: 'not a doc: a blocks array or { "blocks": [...] }' } };
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return { name: input.name, failure: { kind: 'lossy', message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  const { fixes } = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, skip, terms);
  io.stderr(fixes.map((f) => `${input.name}: fixed ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  const output = target.write ? (fixes.length ? file : null) : target.output;
  if (output === null) {
    if (!target.write) io.stdout(jsonText(input.doc));
    return input;
  }
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return { name: shown(output), failure: { kind: 'write', message: `cannot write: ${writeWords(error)}` } };
  }
  return input;
}
