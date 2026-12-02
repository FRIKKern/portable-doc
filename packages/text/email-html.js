// SPDX-License-Identifier: Apache-2.0
// toEmailHtml: a PortableDoc document as HTML a mail app shows as written. Every element carries
// its style inline (no stylesheet, no class), in a 600px column, with the style strings Barkpark's
// email reader writes (goldens/email.html). A link or image only keeps an http, https or mailto address.
// Any other block is its plain text, as paragraphs, and so is a block whose own form would leave
// out a word of its plain text (plain-words.js): the email keeps every word the plain text keeps.

import { MAX_DEPTH, asList, capitalize, isMap, nonblank, str } from './util.js';
import { body, bodyOf, codeSource, LIST_TYPES } from './blocks-prose.js';
import { fieldOf } from './read-aliases.js';
import { keepsAll, owedWords, plainOf, wordsIn } from './plain-words.js';

const FONT = "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif";
const INK = '#15211d';
const RULE = '#e2e6e5';
const MUTED = '#55635e';
const ACCENT = '#1e5347';
const TINT = '#eaf1ee';

const S = {
  column: `max-width:600px;margin:0 auto;padding:24px;font-family:${FONT};color:${INK};background:#ffffff`,
  h1: `font-family:${FONT};color:${INK};letter-spacing:-0.02em;line-height:1.15;margin:0 0 12px;font-weight:600;font-size:32px`,
  h2: `font-family:${FONT};color:${INK};line-height:1.25;margin:30px 0 10px;font-weight:600;font-size:24px`,
  h3: `font-family:${FONT};color:${INK};line-height:1.3;margin:24px 0 8px;font-weight:600;font-size:20px`,
  p: `margin:0 0 16px;font-family:${FONT};font-size:17px;line-height:1.55;color:${INK}`,
  list: `margin:0 0 24px;padding-left:24px;font-family:${FONT};color:${INK};line-height:1.7`,
  li: 'margin:4pt 0 0',
  quote: `margin:22px 0;padding:2px 0 2px 16px;border-left:3px solid ${ACCENT};color:${INK};font-size:19px;font-style:italic`,
  link: `color:${ACCENT};text-decoration:underline`,
  code: `background:${TINT};padding:1px 5px;border-radius:4px;font-family:ui-monospace,Menlo,monospace;font-size:0.88em`,
  pre: `margin:0 0 16px;padding:12px 16px;background:${TINT};border-radius:4px;font-family:ui-monospace,Menlo,monospace;font-size:14px;line-height:1.5;white-space:pre-wrap;color:${INK}`,
  hr: `border:none;border-top:1px solid ${RULE};margin:30px 0 26px`,
  img: 'max-width:100%;height:auto',
  table: 'border-collapse:collapse;width:100%;margin:18px 0',
  th: `border-bottom:2px solid ${INK};padding:8px 12px;vertical-align:bottom;font-size:13px;letter-spacing:0.02em;color:${MUTED};text-transform:uppercase;font-weight:600`,
  td: `border-bottom:1px solid ${RULE};padding:10px 12px;vertical-align:top`,
  callout: `border:1px solid ${RULE};border-radius:12px;padding:18px 22px 20px;color:${INK};margin:20px 0`,
  calloutHead: `font-size:11px;font-weight:600;letter-spacing:0.09em;text-transform:uppercase;color:${MUTED};margin:0 0 6px`,
};
const TONES = { info: '#2d5e8f', success: '#1e6b52', warning: '#8a6420', danger: '#a63a2e', loss: '#a63a2e', neutral: '#4a544f', peace: '#4a544f' };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => str(s).replace(/[&<>"']/g, (c) => ESC[c]);
const UNESC = Object.fromEntries(Object.entries(ESC).map(([c, e]) => [e, c]));
const unescapeHtml = (s) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => UNESC[e]);

/** `href` cleaned when it is an http, https or mailto address, else null (its words are kept, unlinked). */
export function emailHref(href, schemes = /^(?:https?|mailto):/i) {
  if (typeof href !== 'string') return null;
  const t = href.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return schemes.test(t) ? t : null;
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const COLOR = /^#[0-9a-f]{3,8}$/i;

/** The span style of a set of marks, in the golden's order: weight, style, decoration, colour. */
function markStyle({ bold, italic, underline, strike, color }) {
  const deco = [underline && 'underline', strike && 'line-through'].filter(Boolean).join(' ');
  return [bold && 'font-weight:bold', italic && 'font-style:italic', deco && `text-decoration:${deco}`, color && `color:${color}`].filter(Boolean).join(';');
}

function wrapText(text, m) {
  let out = escapeHtml(text).replace(/\r\n?|\n/g, '<br>');
  if (m.code) out = `<code style="${S.code}">${out}</code>`;
  const style = markStyle(m);
  if (style) out = `<span style="${style}">${out}</span>`;
  if (m.href) out = `<a href="${escapeHtml(m.href)}" style="${S.link}">${out}</a>`;
  return out;
}

function inline(nodes, m = {}, depth = 0) {
  if (depth >= MAX_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return wrapText(str(nodes), m);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      let text = str(n.value ?? n.text);
      for (const mark of asList(n.marks)) {
        const name = markName(mark);
        if (name === 'bold' || name === 'strong') own.bold = true;
        else if (name === 'italic' || name === 'em') own.italic = true;
        else if (name === 'underline') own.underline = true;
        else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
        else if (name === 'code') own.code = true;
        else if (name === 'link' && !own.href) own.href = emailHref(markAttr(mark, 'href'));
        else if (name === 'color' || name === 'textColor') {
          const c = markAttr(mark, 'color') || markAttr(mark, 'value');
          if (COLOR.test(c)) own.color = c;
        } else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
      }
      return wrapText(text, own);
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'underline': return kids({ underline: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return wrapText(str(n.value ?? n.text), { ...m, code: true });
    case 'link': return kids(m.href ? {} : { href: emailHref(str(n.href)) });
    case 'tag': return wrapText(`#${str(n.name)}`, m);
    case 'hardBreak': case 'break': return '<br>';
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : wrapText(str(n.text ?? n.value), m);
  }
}

/* ── blocks ── */

const tag = (name, style, inner, attrs = '') => `<${name}${attrs} style="${style}">${inner}</${name}>`;

function heading(b, level) {
  const text = inline(body(b));
  if (text === '') return '';
  const n = typeof level === 'string' && /^\d+$/.test(level) ? Number(level) : level;
  const at = Number.isInteger(n) && n >= 1 && n <= 6 ? n : 2;
  return tag(`h${at}`, S[`h${Math.min(at, 3)}`], text);
}

const paragraph = (b) => {
  const text = inline(body(b));
  return text === '' ? '' : tag('p', S.p, text);
};

function listItem(item, depth) {
  const head = inline(isMap(item) ? bodyOf(item, 'list.items[]') : item);
  const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
  return tag('li', S.li, `<span>${head}</span>${blocks(kids, depth + 1)}`);
}

function list(b, depth, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const start = ordered && Number.isInteger(b.start) && b.start !== 1 ? ` start="${b.start}"` : '';
  return tag(ordered ? 'ol' : 'ul', S.list, items.map((i) => listItem(i, depth)).join(''), start);
}

function quote(b) {
  const text = inline(body(b));
  const cite = nonblank(fieldOf(b, 'cite'));
  if (text === '' && cite === '') return '';
  return tag('blockquote', S.quote, text + (cite ? `<br>— ${escapeHtml(cite)}` : ''));
}

function callout(b, depth) {
  const tone = Object.hasOwn(TONES, str(b.tone)) ? str(b.tone) : 'info';
  const label = escapeHtml(nonblank(b.title) || capitalize(tone));
  const text = inline(body(b));
  const rest = blocks(isMap(b.slots) ? asList(b.slots.body) : [], depth + 1);
  const head = tag('div', S.calloutHead, `<span style="color:${TONES[tone]}">&#9679;</span>&nbsp; ${label}`);
  return tag('div', S.callout, head + (text ? tag('p', S.p, text) : '') + rest);
}

function code(b) {
  const source = codeSource(b).replace(/\n+$/, '');
  return source.trim() === '' ? '' : tag('pre', S.pre, `<code>${escapeHtml(source)}</code>`);
}

function image(b) {
  const src = emailHref(str(b.src), /^https?:/i);
  if (src === null) return '';
  const size = ['width', 'height'].map((k) => (Number.isInteger(b[k]) && b[k] > 0 ? ` ${k}="${b[k]}"` : '')).join('');
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(str(b.alt))}" style="${S.img}"${size}>`;
}

const rowCells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
const cellInline = (c) => (isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
const cell = (name, style, c, attrs = '') => tag(name, style, `<span>${inline(cellInline(c))}</span>`, attrs);

function table(b) {
  let head = asList(fieldOf(b, 'head'));
  let rows = asList(b.rows);
  if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [rowCells(rows[0]), rows.slice(1)];
  if (!head.length && !rows.length) return '';
  const thead = head.length ? `<thead><tr>${head.map((c) => cell('th', S.th, c, ' align="left"')).join('')}</tr></thead>` : '';
  const tbody = `<tbody>${rows.map((r) => `<tr>${rowCells(r).map((c) => cell('td', S.td, c)).join('')}</tr>`).join('')}</tbody>`;
  return tag('table', S.table, thead + tbody, ' role="presentation"');
}

/** Plain text as paragraphs: a blank line parts two, a line break is a <br>. */
const plainParagraphs = (text) =>
  text.split(/\n[ \t]*\n\s*/).map((p) => p.trim()).filter(Boolean).map((p) => tag('p', S.p, escapeHtml(p).replace(/\n/g, '<br>'))).join('');

const HEADINGS = { h1: 1, h2: 2, h3: 3 };

function block(b, depth) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (type === 'heading') return heading(b, b.level);
  if (Object.hasOwn(HEADINGS, type)) return heading(b, HEADINGS[type]);
  if (LIST_TYPES.includes(type)) return list(b, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'quote': case 'blockquote': case 'pullquote': return quote(b);
    case 'callout': return callout(b, depth);
    case 'code': return code(b);
    case 'divider': return `<hr style="${S.hr}">`;
    case 'image': return image(b);
    case 'figure': return block(b.child, depth + 1) + (str(b.caption) ? tag('p', S.p, escapeHtml(b.caption)) : '');
    case 'table': return table(b);
    case 'paragraph': case 'ingress': case 'eyebrow': return paragraph(b);
    // A block with no form here (tabs, steps, columns, cards, a footnote, a stat) is its plain text.
    default: return plainParagraphs(plainOf(b));
  }
}

const blocks = (list, depth) => asList(list).map((b) => block(b, depth)).join('');

/** The words an email shows: its text, and its alt, src and href attributes. */
function emailWords(html) {
  const words = new Set(wordsIn(unescapeHtml(html.replace(/<[^>]*>/g, ' '))));
  for (const [, value] of html.matchAll(/\s(?:alt|src|href)="([^"]*)"/g)) for (const w of wordsIn(unescapeHtml(value))) words.add(w);
  return words;
}

/**
 * A top-level block in its own form, or as its plain text when that form leaves out a word of
 * the block that its plain text writes. An address is owed only as an attribute: a link or image
 * whose address the email drops keeps its words without it.
 */
function topBlock(b) {
  const own = block(b, 0);
  if (!isMap(b)) return own;
  const plain = plainOf(b);
  return keepsAll(owedWords(b, plain, ['href', 'src']), emailWords(own)) ? own : plainParagraphs(plain);
}

/** A doc (an array of blocks, or `{ blocks }`) as one inline-styled HTML column for an email body. */
export function toEmailHtml(doc) {
  const list = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  return `<div style="${S.column}">${list.map(topBlock).join('')}</div>`;
}
