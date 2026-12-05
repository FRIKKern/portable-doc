// SPDX-License-Identifier: Apache-2.0
// lint --fix's repairs on a doc in memory, with no file reads, so the playground's browser
// bundle runs the same fix as `portable-doc lint --fix` and MCP lint fix: true. A heading
// that jumps a level becomes the level after the one before it, and the headings under it
// move with it; an empty paragraph is removed from the list that holds it; a word the team's
// terms list replaces gets the team's word; a word twice in a row loses one; a heading not in the
// team's case (lint.headingCase) is recased, its marks kept; a heading ending in . : ; or , loses the
// mark, its marks kept; a list of one item becomes a paragraph of its words, marks and id kept; a bullet list that
// reads as steps (lint.listSequence) becomes a numbered list, a leading "First, " off; a don't or do not
// other than lint.contractions asks is written the other way, capitals and apostrophe kept; a paragraph
// of Markdown typed as text is read as Markdown into its blocks, the first with its id; a heading
// with no id that links reach gets the anchor they reach as its id. Asked for (--fix-footnotes), a note no
// [n] marker uses is removed and the notes after it move up, their markers renumbered with them. An image
// with no alt gets its caption's words, or its figure's, a "Figure 3:" label off (image-alt); alt opening on "Image of" (lint.altRedundant)
// loses the phrase (alt-redundant). A link that says
// only "click here" gets the words of the heading or doc it opens (link-vague); an external one is left. A code block
// with no language gets the one its code clearly reads as; one too short or unclear is left, with why. An api-endpoint
// method in lower case is uppercased, and a {placeholder} of its path no param names gets a path param stub.
// A link to no address, "#", "#!" or javascript:void(0) is unwrapped, its words kept as plain text (link-empty).
// Zero-width characters and soft hyphens inside words and bidi controls are removed, but bidi beside right-to-left
// text in a right-to-left doc (hidden-characters).

import { footnoteBlock, footnoteMarkers, renumberMarkers } from '@portable-doc/text';
import { fillAlts } from './alt-caption.js';
import { anchors } from './anchors.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { headings as outline, isEmptyParagraph } from './lint-core.js';
import { fixApiEndpoints } from './lint-api-endpoint.js';
import { fixSingleItemLists } from './lint-callout-list.js';
import { fixListSequences } from './lint-list-sequence.js';
import { fixRedundantAlts } from './lint-alt-redundant.js';
import { fixContractions } from './lint-contractions.js';
import { fixLiteralMarkdown } from './lint-literal-markdown.js';
import { fixCases } from './lint-case.js';
import { fixHeadingPunctuation } from './lint-code-heading.js';
import { fixCodeLanguages } from './code-lang-guess.js';
import { links } from './link-list.js';
import { fixEmptyLinks } from './lint-link-empty.js';
import { fixHiddenChars } from './lint-hidden-chars.js';
import { fixVagueLinks } from './lint-link-vague.js';
import { linkedHeadings, ownAnchorLinks } from './lint-linked.js';
import { fixRepeats } from './lint-repeat.js';
import { fixTerms } from './lint-terms.js';
import { fixDates } from './lint-dates.js';
import { fixTypography } from './lint-typography.js';
import { fixFutureTense } from './lint-future-tense.js';
import { fixLatin } from './lint-latin.js';

// Word fix rounds at most: a terms list that turns words round in a ring ({ "a": "b", "b": "a" }) never settles.
const WORD_ROUNDS = 8;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Sets a heading block's level the way it states it: h1-h6 by its type, else by `level`, a string kept a string. */
export function setLevel(b, level) {
  if (/^h[1-6]$/.test(b.type)) b.type = `h${level}`;
  else b.level = typeof b.level === 'string' ? String(level) : level;
}

/**
 * lint --fix's heading-jump repair, shared with format --headings: each heading of `headings`
 * ({ b, path, level }, in doc order) that jumps a level becomes the level after the one before it,
 * and the headings under it move with it, until one at or above its old level. Sets the blocks in
 * place and returns the fixes, { rule: 'heading-jump', path, message }.
 */
export function closeJumps(headings) {
  const fixes = [];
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
  return fixes;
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

// A heading the terms fix renamed keeps the anchor links reach it by: one with no id of its own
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

// footnote-unused's fix: each note no marker uses taken out of the footnote block, and each note
// after one moved up, its markers [n] renumbered to its new place. Markers with no note stay as written.
function fixFootnotes(blocks) {
  const found = footnoteBlock(blocks);
  if (!found) return [];
  const path = `/blocks/${found.index}`;
  const used = new Set(footnoteMarkers(blocks).map((m) => m.n));
  const kept = [];
  const fixes = [];
  const renumber = new Map();
  found.block.notes.forEach((note, i) => {
    if (!used.has(i + 1)) return void fixes.push({ rule: 'footnote-unused', path, message: `note ${i + 1} -> removed` });
    kept.push(note);
    if (kept.length !== i + 1) renumber.set(i + 1, kept.length);
  });
  if (!fixes.length) return [];
  found.block.notes = kept;
  renumberMarkers(blocks, renumber);
  for (const [from, to] of renumber) fixes.push({ rule: 'footnote-unused', path, message: `[${from}] -> [${to}]` });
  return fixes;
}

// linked-heading-id: each heading with no id that links reach gets the anchor they reach as its id.
function pinLinked(blocks, counts) {
  const pins = new Map(linkedHeadings(blocks, outline(blocks), counts).map((h) => [h.path, h.anchor]));
  const fixes = [];
  eachBlock(blocks, (b, path) => {
    if (!pins.has(path)) return;
    b.id = pins.get(path);
    fixes.push({ rule: 'linked-heading-id', path, message: `no id -> ${b.id}` });
  });
  return fixes;
}

/**
 * Fixes `blocks` in place: { blocks, fixes, left }, each fix { rule, path, message } with the path
 * in the doc as given, and `left` the problems it chose not to fix, { rule, path, message } with why. `skip` holds rules not to fix (lint's --ignore); `terms` the team's words;
 * `headingCase` the team's heading case, 'sentence' or 'title' (none recased when unset);
 * `footnotes` true removes unused notes and renumbers the rest (--fix-footnotes; a note may be wanted);
 * `linkedAnchors` as lint's option of that name, the links that reach each #name (the doc's own #name links when unset);
 * `prose` { format, lang, quotes, dash, futureTense, latinAbbreviations, latinKeep }, lint.dateFormat and the doc's meta.lang: each date that reads one way only written in that
 * form; lint.quotes and lint.dash: spacing, dashes and quotes set in the doc language's way (typography); lint.futureTense true:
 * "will <verb>" after you, we, they or a singular subject written in the present (future-tense); lint.latinAbbreviations
 * true and lint.latinKeep: e.g., i.e., etc., vs. and cf. in English words written as plain words (latin-abbreviations);
 * `prose` { listSequence, kind }, lint.listSequence and the doc's meta.kind: each bullet list that reads as steps made numbered (list-sequence);
 * `prose` { altRedundant, altRedundantAdd, altRedundantRemove }: an alt's opening "Image of" taken off (alt-redundant);
 * `prose` { contractions }, lint.contractions: each contraction or written-out form written the team's way (contractions);
 * `linkedTitle(file, name)` the title a relative link opens, as fixVagueLinks takes it (unset, such vague links are left).
 * `left` holds the vague links, code blocks and alts left, with why.
 */
export function fixDoc(blocks, skip = new Set(), terms = undefined, headingCase = undefined, footnotes = false, linkedAnchors = undefined, prose = {}, linkedTitle = undefined) {
  // Before all, so the headings and lists it makes get the fixes below in this same pass and a second
  // finds nothing; its paths are the doc's as given, the paths after it the doc's with its blocks in.
  const literal = skip.has('literal-markdown') ? [] : fixLiteralMarkdown(blocks);
  // First, so its path is the doc's as given: the footnote block stays where it is.
  const fixes = footnotes && !skip.has('footnote-unused') ? fixFootnotes(blocks) : [];
  // First too, so each id is the anchor the links reach in the doc as given.
  const pinned = skip.has('linked-heading-id') ? [] : pinLinked(blocks, linkedAnchors ?? ownAnchorLinks(links(blocks)));
  // Before empty paragraphs go, so each path is the doc's as given; alt only from a caption, never made up.
  const alts = skip.has('image-alt') ? [] : fillAlts(blocks).filled.map((f) => ({ rule: 'image-alt', path: f.path, message: `no alt -> ${f.alt}` }));
  // The same: it only rewrites an alt, so it moves no block.
  const redundant = skip.has('alt-redundant') ? { fixes: [], left: [] } : fixRedundantAlts(blocks, prose);
  // Before empty paragraphs go, so each path is the doc's as given; only the words in a link and a "see" before it change.
  const vague = skip.has('link-vague') ? { fixes: [], left: [] } : fixVagueLinks(blocks, linkedTitle);
  // Before empty paragraphs go too; a link it unwraps keeps its words, so no paragraph empties.
  const unwrapped = skip.has('link-empty') ? [] : fixEmptyLinks(blocks);
  // Before empty paragraphs go too; it only sets a language, so it moves no block.
  const code = skip.has('code-language') ? { fixes: [], left: [] } : fixCodeLanguages(blocks);
  // Before empty paragraphs go too; it only sets a method and adds params, so it moves no block.
  const endpoints = skip.has('api-endpoint-params') ? [] : fixApiEndpoints(blocks);
  // Before empty paragraphs go, so each path is the doc's as given.
  const wording = !skip.has('hidden-characters') || !skip.has('terms') || !skip.has('repeated-word') || (headingCase !== undefined && !skip.has('heading-case')) || !skip.has('heading-punctuation') || (prose.format !== undefined && !skip.has('date-format')) || (prose.quotes !== undefined && !skip.has('typography')) || (prose.futureTense === true && !skip.has('future-tense')) || (prose.latinAbbreviations === true && !skip.has('latin-abbreviations'));
  const before = wording ? anchors(outline(blocks)) : [];
  // Before the word fixes, so a term or a doubled word a hidden character split is whole for them; a heading whose
  // anchor it moves keeps the old one as its id, as the word fixes do.
  const hidden = skip.has('hidden-characters') ? [] : fixHiddenChars(blocks, prose.lang);
  // Again until a round fixes nothing, so a second fix finds nothing: a recased heading can make a
  // term ("node setup" -> "Node Setup"), a term a doubled word, and "the the the" loses one word a round.
  const words = [];
  for (let round = 0; round < WORD_ROUNDS; round++) {
    const found = [
      ...(skip.has('terms') ? [] : fixTerms(blocks, terms)),
      ...(skip.has('repeated-word') ? [] : fixRepeats(blocks)),
      ...(skip.has('heading-case') ? [] : fixCases(blocks, headingCase, terms)),
      ...(skip.has('heading-punctuation') ? [] : fixHeadingPunctuation(blocks)),
      ...(skip.has('date-format') ? [] : fixDates(blocks, prose.format, prose.lang)),
      ...(skip.has('typography') ? [] : fixTypography(blocks, prose)),
      ...(skip.has('future-tense') ? [] : fixFutureTense(blocks, { on: prose.futureTense, lang: prose.lang })),
      ...(skip.has('latin-abbreviations') ? [] : fixLatin(blocks, prose)),
      ...(skip.has('contractions') ? [] : fixContractions(blocks, prose.contractions)),
    ];
    if (!found.length) break;
    for (const fix of found) words.push(fix);
  }
  if (words.length || hidden.length) keepAnchors(blocks, before);
  // After the word fixes, so their paths into the list's item are the doc's as given; the paragraph keeps the list's path.
  const lists = skip.has('list-single-item') ? [] : fixSingleItemLists(blocks);
  // In place too, at the same path: with prose.listSequence true, a bullet list that reads as steps becomes a numbered one.
  if (!skip.has('list-sequence')) for (const fix of fixListSequences(blocks, prose.listSequence, { kind: prose.kind })) lists.push(fix);
  const headings = [];
  const empty = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) headings.push({ b, path, level: levelOf(b) });
    else if (isEmptyParagraph(b)) empty.push(path);
  });
  if (!skip.has('heading-jump')) for (const fix of closeJumps(headings)) fixes.push(fix);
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
  for (const fix of lists) fixes.push(fix);
  for (const fix of literal) fixes.push(fix);
  for (const fix of pinned) fixes.push(fix);
  for (const fix of alts) fixes.push(fix);
  for (const fix of redundant.fixes) fixes.push(fix);
  for (const fix of vague.fixes) fixes.push(fix);
  for (const fix of unwrapped) fixes.push(fix);
  for (const fix of hidden) fixes.push(fix);
  for (const fix of code.fixes) fixes.push(fix);
  for (const fix of endpoints) fixes.push(fix);
  return { blocks, fixes, left: [...vague.left, ...code.left, ...redundant.left] };
}
