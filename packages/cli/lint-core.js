// SPDX-License-Identifier: Apache-2.0
// lint's rules, with no file or process access, so the docs-site playground bundles them for its
// Lint tab as `portable-doc lint` and the MCP lint tool use them.

import { footnoteBlock, footnoteMarkers, toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { actionLabelProblems } from './lint-action-label.js';
import { altRepeatedProblems, linkSelfProblems } from './lint-alt-self.js';
import { apiEndpointProblems } from './lint-api-endpoint.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { wordCount } from './doc-stats.js';
import { calloutEmptyProblems, singleItemProblems } from './lint-callout-list.js';
import { caseProblems, insecureProblems } from './lint-case.js';
import { chartCaptionProblems } from './lint-chart-caption.js';
import { codeLanguageProblems, headingPunctuationProblems } from './lint-code-heading.js';
import { calloutOveruseProblems } from './lint-callout-overuse.js';
import { codeLongProblems } from './lint-code-long.js';
import { listSequenceProblems } from './lint-list-sequence.js';
import { footnoteOveruseProblems } from './lint-footnote-overuse.js';
import { titleHeadingProblems } from './lint-heading-title.js';
import { videoCaptionsProblems } from './lint-video-captions.js';
import { contractionProblems } from './lint-contractions.js';
import { altRedundantProblems } from './lint-alt-redundant.js';
import { bannedWordProblems } from './lint-banned-words.js';
import { dateProblems } from './lint-dates.js';
import { futureTenseProblems } from './lint-future-tense.js';
import { domainProblems } from './lint-domains.js';
import { emphasisProblems } from './lint-emphasis.js';
import { equationDescriptionProblems } from './lint-equation-description.js';
import { hiddenCharProblems } from './lint-hidden-chars.js';
import { idStyleProblems } from './lint-id-style.js';
import { imageFormatProblems } from './lint-image-format.js';
import { latinProblems } from './lint-latin.js';
import { links } from './link-list.js';
import { linkEmptyProblems } from './lint-link-empty.js';
import { linkedHeadings, ownAnchorLinks } from './lint-linked.js';
import { listLeadInProblems } from './lint-list-leadin.js';
import { linkMismatchProblems } from './lint-link-mismatch.js';
import { headingFormProblems } from './lint-heading-form.js';
import { literalMarkdownProblems } from './lint-literal-markdown.js';
import { localProblems } from './lint-local.js';
import { proseSentences } from './readability.js';
import { repeatProblems } from './lint-repeat.js';
import { sectionEmptyProblems } from './lint-section-empty.js';
import { spellingProblems } from './lint-spelling.js';
import { imageHeavyProblems, tableWideProblems } from './lint-table-image.js';
import { tagProblems } from './lint-tags.js';
import { termProblems } from './lint-terms.js';
import { timeRelativeProblems } from './lint-time-relative.js';
import { typographyProblems } from './lint-typography.js';

/** Every rule lint checks, in the order it lists them. */
export const RULES = ['heading-jump', 'image-alt', 'link-words', 'empty-paragraph', 'duplicate-anchor', 'linked-heading-id', 'bare-url', 'long-paragraph', 'alt-filename', 'link-vague', 'table-head', 'long-sentence', 'repeated-word', 'link-ambiguous', 'heading-empty', 'heading-case', 'insecure-link', 'spelling', 'footnote-unused', 'footnote-missing', 'tag-unknown', 'link-domain', 'code-language', 'heading-punctuation', 'alt-repeated', 'link-self', 'heading-long', 'link-local', 'callout-empty', 'list-single-item', 'table-wide', 'image-heavy', 'image-format', 'date-format', 'literal-markdown', 'typography', 'emphasis-overuse', 'id-style', 'section-empty', 'code-long', 'callout-overuse', 'chart-caption', 'list-sequence', 'list-lead-in', 'footnote-overuse', 'heading-repeats-title', 'future-tense', 'latin-abbreviations', 'api-endpoint-params', 'video-captions', 'link-empty', 'contractions', 'alt-redundant', 'link-target-mismatch', 'hidden-characters', 'banned-words', 'heading-form', 'equation-description', 'action-label', 'time-relative', 'alt-long', 'terms'];

/**
 * The rules whose problems on a block depend on that block alone (and the options and the doc's meta), so a run over
 * part of a doc's top-level blocks finds the same problems there: check --cache keeps them per section (check-cache.js).
 */
export const SECTION_RULES = new Set(['image-alt', 'link-words', 'empty-paragraph', 'bare-url', 'long-paragraph', 'alt-filename', 'link-vague', 'table-head', 'long-sentence', 'repeated-word', 'heading-empty', 'insecure-link', 'code-language', 'heading-punctuation', 'heading-long', 'link-local', 'callout-empty', 'list-single-item', 'link-empty', 'alt-long', 'terms']);

/** How many words a paragraph may hold before long-paragraph flags it, unless told otherwise. */
export const MAX_WORDS = 150;

/** How many words a sentence may hold before long-sentence flags it, unless told otherwise. */
export const MAX_SENTENCE_WORDS = 35;
/** The fewest words a sentence limit may be. */
export const MIN_SENTENCE_WORDS = 10;

/** How many words a heading may hold before heading-long flags it, unless lint.headingMaxWords says otherwise. */
export const HEADING_MAX_WORDS = 12;
/** The range lint.headingMaxWords takes. */
export const HEADING_WORDS_RANGE = [3, 50];

const ADDRESS = ['href', 'src', 'poster', 'url'];
const blank = (v) => typeof v !== 'string' || v.trim() === '';
const IMAGE_FILE = /\.(?:jpe?g|png|gif|webp|avif|svg|bmp|tiff?|heic|heif|ico)$/i;

// One word with one slash between letters or digits (N/A, AC/DC, 24/7) is words, not a path.
const SLASHED_WORD = /^[a-z\d]+\/[a-z\d]+$/i;

/** Is `alt` a file name or path (IMG_1234.jpg, ./img/hero.png) rather than words about the image. */
export const isFileName = (alt) => {
  const a = alt.trim();
  return IMAGE_FILE.test(a) || (!/\s/.test(a) && ((a.includes('/') && !SLASHED_WORD.test(a)) || /_\d/.test(a)));
};

/** The most characters alt text may hold before alt-long flags it. */
export const MAX_ALT = 150;

// Link words that say nothing of where the link goes, English and Norwegian, matched whole.
const VAGUE = new Set(['click here', 'here', 'read more', 'more', 'this link', 'link', 'her', 'les mer', 'trykk her']);

// One code point of punctuation or white space, as the edges isVague leaves off.
const EDGE = /^[\p{P}\s]$/u;

// `text` with the punctuation and white space at either end left off. The end is read backward, a code point at a
// time, so a long run of them before other words costs its length once, not once for each place in it.
function trimEdges(text) {
  const start = /^[\p{P}\s]*/u.exec(text)[0].length;
  let end = text.length;
  while (end > start) {
    const low = text.charCodeAt(end - 1);
    const high = end - 2 >= start ? text.charCodeAt(end - 2) : 0;
    const size = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? 2 : 1;
    if (!EDGE.test(text.slice(end - size, end))) break;
    end -= size;
  }
  return text.slice(start, end);
}

/** Are a link's words only "click here", "read more" and the like: whole words, any case, outer punctuation aside. */
export const isVague = (text) => VAGUE.has(trimEdges(text).replace(/\s+/g, ' ').toLowerCase());

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v) => Array.isArray(v) && v.length > 0;

/** Does table `b` have a head row: head, header (true or a list), columns, or a first row marked header (or all its cells). */
export function hasHeadRow(b) {
  if (filled(b.head) || filled(b.header) || b.header === true || filled(b.columns)) return true;
  const first = Array.isArray(b.rows) ? b.rows[0] : undefined;
  if (!isMap(first)) return false;
  return !!first.header || (filled(first.cells) && first.cells.every((c) => isMap(c) && !!c.header));
}

// Link words folded for case and whitespace, so "The  Guide" and "the guide" read the same.
const foldWords = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** Where a link goes, for link-ambiguous: its #anchor and a trailing slash left off (a bare #anchor kept). */
export function placeOf(href) {
  const hash = href.indexOf('#');
  const base = hash > 0 ? href.slice(0, hash) : href;
  if (base.length <= 1 || !base.endsWith('/')) return base;
  // Read back from the end, so a long run of / before more of the address costs its length once.
  let end = base.length;
  while (end > 0 && base.charCodeAt(end - 1) === 0x2f) end--;
  return base.slice(0, end) || '/';
}

/** Is `b` a paragraph with no words and no link: what lint calls an empty paragraph. */
export const isEmptyParagraph = (b) => b.type === 'paragraph' && toPlainText([b]).trim() === '' && !links([b]).length;

// Every heading under `blocks`, nested ones too, as `portable-doc outline` lists them.
export function headings(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  return out;
}

// The block path `at` (a text node's pointer) sits in: the longest of `paths` it starts with. `known` (a Map)
// keeps each pointer climbed past and the block it led to, so many markers in one deep node, or many nodes under
// one deep spine, climb each step once, not once per marker.
function blockOf(at, paths, known) {
  const climbed = [];
  let p = at;
  let found;
  for (;;) {
    found = known.get(p);
    if (found !== undefined) break;
    if (!p.includes('/') || paths.has(p)) {
      found = p;
      break;
    }
    climbed.push(p);
    p = p.slice(0, p.lastIndexOf('/'));
  }
  for (const c of climbed) known.set(c, found);
  if (!known.has(p)) known.set(p, found);
  return found;
}

/**
 * The doc's footnote problems, read as the footnote import numbers markers: footnote-unused, a note
 * of the footnote block no [n] marker uses; footnote-missing, a marker [n] with no note n. A doc
 * with no footnote block has no notes, and its [n] may be anything, so it gives none.
 */
export function footnoteProblems(blocks, paths, show = String) {
  const found = footnoteBlock(blocks);
  if (!found) return [];
  const { notes } = found.block;
  const markers = footnoteMarkers(blocks);
  const used = new Set(markers.map((m) => m.n));
  const out = [];
  notes.forEach((note, i) => {
    if (used.has(i + 1)) return;
    const all = typeof note?.text === 'string' ? note.text.trim().split(/\s+/).filter(Boolean) : [];
    const words = all.slice(0, 6).join(' ') + (all.length > 6 ? '…' : '');
    out.push({ rule: 'footnote-unused', path: `/blocks/${found.index}`, message: `note ${i + 1}${words ? ` ("${show(words)}")` : ''} has no [${i + 1}] marker in the doc; refer to it or remove it` });
  });
  const told = new Set();
  const known = new Map();
  for (const m of markers) {
    const path = blockOf(m.at, paths, known);
    if (m.n <= notes.length || told.has(`${path} ${m.n}`)) continue;
    told.add(`${path} ${m.n}`);
    out.push({ rule: 'footnote-missing', path, message: `the marker [${m.n}] has no note ${m.n}: the footnote block holds ${notes.length} note${notes.length === 1 ? '' : 's'}; write the note or remove the marker` });
  }
  return out;
}

/**
 * A doc's problems, in rule order, each in document order: { rule, path, message }. `show` makes
 * an address, anchor or path from the doc safe to put in a message (the CLI escapes control and
 * bidi characters). `maxWords` is the most words a paragraph may hold (long-paragraph);
 * `maxSentenceWords` the most a sentence of prose may (long-sentence); `terms` the team's words,
 * { "e-mail": "email" }, each key flagged where the doc uses it (terms); `headingCase` 'sentence' or
 * 'title', each heading in another case flagged (heading-case, off when unset); `dictionary` a Set of
 * folded words, each other word named with suggestions (spelling, off when unset); `linkedAnchors` a Map of
 * #name to how many links reach it from the docs linted with this one (lint-linked.js anchorLinks), the doc's
 * own #name links when unset (linked-heading-id); `tags` the team's allowed tags, each other tag in `meta`.tags
 * (the doc's meta) or a #tag node named with the closest (tag-unknown, off when unset); `domains` the hosts links
 * may go to, each other http or https host named with the closest (link-domain, off when unset); `plainLanguages` the
 * plain-text names a code block may give (code-language); `headingAbbreviations` the words a heading may end in
 * (heading-punctuation); `fileName` the doc's own file, a relative link to it with no #name flagged (link-self); `headingMaxWords`
 * the most words a heading may hold (heading-long; the doc's title is no block, so never counted); `allowHosts` the hosts a link to a local, private or
 * file: address may still go to (link-local); `maxColumns` and `maxCellWords` a table's most columns and words in a cell
 * (table-wide); `maxKB` the most an image may weigh, `imageBytes(src)` its size in bytes or null when not weighed, a data:
 * image's decoded size when unset (image-heavy); `imageFormat` true to name each BMP, TIFF, HEIC or HEIF image and each GIF over
 * `maxGifKB` kilobytes, weighed by `imageBytes` or a data: image's decoded size (image-format, off unless true); `dateFormat` the form dates are written in (lint-dates.js DATE_FORMATS), each
 * date in another named, month names in `meta`.lang (date-format, off when unset); `maxShare` the most of a paragraph's
 * words that may be bold (emphasis-overuse, off when unset); `idStyle` the form block ids take, kebab, snake or an anchored
 * regular expression, each other id named (id-style, off when unset); `quotes` and `dash` the team's quotes and
 * dash (lint-typography.js QUOTES, DASHES), spacing, dashes and quotes set otherwise named (typography, off when quotes is unset); `sectionEmpty` true to name each heading with nothing under it
 * before the next heading (section-empty, off unless true; a `meta`.kind index doc gives none); `codeLong` true to name each code or terminal block
 * of more than `maxLines` lines, none in an expandable or with meta.full true (code-long, off unless true); `calloutOveruse` true to name each
 * section of more than `maxCalloutsPerSection` callouts and a doc whose callouts hold more than `maxCalloutShare` of its words
 * (callout-overuse, off unless true); `chartCaption` true to name each chart or diagram
 * with no caption, unnamed series or axis labels (chart-caption, off unless true); `listSequence` true to name each bullet
 * list that reads as steps in order (list-sequence, off unless true); `listLeadIn` true to name each list,
 * checklist or table straight after a heading or another list or table (list-lead-in, off unless true); `footnoteOveruse` true to name each section with more than
 * `maxNotesPerHundredWords` footnote markers per 100 words and each note of more than `maxNoteWords` words or longer than the block
 * citing it (footnote-overuse, off unless true); `headingRepeatsTitle` true to name the first block when it is a heading that only repeats
 * `title`, the doc's title (heading-repeats-title, off unless true); `futureTense` true to name each "will" before a verb
 * in English text, the present reading clearer (future-tense, off unless true); `latinAbbreviations` true to name each e.g., i.e., etc., et al., cf., viz., vs. and via in
 * English words but those in `latinKeep` (latin-abbreviations, off unless true); `contractions` use, avoid or consistent to name each
 * contraction or written-out form other than that style asks (contractions, off when unset). Each api-endpoint block's path placeholders, params and method are
 * checked (api-endpoint-params). `videoCaptions` true to name each video with no captions track, none with meta.silent
 * true, and each local .vtt or .srt track `captionsText(src)` finds missing (null), empty or not parsing (video-captions, off unless true). A link to no address, "#", "#!" or
 * javascript:void(0), or with only zero-width characters for words, is link-empty; an action block with no label, a vague one or an empty, placeholder or
 * unsafe address is action-label. `altRedundant` true to name each image whose alt opens on "Image of"
 * or the like, `altRedundantAdd` and `altRedundantRemove` changing those phrases (alt-redundant, off unless true); `linkTargetMismatch` true to name each internal link
 * whose words name another heading of its target doc than the one it goes to, `targetDoc(href)` a relative link's doc's blocks
 * when that doc is linted with this one (link-target-mismatch, off unless true); `headingForm` imperative, gerund or consistent
 * to name each sibling heading opening in another form (heading-form, off unless set). A zero-width character, soft hyphen or bidi control in text or
 * an id, a bidi control in code, and a Cyrillic or Greek lookalike in a Latin word are hidden-characters (a bidi control in right-to-left words
 * or a `meta`.lang right-to-left doc, and a joiner in an emoji or another script, left alone). `bannedWords` the words the team must not
 * publish, [{ word, reason?, allowIn?, inCode? }], each use named as an error, none in a doc an allowIn glob takes (banned-words,
 * off when unset). `equationDescription` true to name each display equation with no alt, caption or paragraph beside it saying
 * what it is (equation-description, off unless true). `timeRelative` true to name each word that goes stale ("currently", "new", "next month")
 * in a sentence with no ISO date or version number, `timeRelativeAdd` and `timeRelativeRemove` changing the list, a non-English
 * `meta`.lang doc getting the add list only (time-relative, off unless true). `mark(rule)`, when
 * given, is called after each rule's pass with its name (null after shared walks), for check --profile.
 */
export function lint(blocks, show = String, { maxWords = MAX_WORDS, maxSentenceWords = MAX_SENTENCE_WORDS, terms, headingCase, dictionary, linkedAnchors, tags, meta, domains, plainLanguages, headingAbbreviations, fileName, headingMaxWords = HEADING_MAX_WORDS, allowHosts, dateFormat, quotes, dash, maxShare, idStyle, sectionEmpty, codeLong, maxLines, calloutOveruse, maxCalloutsPerSection, maxCalloutShare, chartCaption, listSequence, listLeadIn, footnoteOveruse, maxNotesPerHundredWords, maxNoteWords, headingRepeatsTitle, title, futureTense, latinAbbreviations, latinKeep, videoCaptions, captionsText, contractions, altRedundant, altRedundantAdd, altRedundantRemove, linkTargetMismatch, targetDoc, bannedWords, headingForm, equationDescription, timeRelative, timeRelativeAdd, timeRelativeRemove, maxColumns, maxCellWords, maxKB, imageBytes, imageFormat, maxGifKB, given, mark = () => {} } = {}) {
  const out = [];
  // A rule whose problems `given` (a Map) holds was checked already (check --cache's sections): its list stands in for its run.
  const own = (rule) => {
    const found = given?.get(rule);
    if (found) for (const p of found) out.push(p);
    return !found;
  };
  mark(null);
  // Walked once each: several rules read them, and each walk costs as much as the doc is long.
  const heads = headings(blocks);
  const linked = links(blocks);
  mark(null);
  let previous = null;
  for (const h of heads) {
    if (previous !== null && h.level > previous + 1) out.push({ rule: 'heading-jump', path: h.path, message: `h${previous} is followed by h${h.level}; make it h${previous + 1}` });
    previous = h.level;
  }
  mark('heading-jump');
  const byPath = new Map();
  const altOwn = own('image-alt');
  eachBlock(blocks, (b, path) => {
    byPath.set(path, b);
    if (altOwn && b.type === 'image' && blank(b.alt)) out.push({ rule: 'image-alt', path, message: 'the image has no alt text; say what it shows in alt' });
  });
  mark('image-alt');
  if (own('link-words')) for (const l of linked) {
    if (l.text !== '') continue;
    // A block's own address (an image's src, a video's poster) is not a link a reader clicks.
    const b = byPath.get(l.path);
    if (b && ADDRESS.some((k) => b[k] === l.href)) continue;
    out.push({ rule: 'link-words', path: l.path, message: `the link to ${l.href === '' ? '(no address)' : show(l.href)} has no words; give it text that says where it goes` });
  }
  mark('link-words');
  if (own('empty-paragraph')) for (const [path, b] of byPath) {
    if (isEmptyParagraph(b)) out.push({ rule: 'empty-paragraph', path, message: 'the paragraph has no words; write some or remove it' });
  }
  mark('empty-paragraph');
  // Each heading's anchor before anchors() adds -2, -3: a repeat means #anchor reaches the first only.
  const first = new Map();
  for (const h of heads) {
    const id = anchors([h])[0];
    if (!first.has(id)) first.set(id, h.path);
    else out.push({ rule: 'duplicate-anchor', path: h.path, message: `the anchor #${show(id)} is also the heading's at ${show(first.get(id))}, so links reach that one only; give one other words or its own id` });
  }
  mark('duplicate-anchor');
  for (const h of linkedHeadings(blocks, heads, linkedAnchors ?? ownAnchorLinks(linked))) {
    const reach = h.count === 1 ? '1 link reaches' : `${h.count} links reach`;
    out.push({ rule: 'linked-heading-id', path: h.path, message: `the heading has no id and ${reach} its anchor #${show(h.anchor)}, so editing its words breaks them; give it the id ${show(h.anchor)}` });
  }
  mark('linked-heading-id');
  if (own('bare-url')) for (const l of linked) {
    if (l.href !== '' && l.text === l.href) out.push({ rule: 'bare-url', path: l.path, message: `the link to ${show(l.href)} shows the address as its words; give it words that say where it goes` });
  }
  mark('bare-url');
  if (own('long-paragraph')) for (const [path, b] of byPath) {
    if (b.type !== 'paragraph') continue;
    const words = wordCount(toPlainText([b]));
    if (words > maxWords) out.push({ rule: 'long-paragraph', path, message: `the paragraph has ${words} words, more than ${maxWords}; split it` });
  }
  mark('long-paragraph');
  if (own('alt-filename')) for (const [path, b] of byPath) {
    if (b.type === 'image' && !blank(b.alt) && isFileName(b.alt)) out.push({ rule: 'alt-filename', path, message: `the alt text ${show(b.alt.trim())} is a file name; say what the image shows` });
  }
  mark('alt-filename');
  if (own('link-vague')) for (const l of linked) {
    if (!isVague(l.text)) continue;
    // An image's or a video's own address is not a link a reader clicks; an action's label is action-label's.
    const b = byPath.get(l.path);
    if (b && (b.src === l.href || b.poster === l.href || (b.type === 'action' && b.href === l.href))) continue;
    out.push({ rule: 'link-vague', path: l.path, message: `the link to ${l.href === '' ? '(no address)' : show(l.href)} says only "${show(l.text.trim())}"; give it words that say where it goes` });
  }
  mark('link-vague');
  if (own('table-head')) for (const [path, b] of byPath) {
    if (b.type === 'table' && Array.isArray(b.rows) && b.rows.length > 1 && !hasHeadRow(b)) out.push({ rule: 'table-head', path, message: `the table has ${b.rows.length} rows and no head row, so screen readers name no columns; give it a head` });
  }
  mark('table-head');
  if (own('long-sentence')) for (const s of proseSentences(blocks)) {
    const n = s.words.length;
    const start = s.words.slice(0, 6).join(' ');
    if (n > maxSentenceWords) out.push({ rule: 'long-sentence', path: s.path, message: `the sentence "${show(start)}…" has ${n} words, more than ${maxSentenceWords}; split it` });
  }
  mark('long-sentence');
  if (own('repeated-word')) for (const p of repeatProblems(blocks, show)) out.push(p);
  mark('repeated-word');
  // Links read alike but going to different places: a screen reader says the words, not the address.
  // Links with no words or vague words are link-words' and link-vague's; a block's own address is no link.
  const seen = new Map();
  for (const l of linked) {
    const b = byPath.get(l.path);
    if (l.text === '' || l.href === '' || isVague(l.text) || (b && ADDRESS.some((k) => b[k] === l.href))) continue;
    const words = foldWords(l.text);
    const first = seen.get(words);
    if (!first) seen.set(words, { href: l.href, path: l.path, told: false });
    else if (!first.told && placeOf(first.href) !== placeOf(l.href)) {
      first.told = true;
      out.push({ rule: 'link-ambiguous', path: l.path, message: `the link to ${show(l.href)} reads "${show(l.text)}", as does the link to ${show(first.href)} at ${show(first.path)}; give each words that say where it goes` });
    }
  }
  mark('link-ambiguous');
  if (own('heading-empty')) for (const h of heads) {
    if (h.text === '') out.push({ rule: 'heading-empty', path: h.path, message: `the h${h.level} heading has no words; write some or remove it` });
  }
  mark('heading-empty');
  for (const p of caseProblems(blocks, headingCase, terms, show)) out.push(p);
  mark('heading-case');
  if (own('insecure-link')) for (const p of insecureProblems(blocks, show)) out.push(p);
  mark('insecure-link');
  for (const p of spellingProblems(blocks, dictionary, show)) out.push(p);
  mark('spelling');
  for (const p of footnoteProblems(blocks, new Set(byPath.keys()), show)) out.push(p);
  // One pass gives both footnote rules; its time goes to footnote-unused.
  mark('footnote-unused');
  const blockPaths = new Map();
  for (const p of tagProblems(blocks, meta, tags, show, (at) => blockOf(at, byPath, blockPaths))) out.push(p);
  mark('tag-unknown');
  for (const p of domainProblems(blocks, domains, show)) out.push(p);
  mark('link-domain');
  if (own('code-language')) for (const p of codeLanguageProblems(blocks, plainLanguages, show)) out.push(p);
  mark('code-language');
  if (own('heading-punctuation')) for (const p of headingPunctuationProblems(blocks, headingAbbreviations, show)) out.push(p);
  mark('heading-punctuation');
  for (const p of altRepeatedProblems(byPath, show)) out.push(p);
  mark('alt-repeated');
  for (const p of linkSelfProblems(heads, linked, byPath, fileName, show)) out.push(p);
  mark('link-self');
  if (own('heading-long')) for (const h of heads) {
    const words = wordCount(h.text);
    if (words > headingMaxWords) out.push({ rule: 'heading-long', path: h.path, message: `the h${h.level} heading has ${words} words, more than ${headingMaxWords}, so its contents entry, outline line and anchor run long; shorten it` });
  }
  mark('heading-long');
  if (own('link-local')) for (const p of localProblems(blocks, allowHosts, show)) out.push(p);
  mark('link-local');
  if (own('callout-empty')) for (const p of calloutEmptyProblems(blocks, show)) out.push(p);
  mark('callout-empty');
  if (own('list-single-item')) for (const p of singleItemProblems(blocks)) out.push(p);
  mark('list-single-item');
  for (const p of tableWideProblems(byPath, maxColumns, maxCellWords)) out.push(p);
  mark('table-wide');
  for (const p of imageHeavyProblems(byPath, maxKB, imageBytes, show)) out.push(p);
  mark('image-heavy');
  for (const p of imageFormatProblems(byPath, imageFormat, maxGifKB, imageBytes, show)) out.push(p);
  mark('image-format');
  for (const p of dateProblems(blocks, dateFormat, isMap(meta) ? meta.lang : undefined, show)) out.push(p);
  mark('date-format');
  for (const p of literalMarkdownProblems(blocks, show)) out.push(p);
  mark('literal-markdown');
  for (const p of emphasisProblems(byPath, maxShare, show)) out.push(p);
  mark('emphasis-overuse');
  for (const p of idStyleProblems(blocks, idStyle, show)) out.push(p);
  mark('id-style');
  for (const p of typographyProblems(blocks, { quotes, dash, lang: isMap(meta) ? meta.lang : undefined }, show)) out.push(p);
  mark('typography');
  for (const p of sectionEmptyProblems(byPath, sectionEmpty, meta, show)) out.push(p);
  mark('section-empty');
  for (const p of codeLongProblems(byPath, codeLong, maxLines, show)) out.push(p);
  mark('code-long');
  for (const p of calloutOveruseProblems(blocks, byPath, calloutOveruse, maxCalloutsPerSection, maxCalloutShare, show)) out.push(p);
  mark('callout-overuse');
  for (const p of chartCaptionProblems(byPath, chartCaption)) out.push(p);
  mark('chart-caption');
  for (const p of listSequenceProblems(blocks, listSequence, meta, show)) out.push(p);
  mark('list-sequence');
  for (const p of footnoteOveruseProblems(blocks, byPath, footnoteOveruse, maxNotesPerHundredWords, maxNoteWords, show)) out.push(p);
  mark('footnote-overuse');
  for (const p of titleHeadingProblems(blocks, headingRepeatsTitle, title, show)) out.push(p);
  mark('heading-repeats-title');
  for (const p of futureTenseProblems(blocks, { on: futureTense, lang: meta?.lang }, show)) out.push(p);
  mark('future-tense');
  for (const p of latinProblems(blocks, { latinAbbreviations, latinKeep, lang: isMap(meta) ? meta.lang : undefined }, show)) out.push(p);
  mark('latin-abbreviations');
  for (const p of listLeadInProblems(byPath, listLeadIn, meta)) out.push(p);
  mark('list-lead-in');
  for (const p of apiEndpointProblems(byPath, show)) out.push(p);
  mark('api-endpoint-params');
  for (const p of videoCaptionsProblems(byPath, videoCaptions, captionsText, show)) out.push(p);
  mark('video-captions');
  if (own('link-empty')) for (const p of linkEmptyProblems(blocks, show)) out.push(p);
  mark('link-empty');
  for (const p of contractionProblems(blocks, contractions, show)) out.push(p);
  mark('contractions');
  for (const p of altRedundantProblems(byPath, { altRedundant, altRedundantAdd, altRedundantRemove }, show)) out.push(p);
  mark('alt-redundant');
  // Vague words (here, read more) are link-vague's.
  for (const p of linkMismatchProblems(blocks, linked, { on: linkTargetMismatch, targetDoc, skip: (l) => isVague(l.text) }, show)) out.push(p);
  mark('link-target-mismatch');
  for (const p of hiddenCharProblems(blocks, isMap(meta) ? meta.lang : undefined, show)) out.push(p);
  mark('hidden-characters');
  for (const p of headingFormProblems(byPath, headingForm, meta, show)) out.push(p);
  mark('heading-form');
  for (const p of bannedWordProblems(blocks, linked, { bannedWords, meta, fileName }, show)) out.push(p);
  mark('banned-words');
  for (const p of equationDescriptionProblems(byPath, equationDescription, (b) => toPlainText([b]))) out.push(p);
  mark('equation-description');
  for (const p of actionLabelProblems(byPath, isVague, show)) out.push(p);
  mark('action-label');
  for (const p of timeRelativeProblems(blocks, { on: timeRelative, add: timeRelativeAdd, remove: timeRelativeRemove, lang: isMap(meta) ? meta.lang : undefined }, show)) out.push(p);
  mark('time-relative');
  if (own('alt-long')) for (const [path, b] of byPath) {
    const chars = b.type === 'image' && typeof b.alt === 'string' ? [...b.alt.trim()].length : 0;
    if (chars > MAX_ALT) out.push({ rule: 'alt-long', path, message: `the alt text has ${chars} characters, more than ${MAX_ALT}; keep what the image shows and put the rest in a caption` });
  }
  mark('alt-long');
  if (own('terms')) for (const p of termProblems(blocks, terms, show)) out.push(p);
  mark('terms');
  return out;
}
