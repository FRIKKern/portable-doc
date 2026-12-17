// SPDX-License-Identifier: Apache-2.0
// ADR 0016 Web Safe Checkpoint. Width budgets are estimates in CSS pixels.

const VIEWPORTS = [1280, 768, 375];
const PAGE_GUTTERS = 32;
const STACK_AT = 720;
const COLUMN_GAP = 26;
const CODE_PADDING = 36;
const PANEL_PADDING = 32;
const CELL_PADDING = 28;
const GLYPH_WIDTH = 8;
const TAB_SIZE = 8;

const PAGE_LANDMARKS = new Set(['banner', 'main', 'contentinfo']);
const LANDMARKS = new Set([...PAGE_LANDMARKS, 'navigation', 'complementary', 'region', 'search', 'form']);
const DECORATIVE = new Set(['decorative', 'none', 'presentation']);
const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list']);
const PROSE = new Set(['paragraph', 'blockquote', 'pullquote', 'eyebrow', 'ingress', 'byline']);
const BLOCK_METADATA = new Set(['type', 'id', 'role', 'locked', 'meta', 'layout', 'bindings']);
const ADDRESS_FIELDS = ['href', 'src', 'poster', 'url', 'cite'];
const WIDE = /[\p{Ideographic}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Emoji_Presentation}\ufe0f]/u;
const CJK = /^[\p{Ideographic}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const VISIBLE = /[^\s\p{Cc}\p{Default_Ignorable_Code_Point}]/u;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => Array.isArray(value) ? value : [];
const string = (value) => typeof value === 'string' ? value : Number.isFinite(value) ? String(value) : '';
const visible = (value) => typeof value === 'string' && VISIBLE.test(value);
const at = (path, key) => `${path}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;
const fitsPixels = (value) => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()))) &&
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

function hasPayload(block) {
  return Object.entries(block).some(([key, value]) => {
    if (BLOCK_METADATA.has(key)) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (isMap(value)) return Object.keys(value).length > 0;
    return visible(string(value)) || typeof value === 'boolean';
  });
}

function array(value, path, issue) {
  if (value === undefined || Array.isArray(value)) return value ?? [];
  issue('malformed-node', path, 'Expected an array.');
  return [];
}

// Match the Web renderer's link forms, including bare image paths. Check the
// browser's normalized scheme and authority without resolving or fetching a URL.
function safeAddress(value, image) {
  if (typeof value !== 'string') return false;
  const cleaned = value.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+/, '');
  if (/^\/[/\\]/.test(cleaned)) return false;
  if (/^(?:\/|[#?]|\.\.?\/)/.test(cleaned)) return true;
  if (/^https?:/i.test(cleaned)) return URL.canParse(cleaned);
  if (/^(?:mailto|tel):/i.test(cleaned)) return !image;
  const name = value.trim();
  return image && name !== '' && !/^[/\\.?#]/.test(name) && !/[\x00-\x1f\x7f]/.test(name) && !/^[a-z][a-z0-9+.-]*:/i.test(name);
}

function addresses(node, path, issue, image = false) {
  for (const field of ADDRESS_FIELDS) {
    if (Object.hasOwn(node, field) && !safeAddress(node[field], (image && field === 'src') || field === 'poster')) {
      issue('unsafe-url', at(path, field), 'Use an address allowed by the Web checkpoint.');
    }
  }
}

// Follow displayed inline text and its marks. Literal code uses the same text
// extraction with diagnostics disabled.
function inlineText(value, path, issue) {
  const words = [];
  const pending = [{ value, path }];
  const ancestors = new WeakSet();
  while (pending.length) {
    const entry = pending.pop();
    const { value: node, path: here } = entry;
    if (entry.leave) {
      ancestors.delete(node);
    } else if (node !== null && typeof node === 'object') {
      if (ancestors.has(node)) {
        issue?.('malformed-node', here, 'Inline content contains a cycle.');
        continue;
      }
      ancestors.add(node);
      pending.push({ ...entry, leave: true });
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) pending.push({ value: node[i], path: at(here, i) });
        continue;
      }
      if (issue) {
        addresses(node, here, issue);
        array(node.marks, `${here}/marks`, issue).forEach((mark, i) => {
          if (!isMap(mark)) return;
          const markPath = `${here}/marks/${i}`;
          addresses(mark, markPath, issue);
          if (isMap(mark.attrs)) addresses(mark.attrs, `${markPath}/attrs`, issue);
        });
      }
      if (['break', 'hardBreak', 'br'].includes(node.type)) words.push('\n');
      else if (node.type === 'tag') words.push(`#${string(node.name)}`);
      else if (node.type === 'blockref') words.push(`^${string(node.anchor)}`);
      else if (node.type === 'valueref') words.push(string(node.resolved).trim() || string(node.fallback));
      else {
        const key = ['children', 'content', 'value', 'text', 'label'].find((key) => node[key] != null);
        if (key) pending.push({ value: node[key], path: at(here, key) });
        else issue?.('malformed-node', here, 'Expected an inline node with content.');
      }
    } else {
      if (issue && typeof node !== 'string' && !Number.isFinite(node)) issue('malformed-node', here, 'Expected inline text or a node.');
      words.push(string(node));
    }
  }
  return words.join('');
}

function codeText(node) {
  let first = '';
  for (const key of ['value', 'code', 'content', 'text']) {
    if (node[key] == null) continue;
    const text = inlineText(node[key], '');
    if (text.trim()) return text;
    first ||= text;
  }
  return first;
}

function lineWidth(text, wrap) {
  let longest = 0;
  let run = 0;
  for (const { segment } of graphemes.segment(text)) {
    if (/[\r\n]/.test(segment) || (wrap && (/^\s+$/u.test(segment) || CJK.test(segment)))) {
      longest = Math.max(longest, run, CJK.test(segment) ? 2 : 0);
      run = 0;
    } else if (segment === '\t') run += TAB_SIZE - (run % TAB_SIZE);
    else if (visible(segment) || segment === ' ') run += WIDE.test(segment) ? 2 : 1;
  }
  return Math.max(longest, run) * GLYPH_WIDTH;
}

function tableWidth(block, path, issue) {
  const currentHead = array(block.head, `${path}/head`, issue);
  const headKey = currentHead.length ? 'head' : 'header';
  const head = currentHead.length || typeof block.header === 'boolean' ? currentHead : array(block.header, `${path}/header`, issue);
  const columns = array(block.columns, `${path}/columns`, issue);
  const keyed = !head.length && columns.length && columns.every((column) => isMap(column) && typeof column.key === 'string' && column.key !== '');
  const indexes = new Map();
  const widths = [];
  let hasText = false;
  const cell = (value, index, cellPath, header = false) => {
    const text = value == null ? '' : inlineText(value, cellPath, issue);
    hasText ||= visible(text);
    // Web table headers don't wrap. Ordinary cells can wrap at spaces or CJK boundaries.
    const words = header ? text.replace(/\s+/gu, ' ').trim() : text;
    widths[index] = Math.max(widths[index] ?? 0, CELL_PADDING + Math.max(GLYPH_WIDTH, lineWidth(words, !header)));
  };
  head.forEach((value, i) => cell(value, i, `${path}/${headKey}/${i}`, true));
  if (!head.length) columns.forEach((column, i) => {
    const here = `${path}/columns/${i}`;
    const key = isMap(column) && ['text', 'label', 'key'].find((field) => column[field] != null);
    cell(key ? column[key] : isMap(column) ? '' : column, i, key ? at(here, key) : here, true);
    if (keyed) {
      if (!indexes.has(column.key)) indexes.set(column.key, []);
      indexes.get(column.key).push(i);
    }
  });
  array(block.rows, `${path}/rows`, issue).forEach((row, i) => {
    const here = `${path}/rows/${i}`;
    if (Array.isArray(row)) row.forEach((value, j) => cell(value, j, at(here, j)));
    else if (keyed && isMap(row)) {
      // Visit only stored cells. Sparse records need no columns × rows allocation.
      for (const key of Object.keys(row).sort()) {
        for (const j of indexes.get(key) ?? []) cell(row[key], j, at(here, key));
      }
    }
    else if (isMap(row) && Array.isArray(row.cells)) {
      const header = !head.length && i === 0 && (row.header || row.cells.every((value) => value?.header));
      row.cells.forEach((value, j) => cell(value, j, `${here}/cells/${j}`, header));
    } else issue('malformed-node', here, 'Expected a table row.');
  });
  return { hasText, requiredPx: widths.reduce((sum, width) => sum + width, 0) };
}

function columnWidths(widths, count) {
  return widths.map((width, i) => VIEWPORTS[i] <= STACK_AT ? width :
    Math.max(0, Math.floor((width - COLUMN_GAP * (count - 1)) / count)));
}

/** Inspect the authored Web checkpoint and return reversible Stage 2 hints.
 * Paths are RFC 6901 pointers into the input, including for bare block arrays.
 */
export function auditWebSurface(doc) {
  const issues = [];
  const landmarks = [];
  const headings = [];
  const hints = [];
  const issue = (rule, path, message) => issues.push({ rule, path, message });
  const viewports = VIEWPORTS.map((width) => ({ width, ok: true, issues: [] }));
  const root = Array.isArray(doc) ? '' : '/blocks';
  const blocks = Array.isArray(doc) ? doc : doc?.blocks;
  const pending = [];
  const ancestors = new WeakSet();
  const pageLandmarks = new Set();
  let previousHeading;
  let topHeading = false;
  let previousLandmark;
  let hasBody = false;

  function checkLandmark(role, path, parent) {
    landmarks.push({ role, path });
    if (PAGE_LANDMARKS.has(role)) {
      if (pageLandmarks.has(role)) issue('landmark-duplicate', path, `Use one ${role} landmark per page.`);
      if (parent) issue('landmark-nesting', path, `Place the ${role} landmark outside other landmarks.`);
      pageLandmarks.add(role);
    }
    if (parent) return;
    if (role === 'banner' && previousLandmark) issue('landmark-order', path, 'Put the banner before other page landmarks.');
    if (previousLandmark === 'contentinfo') issue('landmark-order', path, 'Put content information after other page landmarks.');
    if (previousLandmark !== 'contentinfo') previousLandmark = role;
  }

  const widths = VIEWPORTS.map((width) => width - PAGE_GUTTERS);
  if (!Array.isArray(blocks)) issue('not-a-doc', root, 'Give a PortableDoc with an array of blocks.');
  else for (let i = blocks.length - 1; i >= 0; i--) pending.push({ block: blocks[i], path: at(root, i), widths });

  while (pending.length) {
    const entry = pending.pop();
    const { block, path, widths, parent, media } = entry;
    if (entry.leave) {
      ancestors.delete(block);
      continue;
    }
    const type = media && isMap(block) && !Object.hasOwn(block, 'type') ? 'image' : block?.type;
    if (!isMap(block) || !visible(type) || ancestors.has(block)) {
      issue('malformed-node', path, 'Expected a block object with a nonblank type and no cycle.');
      continue;
    }
    ancestors.add(block);
    pending.push({ ...entry, leave: true });
    const role = string(block.role).trim().toLowerCase();
    const landmark = LANDMARKS.has(role) ? role : type === 'toc' ? 'navigation' : undefined;
    if (landmark) checkLandmark(landmark, path, parent);
    const kids = [];
    const child = (block, path, budgets = widths, media = false) => kids.push({ block, path, widths: budgets, parent: landmark ?? parent, media });
    const each = (items, here, visit) => array(items, here, issue).forEach((item, i) => visit(item, at(here, i)));
    const children = (items, here, budgets, media) => each(items, here, (block, path) => child(block, path, budgets, media));
    const hint = (feature, action, treatment, preserve, here = path) => hints.push({ path: here, feature, action, treatment, preserve });
    const measure = (feature, requiredPx, here = path, inset = 0) => {
      let overflow = false;
      viewports.forEach((viewport, i) => {
        const availablePx = Math.max(0, widths[i] - inset);
        if (requiredPx <= availablePx) return;
        viewport.ok = false;
        viewport.issues.push({ rule: `${feature}-overflow`, path: here, requiredPx, availablePx });
        overflow = true;
      });
      if (overflow && feature === 'code') hint(feature, 'reinterpret', 'scrollable-code', 'Keep indentation and copyable source.', here);
      if (overflow && feature === 'table') hint(feature, 'reinterpret', 'scrollable-table', 'Keep the headers and row order.', here);
    };
    const prose = () => {
      const content = array(block.content, `${path}/content`, issue);
      return content.length ? inlineText(content, `${path}/content`, issue) : string(block.text);
    };
    addresses(block, path, issue, type === 'image');

    const named = /^h([1-6])$/.exec(type);
    if (named || type === 'heading') {
      const raw = named?.[1] ?? (block.level === undefined ? 2 : block.level);
      const level = (typeof raw === 'string' || typeof raw === 'number') && /^[1-6]$/.test(raw) ? Number(raw) : 0;
      const hasText = visible(prose());
      if (!level) issue('heading-level', `${path}/level`, 'Use a heading level from 1 to 6.');
      if (!hasText) issue('heading-empty', path, 'Give the heading visible text.');
      if (hasText && level) {
        headings.push({ path, level });
        if (level === 1 && topHeading) issue('heading-duplicate', path, 'Use one top-level heading per page.');
        if (previousHeading && level > previousHeading + 1) issue('heading-jump', path, 'Increase heading levels one at a time.');
        topHeading ||= level === 1;
        previousHeading = level;
      }
      hasBody ||= hasText;
    } else if (PROSE.has(type)) {
      const text = prose();
      hasBody ||= visible(text);
    } else if (LISTS.has(type)) {
      each(block.items, `${path}/items`, (item, here) => {
        const key = list(item?.content).length ? 'content' : 'text';
        const text = isMap(item) ? inlineText(item[key] ?? '', at(here, key), issue) : inlineText(item, here, issue);
        hasBody ||= visible(text);
        if (isMap(item)) children(item.children, `${here}/children`);
      });
    } else switch (type) {
      case 'image': {
        const decorative = DECORATIVE.has(role) && block.alt === '';
        if (!decorative && !visible(block.alt)) issue('image-alt', `${path}/alt`, 'Give the image alt text, or mark it decorative with empty alt text.');
        if (block.src === undefined) issue('image-src', `${path}/src`, 'Give the image a source.');
        for (const dimension of ['width', 'height']) {
          if (!fitsPixels(block[dimension])) issue('image-dimensions', at(path, dimension), 'Give the image positive integer dimensions in pixels.');
        }
        hasBody ||= !decorative && visible(block.src);
        break;
      }
      case 'table': {
        const { requiredPx, hasText } = tableWidth(block, path, issue);
        hasBody ||= hasText;
        measure('table', requiredPx);
        break;
      }
      case 'code': {
        const source = codeText(block);
        hasBody ||= visible(source);
        if (source) measure('code', CODE_PADDING + lineWidth(source, false));
        break;
      }
      case 'code-tabs':
        each(block.tabs, `${path}/tabs`, (tab, here) => {
          if (!isMap(tab)) return issue('malformed-node', here, 'Expected a code tab.');
          const source = codeText(tab);
          hasBody ||= visible(source);
          if (source) measure('code', CODE_PADDING + lineWidth(source, false), here, PANEL_PADDING);
        });
        break;
      case 'section': {
        const grid = block.layout?.mode === 'grid';
        const tracks = Number(block.layout?.tracks);
        if (grid) hint('section-grid', 'reinterpret', 'stacked-flow', 'Keep authored block order when stacking.');
        hasBody ||= visible(block.title);
        children(block.blocks, `${path}/blocks`, grid ? columnWidths(widths, Number.isInteger(tracks) && tracks > 0 ? tracks : 2) : widths);
        break;
      }
      case 'columns': {
        const items = array(block.columns, `${path}/columns`, issue);
        if (items.length > 1) hint('parallel-columns', 'reinterpret', 'stacked-flow', 'Keep column and block order when stacking.');
        const budgets = columnWidths(widths, Math.max(1, items.length));
        each(items, `${path}/columns`, (column, here) => children(column, here, budgets));
        break;
      }
      case 'tabs':
      case 'steps':
        each(block[type], at(path, type), (item, here) => {
          if (!isMap(item)) return issue('malformed-node', here, 'Expected a tab or step object.');
          const field = type === 'steps' && !list(item.blocks).length && Object.hasOwn(item, 'children') ? 'children' : 'blocks';
          children(item[field], at(here, field), type === 'tabs' ? widths.map((width) => width - PANEL_PADDING) : widths);
        });
        break;
      case 'terminal':
      case 'expandable': {
        const [first, second] = type === 'terminal' ? ['children', 'blocks'] : ['blocks', 'children'];
        const key = list(block[first]).length || !Object.hasOwn(block, second) ? first : second;
        children(block[key], at(path, key));
        break;
      }
      case 'figure':
        if (Object.hasOwn(block, 'child')) child(block.child, `${path}/child`);
        break;
      case 'card':
      case 'callout':
      case 'note':
      case 'stage': {
        const slots = { card: ['media', 'title', 'body', 'action'], callout: ['body'], note: ['label', 'lead', 'body'], stage: ['kind', 'title', 'detail'] }[type];
        if (block.slots !== undefined && !isMap(block.slots)) issue('malformed-node', `${path}/slots`, 'Expected named block slots.');
        for (const slot of slots) children(block.slots?.[slot], `${path}/slots/${slot}`, widths, slot === 'media');
        const text = prose();
        hasBody ||= visible(text) || [block.title, block.label, block.detail, block.lead].some(visible);
        break;
      }
      case 'video':
        each(block.captions, `${path}/captions`, (caption, here) => {
          if (isMap(caption)) addresses(caption, here, issue);
          else issue('malformed-node', here, 'Expected a video caption track.');
        });
        hasBody ||= visible(block.src);
        break;
      case 'divider': hint('ornamental-rule', 'omit', 'spacing', 'Keep the section break.'); break;
      case 'toc': break;
      case 'action': hasBody ||= visible(block.label); break;
      case 'status-legend': hasBody = true; break;
      // Widget-specific schema checks belong to validate. Check for payload here.
      default: {
        const hasContent = Array.isArray(block.content) ? visible(prose()) : hasPayload(block);
        hasBody ||= hasContent;
      }
    }
    for (let i = kids.length - 1; i >= 0; i--) pending.push(kids[i]);
  }

  if (Array.isArray(blocks) && !hasBody) issue('empty-body', root, 'Add visible content to the Web body.');
  return { stage1: { ok: issues.length === 0 && viewports.every(({ ok }) => ok), headings, landmarks, issues, viewports }, stage2: { hints } };
}
