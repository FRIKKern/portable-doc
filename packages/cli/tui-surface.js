// SPDX-License-Identifier: Apache-2.0
// ADR 0016: a read-only TUI checkpoint and suggestions for the next visual pass.

import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { shown } from './shown.js';

const VIEWPORTS = [
  { columns: 80, rows: 24, kin: 'compact' },
  { columns: 100, rows: 32, kin: 'wide' },
  { columns: 160, rows: 48, kin: 'wide' },
];

const SIDE_MARGINS = 2; // One cell on either side of the reading column.
const BLOCK_INSET = 2; // Space for rails, list markers and code indentation.
const IMAGE_LABEL = '[Image]';
const LIST_TYPES = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list']);
const DECORATIVE_ROLES = new Set(['decorative', 'none', 'presentation']);
const CALLOUT_TONES = {
  info: 'Info', note: 'Info', important: 'Info', success: 'Success', tip: 'Success',
  warning: 'Warning', warn: 'Warning', danger: 'Danger', caution: 'Danger', error: 'Danger',
  neutral: 'Neutral', loss: 'Loss', peace: 'Peace',
};
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
const WIDE = /^(?:[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]|\p{Emoji_Presentation})/u;
const CJK_OR_EMOJI = /^(?:\p{Ideographic}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f|[#*0-9]\ufe0f?\u20e3)/u;
const NO_BREAK_SPACE = /^[\u00a0\u2007\u202f]/u;
const WORD_JOINER = /^[\u2060\ufeff]/u;
const OPEN_PUNCTUATION = /^\p{Ps}/u;
const CLOSE_PUNCTUATION = /^[\p{Pe}、。，．｡､\ufe10-\ufe12\ufe50\ufe52]/u;
const QUOTE_PUNCTUATION = /^["'\p{Pi}\p{Pf}]/u;
// Unicode 15.1 CJ class (small kana and prolonged sound marks) in strict mode.
const JAPANESE_NONSTARTER = /^[ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶーㇰ-ㇿｧ-ｰ\u{1b132}\u{1b150}-\u{1b152}\u{1b155}\u{1b164}-\u{1b167}]/u;
const TRAILING_PUNCTUATION = /^[!?,.:;…：；！？]/u;
const ZERO_WIDTH_SPACE = '\u200b';
const SOFT_HYPHEN = '\u00ad';

const list = (value) => Array.isArray(value) ? value : [];
const map = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = (value) => typeof value === 'string' ? value : '';
const nonblank = (value) => string(value).trim();
const hasVisibleText = (text) => /[^\p{C}\p{Z}]/u.test(text);
const REPLACING_MARKS = new Set(['tag', 'wikilink', 'blockref', 'valueref']);
const markType = (mark) => typeof mark === 'string' ? mark : mark?.type;

function leafText(leaf, fallback) {
  // ADR 0015 keeps the first replacing mark, even a wikilink without an alias.
  const mark = list(leaf.marks).find((entry) => REPLACING_MARKS.has(markType(entry)));
  const attr = (name) => string(mark?.attrs?.[name] ?? mark?.[name]);
  switch (markType(mark)) {
    case 'tag': return `#${attr('name')}`;
    case 'wikilink': return attr('alias') || fallback;
    case 'blockref': return `^${attr('anchor')}`;
    case 'valueref': return nonblank(attr('resolved')) || attr('fallback');
    default: return fallback;
  }
}

/** Reading text for the measured blocks. Keep inline words, even under marks and links. */
function inline(value, depth = 0) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (depth >= MAX_VALUE_DEPTH) return 'Nested too deep to show';
  const next = (child) => inline(child, depth + 1);
  if (Array.isArray(value)) return value.map(next).join('');
  if (!map(value)) return '';
  if (value.type === 'break' || value.type === 'hardBreak' || value.type === 'br') return '\n';
  if (value.type === 'valueref') return nonblank(value.resolved) || string(value.fallback);
  if (value.type === 'tag') return `#${string(value.name)}`;
  if (value.type === 'blockref') return `^${string(value.anchor)}`;
  const text = string(value.alias) || next(value.value ?? value.text ?? value.children ?? value.content ?? value.label ?? value.target);
  return value.type === 'text' ? leafText(value, text) : text;
}

const prose = (block) => list(block.content).length ? inline(block.content) : string(block.text);
const printableLine = (text) => shown(text.replace(/\s+/gu, ' ').trim());

function codeText(block) {
  const choices = ['value', 'code', 'content', 'text'].map((key) => block?.[key]).filter((value) => typeof value === 'string' || Array.isArray(value));
  const source = choices.find((value) => typeof value === 'string' ? value.trim() : value.length) ?? choices[0];
  return inline(source);
}

/** Measure terminal cells under a fixed narrow-ambiguous, wide CJK/emoji policy.
 * Prose wraps at breakable spaces, discretionary breaks, and CJK/emoji graphemes.
 * Word joiners and quotation marks suppress adjacent grapheme breaks. Brackets
 * and trailing punctuation stay attached to CJK and emoji. Closing punctuation
 * and ellipses can break before an opening bracket. Small kana stay with the
 * preceding grapheme.
 * Code keeps physical lines and tab stops.
 */
function measure(text, code = false) {
  let naturalCells = 0;
  let minimumCells = 0;
  const source = code ? text : text.replace(/^\ufeff/u, '');
  for (const raw of source.split(/\r\n|\n/)) {
    // Preserve no-break spaces, joiners and discretionary breaks when measuring prose.
    const line = code ? raw.split('\t').map(shown).join('\t')
      : raw.replace(/[^\S\u00a0\u2007\u202f\ufeff]+/gu, ' ').replace(/^ | $/gu, '').replace(/[^\u00ad\u200b\u2060\ufeff]+/gu, shown);
    let width = 0;
    let token = 0;
    let previous = '';
    for (const { segment, index } of graphemes.segment(line)) {
      if (segment === ZERO_WIDTH_SPACE || segment === SOFT_HYPHEN) {
        if (previous !== ZERO_WIDTH_SPACE) previous = segment;
        continue;
      }
      const joiner = WORD_JOINER.test(segment);
      const cells = joiner ? 0 : segment === '\t' ? 8 - width % 8 : WIDE.test(segment) || segment.includes('\ufe0f') || segment.includes('\u20e3') ? 2 : 1;
      width += cells;
      if (code) continue;
      if (segment === ' ' && WORD_JOINER.test(line[index + 1] ?? '')) {
        token += cells;
      } else if (segment === ' ') {
        minimumCells = Math.max(minimumCells, token, cells);
        token = 0;
      } else {
        const discretionaryBreak = previous === ZERO_WIDTH_SPACE || (previous === SOFT_HYPHEN && !joiner);
        const beforeOpening = (CLOSE_PUNCTUATION.test(previous) || previous === '…') && OPEN_PUNCTUATION.test(segment);
        const nextToCjkOrEmoji = (CJK_OR_EMOJI.test(previous) || CJK_OR_EMOJI.test(segment))
          && !OPEN_PUNCTUATION.test(previous) && !CLOSE_PUNCTUATION.test(segment)
          && !TRAILING_PUNCTUATION.test(segment) && !JAPANESE_NONSTARTER.test(segment);
        const graphemeBreak = (beforeOpening || nextToCjkOrEmoji)
          && !QUOTE_PUNCTUATION.test(previous) && !QUOTE_PUNCTUATION.test(segment)
          && !NO_BREAK_SPACE.test(previous) && !NO_BREAK_SPACE.test(segment)
          && !WORD_JOINER.test(previous) && !joiner;
        if (discretionaryBreak || graphemeBreak) {
          const hyphenCells = previous === SOFT_HYPHEN && token > 0 ? 1 : 0;
          minimumCells = Math.max(minimumCells, token + hyphenCells);
          token = 0;
        }
        token += cells;
      }
      previous = segment;
    }
    naturalCells = Math.max(naturalCells, width);
    minimumCells = Math.max(minimumCells, code ? width : token);
  }
  return { naturalCells, minimumCells };
}

function tableWidth(block) {
  let head = list(block.head).length ? block.head : list(block.header);
  const columns = list(block.columns);
  const keyed = !head.length && columns.length > 0 && columns.every((column) => map(column) && nonblank(column.key));
  if (!head.length) head = columns.map((column) => map(column) ? column.text ?? column.label ?? column.key : column);
  const natural = [];
  const minimum = [];
  const addCell = (cell, index) => {
    const text = map(cell) && typeof cell.text === 'string' ? cell.text : inline(cell);
    const { naturalCells, minimumCells } = measure(text);
    natural[index] = Math.max(natural[index] ?? 1, naturalCells);
    minimum[index] = Math.max(minimum[index] ?? 1, minimumCells);
  };
  const indexes = new Map();
  if (keyed) columns.forEach(({ key }, index) => {
    if (!indexes.has(key)) indexes.set(key, []);
    indexes.get(key).push(index);
  });
  head.forEach(addCell);
  for (const row of list(block.rows)) {
    if (Array.isArray(row)) row.forEach(addCell);
    else if (keyed && map(row)) {
      for (const [key, cell] of Object.entries(row)) for (const index of indexes.get(key) ?? []) addCell(cell, index);
    } else if (Array.isArray(row?.cells)) row.cells.forEach(addCell);
  }
  // Conservative unmerged grid. Each column needs two padding cells and a separator.
  const frame = natural.length ? 3 * natural.length + 1 : 0;
  return {
    columnCount: natural.length,
    naturalCells: natural.reduce((total, width) => total + width, frame),
    minimumCells: minimum.reduce((total, width) => total + width, frame),
  };
}

function calloutText(block) {
  const tone = nonblank(block.tone).toLowerCase();
  const label = Object.hasOwn(CALLOUT_TONES, tone) ? CALLOUT_TONES[tone] : 'Info';
  const title = nonblank(block.title);
  return `${title ? `${label} — ${title}` : label}\n${prose(block)}`;
}

/** Keep author array order, with explicit reader order for named slots. CSS order,
 * spans, collapse state and object insertion order never change the sequence.
 */
function walk(blocks, visit, visitListItem, issue) {
  const blockList = (items, path, inset, depth, media = false) => {
    for (const [index, value] of list(items).entries()) {
      const block = media && map(value) && !Object.hasOwn(value, 'type') ? { ...value, type: 'image' } : value;
      walkBlock(block, `${path}/${index}`, inset, depth);
    }
  };
  function walkBlock(block, path, inset, depth) {
    if (!map(block) || !nonblank(block.type)) return issue({ rule: 'invalid-block', path });
    if (depth >= MAX_DEPTH) return issue({ rule: 'block-depth', path, limit: MAX_DEPTH });
    visit(block, path, inset);
    const children = (items, suffix, extra = 0, media = false) => blockList(items, `${path}/${suffix}`, inset + extra, depth + 1, media);
    const slots = (names, extra = 0) => names.forEach((name) => children(block.slots?.[name], `slots/${name}`, extra, name === 'media'));
    const aliased = (owner, at, current, legacy) => {
      const key = list(owner[current]).length || !list(owner[legacy]).length ? current : legacy;
      children(owner[key], `${at}${key}`);
    };
    if (LIST_TYPES.has(block.type)) {
      const itemInset = inset + BLOCK_INSET;
      list(block.items).forEach((item, i) => {
        const itemPath = `${path}/items/${i}`;
        visitListItem(item, itemPath, itemInset);
        blockList(item?.children, `${itemPath}/children`, itemInset, depth + 1);
      });
      return;
    }
    switch (block.type) {
      case 'section': children(block.blocks, 'blocks'); break;
      case 'columns': list(block.columns).forEach((column, i) => children(column, `columns/${i}`)); break;
      case 'tabs': list(block.tabs).forEach((tab, i) => children(tab?.blocks, `tabs/${i}/blocks`)); break;
      case 'steps': list(block.steps).forEach((step, i) => { if (map(step)) aliased(step, `steps/${i}/`, 'blocks', 'children'); }); break;
      case 'expandable': aliased(block, '', 'blocks', 'children'); break;
      case 'terminal': aliased(block, '', 'children', 'blocks'); break;
      case 'figure': if (block.child != null) walkBlock(block.child, `${path}/child`, inset, depth + 1); break;
      case 'card': slots(['media', 'title', 'body', 'action']); break;
      case 'callout': slots(['body'], BLOCK_INSET); break;
      case 'note': slots(['label', 'lead', 'body']); break;
      case 'stage': slots(['kind', 'title', 'detail']); break;
    }
  }
  blockList(blocks, '/blocks', 0, 0);
}

function viewportReport(viewport, measured) {
  const checks = measured.map(({ path, type, inset, naturalCells, minimumCells, ...details }) => {
    const availableCells = Math.max(0, viewport.columns - SIDE_MARGINS - inset);
    const status = naturalCells <= availableCells ? 'fits' : minimumCells <= availableCells ? 'wraps' : 'overflows';
    return { path, type, availableCells, naturalCells, minimumCells, status, ...details };
  });
  const issues = checks.flatMap(({ path, type, status, availableCells, minimumCells }) => status === 'overflows'
    ? [{ rule: `${type}-overflow`, path, availableCells, minimumCells }]
    : []);
  return { ...viewport, ok: issues.length === 0, checks, issues };
}

/** Audit a PortableDoc or a bare blocks array. `stage1` holds the width-independent
 * reading order (source pointers and IDs), outline, image fallbacks, and checks per
 * viewport. A leading heading in a fragment sets its starting level. A `wraps` result
 * fits with ordinary wrapping. An `overflows` result needs a different layout.
 * The dimensions identify the viewport kin, with vertical scrolling available.
 * Run schema validation separately.
 * `stage2.hints` are suggestions anchored to the same source pointers.
 */
export function analyzeTuiSurface(doc) {
  const blocks = Array.isArray(doc) ? doc : doc?.blocks;
  const readingOrder = [];
  const headings = [];
  const images = [];
  const issues = [];
  const measured = [];
  const hints = [];
  const issue = (entry) => issues.push(entry);
  let previousHeading = null;

  function visitListItem(item, path, inset) {
    const words = map(item) ? prose(item) : inline(item);
    if (words) measured.push({ path, type: 'list-item', inset, ...measure(words) });
  }

  function visit(block, path, inset) {
    const { type, id } = block;
    readingOrder.push({ path, type, ...(typeof id === 'string' ? { id } : {}) });
    const width = (type, size, extra = 0, at = path) => measured.push({ path: at, type, inset: inset + extra, ...size });
    const hint = (feature, action, treatment, preserve) => hints.push({ path, feature, action, treatment, preserve });

    const alias = /^h([1-6])$/.exec(type);
    if (alias || type === 'heading') {
      const raw = alias?.[1] ?? block.level ?? 2;
      const level = typeof raw === 'string' && /^[1-6]$/.test(raw) ? Number(raw) : raw;
      const valid = Number.isInteger(level) && level >= 1 && level <= 6;
      if (!valid) issue({ rule: 'heading-level', path });
      const words = prose(block);
      width('heading', measure(words));
      const text = printableLine(words);
      headings.push({ path, level: valid ? level : 2, text });
      const visible = hasVisibleText(words);
      if (!visible) issue({ rule: 'heading-empty', path });
      if (valid && visible) {
        if (previousHeading !== null && level > previousHeading + 1) issue({ rule: 'heading-jump', path, from: previousHeading, to: level });
        previousHeading = level;
      }
    }

    switch (type) {
      case 'paragraph': width(type, measure(prose(block))); break;
      case 'quote': case 'blockquote': case 'pullquote': width(type, measure(prose(block)), BLOCK_INSET); break;
      case 'table': width(type, tableWidth(block)); break;
      case 'code': width(type, measure(codeText(block), true), BLOCK_INSET); break;
      case 'code-tabs':
        list(block.tabs).forEach((tab, index) => {
          width('code', measure(codeText(tab), true), BLOCK_INSET, `${path}/tabs/${index}`);
        });
        break;
      case 'callout':
        width(type, measure(calloutText(block)), BLOCK_INSET);
        hint('callout-chrome', 'reinterpret', 'box-art', 'Keep the text tone, title and body within the width budget.');
        break;
      case 'image': {
        const alt = string(block.alt);
        const descriptive = /[\p{L}\p{N}]/u.test(alt);
        const visible = hasVisibleText(alt);
        const decorative = !visible && DECORATIVE_ROLES.has(nonblank(block.role).toLowerCase());
        const text = decorative ? '' : visible ? `${IMAGE_LABEL} ${printableLine(alt)}` : IMAGE_LABEL;
        images.push({ path, kind: decorative ? 'decorative' : descriptive ? 'alt' : 'missing-alt', text });
        if (decorative) {
          hint('decorative-image', 'omit', 'spacing', 'Keep the reading order of the surrounding blocks.');
        } else {
          width(type, measure(text));
          if (!descriptive) issue({ rule: 'image-alt', path });
          else if (nonblank(block.src)) hint('image', 'reinterpret', 'half-block-art', 'Keep the alt fallback available and use TrueColor only where supported.');
        }
        break;
      }
      case 'divider': hint('ornamental-rule', 'omit', 'spacing', 'Keep the section break.'); break;
      case 'columns': hint('parallel-columns', 'reinterpret', 'stacked-flow', 'Keep the column and block sequence.'); break;
      case 'section':
        if (block.layout?.mode === 'grid') hint('section-grid', 'reinterpret', 'stacked-flow', 'Keep the authored block sequence.');
        break;
      case 'diagram':
        if (nonblank(block.source)) hint('diagram', 'reinterpret', 'box-art', 'Keep the labels, connections and caption.');
        break;
    }
  }

  if (!Array.isArray(blocks)) issue({ rule: 'not-a-doc', path: '/blocks' });
  else walk(blocks, visit, visitListItem, issue);
  if (readingOrder.length === 0 && issues.length === 0) issue({ rule: 'empty-doc', path: '/blocks' });
  const viewports = VIEWPORTS.map((viewport) => viewportReport(viewport, measured));
  return { stage1: { ok: issues.length === 0 && viewports.every((viewport) => viewport.ok), readingOrder, headings, images, issues, viewports }, stage2: { hints } };
}
