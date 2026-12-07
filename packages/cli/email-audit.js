// SPDX-License-Identifier: Apache-2.0
// ADR 0016's Email Safe Checkpoint for the 600px column in the email writer.

const COLUMN_WIDTH = 600;
// Budget 100px per column for short text and the writer's 24px of cell padding.
const MAX_COLUMNS = COLUMN_WIDTH / 100;
const MAX_BLOCK_DEPTH = 4;

const RAW_TYPES = /^(?:raw[-_]?)?html(?:[-_]?(?:block|inline))?$|^script$/i;
const HTML_MARKUP = /<!--|<!doctype\b[^<>]*>|<\/?[a-z][\w:-]*(?=[\s/>])[^<>]*>/i;
const ADDRESS_FIELDS = new Set(['href', 'src', 'poster', 'url']);
const PROSE_FIELDS = new Set(['text', 'value', 'label', 'title', 'summary', 'description', 'alt', 'caption',
  'children', 'content', 'head', 'header', 'rows', 'cells', 'items']);
const STYLED_INLINE = /^(?:bold|strong|italic|em|underline|strike|s|strikethrough)$/;

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => Array.isArray(value) ? value : [];
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
const pointer = (path, key) => `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
const markIs = (mark, type) => mark === type || mark?.type === type;
const inlineChildren = (node) => list(node.children).length ? node.children : list(node.content);

// These two marks substitute words in the email writer. Apply them in mark order.
function leafLabel(node) {
  let label = node.value ?? node.text;
  for (const mark of list(node.marks)) {
    if (markIs(mark, 'tag')) label = `#${mark.attrs?.name ?? mark.name ?? ''}`;
    if (markIs(mark, 'wikilink')) label = (mark.attrs?.alias ?? mark.alias) || label;
  }
  return label;
}

function hasInlineLabel(content) {
  const pending = [content];
  while (pending.length) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      for (const child of node) pending.push(child);
    } else if (isMap(node)) {
      if (node.type === 'break' || node.type === 'hardBreak' || RAW_TYPES.test(node.type)) continue;
      if (node.type === 'tag') return true;
      const children = inlineChildren(node);
      if (node.type === 'text') pending.push(leafLabel(node));
      else if (node.type === 'code') pending.push(node.value ?? node.text);
      else if (children.length || node.type === 'link' || STYLED_INLINE.test(node.type) || Array.isArray(node.content)) pending.push(children);
      else pending.push(node.text ?? node.value);
    } else if (visible(node) || Number.isFinite(node)) return true;
  }
  return false;
}

function tableColumns(table) {
  let count = Math.max(list(table.head).length, list(table.header).length,
    list(table.columns).length, list(table.cols).length);
  for (const row of list(table.rows)) count = Math.max(count, list(row?.cells ?? row).length);
  return count;
}

function emailAddress(value, field) {
  // Match the email writer's control-character cleanup and scheme restrictions.
  const address = value.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return (/^https?:\/\//i.test(address) || ((field === 'href' || field === 'url') && /^mailto:/i.test(address)))
    && URL.canParse(address);
}

function childKind(node, key, kind) {
  if (key === 'marks' || kind === 'marks') return 'marks';
  if (key === 'slots') return 'slots';
  if (kind === 'slots' || key === 'blocks' || key === 'child' ||
      (key === 'children' && (kind === 'blocks' || !node.type)) ||
      (key === 'columns' && node.type === 'columns')) return 'blocks';
  if (PROSE_FIELDS.has(key)) return 'prose';
}

/** Audit PortableDoc JSON without IO or rendering. Issues carry a code, JSON pointer and message.
 * Bare block arrays use the same /blocks paths as validate. Metadata precedes findings in the body.
 */
export function auditEmail(doc) {
  const issues = [];
  const add = (code, path, message) => issues.push({ code, path, message });
  const blocks = Array.isArray(doc) ? doc : doc?.blocks;
  if (!Array.isArray(blocks)) {
    add('not_a_doc', '/blocks', 'Give a PortableDoc with an array of blocks.');
    return { ok: false, surface: 'email', stage: 'safe-checkpoint', issues };
  }

  const heading = blocks.find((block) => /^(?:heading|h[1-6])$/.test(block?.type));
  if (!visible(doc.title) && !hasInlineLabel(list(heading?.content).length ? heading.content : heading?.text)) {
    add('missing_title', '/title', 'Add a title or give the first heading visible text for the email subject.');
  }
  if (![doc.preheader, doc.meta?.preheader, doc.meta?.description].some(visible)) {
    add('missing_preheader', '/preheader', 'Write a preheader or a document description for the inbox preview.');
  }
  if (!blocks.length) add('empty_body', '/blocks', 'Add content to the email body.');

  // Walk in array order and sort object fields so equivalent JSON key orders give the same issues.
  const pending = [{ value: blocks, path: '/blocks', depth: 0, kind: 'blocks' }];
  while (pending.length) {
    const { value, path, depth, kind, key } = pending.pop();
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) pending.push({ value: value[i], path: `${path}/${i}`, depth, kind });
      continue;
    }
    if (!isMap(value)) {
      if (typeof value === 'string') {
        if (kind === 'address' && value.trim() !== '' && !emailAddress(value, key)) {
          add('unsafe_url', path, 'Use an absolute HTTP or HTTPS URL, or a mailto address for links.');
        } else if ((kind === 'prose' && HTML_MARKUP.test(value)) || (kind === 'html' && value.trim() !== '')) {
          add('raw_html', path, 'Replace raw HTML with PortableDoc blocks or mark it as code.');
        }
      }
      continue;
    }

    const { type } = value;
    const blockDepth = depth + Number(kind === 'blocks' && typeof type === 'string');
    if (blockDepth === MAX_BLOCK_DEPTH + 1 && depth === MAX_BLOCK_DEPTH) {
      add('nesting_too_deep', path, `Keep email content within ${MAX_BLOCK_DEPTH} levels of blocks.`);
    }
    const raw = RAW_TYPES.test(type) || (type === 'raw' && /^html$/i.test(value.format));
    if (raw) add('raw_html', path, 'Replace this raw HTML or script with PortableDoc content.');

    if (type === 'image' || (kind === 'blocks' && !type && Object.hasOwn(value, 'src'))) {
      if (!visible(value.alt)) add('missing_image_alt', `${path}/alt`, 'Give the image visible alternative text.');
      for (const field of ['width', 'height']) {
        if (!Number.isSafeInteger(value[field]) || value[field] <= 0) {
          add('missing_image_dimensions', `${path}/${field}`, `Give the image a positive integer ${field} in pixels.`);
        }
      }
    }
    if (type === 'table') {
      const columns = tableColumns(value);
      if (columns > MAX_COLUMNS) {
        add('table_too_wide', path, `This table has ${columns} columns. Use at most ${MAX_COLUMNS} in the ${COLUMN_WIDTH}px email column.`);
      }
    }
    if ((type === 'action' && !visible(value.label)) ||
        (type === 'link' && kind !== 'marks' && !hasInlineLabel(inlineChildren(value)))) {
      add('missing_link_label', path, 'Give the link a visible label.');
    }
    const marks = list(value.marks);
    if (type === 'text' && marks.length && !hasInlineLabel(leafLabel(value))) {
      marks.forEach((mark, i) => {
        if (markIs(mark, 'link')) add('missing_link_label', `${path}/marks/${i}`, 'Give the link a visible label.');
      });
    }

    const literal = type === 'code' || marks.some((mark) => markIs(mark, 'code'));
    for (const name of Object.keys(value).sort().reverse()) {
      if (name === 'meta') continue;
      const field = value[name];
      let child = childKind(value, name, kind);
      if (typeof field === 'string' && ADDRESS_FIELDS.has(name)) child = 'address';
      if (typeof field === 'string' && (name === 'html' || name === 'rawHtml')) child = 'html';
      if ((literal || raw) && (child === 'prose' || child === 'html')) continue;
      pending.push({ value: field, path: pointer(path, name), depth: blockDepth, kind: child, key: name });
    }
  }
  return { ok: issues.length === 0, surface: 'email', stage: 'safe-checkpoint', issues };
}
