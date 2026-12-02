// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages. Slack reads its own mrkdwn (*bold*,
// _italic_, ~strike~, <https://x|words>, no headings or tables); Discord reads Markdown but caps a
// message at 2000 characters. Each block is one piece; pieces are packed into messages under the
// platform's limit, split between blocks, and a piece too long for one message is split between
// its lines, a code fence closed before the cut and opened again after it.

import { MAX_DEPTH, asList, isMap, nonblank, str, tableOut } from './util.js';
import { body, bodyOf, codeSource, LIST_TYPES } from './blocks-prose.js';
import { emailHref } from './email-html.js';
import { fieldOf } from './read-aliases.js';
import { toPlainText } from './index.js';

export const CHAT_LIMITS = Object.freeze({ slack: 4000, discord: 2000 });

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
// Only the first link links; a refused address (null) keeps its words, unlinked.
const linkOf = (href) => emailHref(href);

/** Inline nodes as leaves: { text, bold, italic, strike, code, href }. */
function leaves(nodes, m = {}, out = [], depth = 0) {
  if (depth >= MAX_DEPTH) return out;
  if (typeof nodes === 'string' || typeof nodes === 'number') return out.push({ ...m, text: str(nodes) }), out;
  if (Array.isArray(nodes)) return nodes.forEach((n) => leaves(n, m, out, depth + 1)), out;
  if (!isMap(nodes)) return out;
  const n = nodes;
  const kids = (extra) => leaves(asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, out, depth + 1);
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      let text = str(n.value ?? n.text);
      for (const mark of asList(n.marks)) {
        const name = markName(mark);
        if (name === 'bold' || name === 'strong') own.bold = true;
        else if (name === 'italic' || name === 'em') own.italic = true;
        else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
        else if (name === 'code') own.code = true;
        else if (name === 'link' && own.href === undefined) own.href = linkOf(markAttr(mark, 'href'));
        else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
      }
      out.push({ ...own, text });
      return out;
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return out.push({ ...m, code: true, text: str(n.value ?? n.text) }), out;
    case 'link': return kids(m.href !== undefined ? {} : { href: linkOf(str(n.href)) });
    case 'tag': return out.push({ ...m, text: `#${str(n.name)}` }), out;
    case 'hardBreak': case 'break': return out.push({ ...m, text: '\n' }), out;
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : (out.push({ ...m, text: str(n.text ?? n.value) }), out);
  }
}

const slackEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const discordEsc = (s) => s.replace(/[\\*_~`|]/g, '\\$&');
// A code span whose text holds backticks takes a longer run around it, as CommonMark reads it.
const discordCode = (s) => {
  const run = '`'.repeat(Math.max(0, ...[...s.matchAll(/`+/g)].map((r) => r[0].length)) + 1);
  return /^`|`$/.test(s) ? `${run} ${s} ${run}` : `${run}${s}${run}`;
};

const FLAVORS = {
  slack: {
    esc: slackEsc,
    code: (s) => `\`${slackEsc(s.replace(/`/g, 'ˋ'))}\``,
    marks: { bold: '*', italic: '_', strike: '~' },
    link: (words, url) => (words === '' || words === slackEsc(url) ? `<${url}>` : `<${url}|${words.replace(/\|/g, '¦')}>`),
    bold: (t) => `*${t}*`,
    start: (s) => s,
  },
  discord: {
    esc: discordEsc,
    code: discordCode,
    marks: { bold: '**', italic: '*', strike: '~~' },
    link: (words, url) => (words === '' || words === discordEsc(url) ? `<${url}>` : `[${words.replace(/[[\]]/g, '\\$&')}](<${url}>)`),
    bold: (t) => `**${t}**`,
    // A paragraph line that Discord would read as a heading, a list item or a quote.
    start: (s) => s.replace(/^(#{1,3} |[-*+] |>|\d{1,9}[.)] )/gm, '\\$1'),
  },
};

/** One leaf in the flavor's marks; whitespace at its edges stays outside them, as both apps need. */
function leafOut(l, f) {
  if (l.text === '') return '';
  if (l.code) return f.code(l.text);
  const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(l.text);
  if (core === '') return l.text;
  let t = f.esc(core);
  for (const k of ['strike', 'italic', 'bold']) if (l[k]) t = `${f.marks[k]}${t}${f.marks[k]}`;
  return lead + t + trail;
}

function inline(nodes, f) {
  const all = leaves(nodes);
  let out = '';
  for (let i = 0; i < all.length; ) {
    const href = all[i].href ?? null;
    let j = i;
    let words = '';
    while (j < all.length && (all[j].href ?? null) === href) words += leafOut(all[j++], f);
    // Spaces at a link's edges stay outside it.
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(words);
    out += href ? lead + f.link(core, href) + trail : words;
    i = j;
  }
  return out;
}

const plain = (nodes) => leaves(nodes).map((l) => l.text).join('');
const prefix = (s, p) => s.split('\n').map((l) => (l === '' ? p.trimEnd() : p + l)).join('\n');

function list(b, f, depth, ordered) {
  const start = Number.isInteger(b.start) ? b.start : 1;
  return asList(b.items)
    .map((item, i) => {
      const box = isMap(item) && typeof item.checked === 'boolean' ? (item.checked ? '☑ ' : '☐ ') : '';
      const marker = ordered ? `${start + i}. ` : '• ';
      const head = inline(isMap(item) ? bodyOf(item, 'list.items[]') : item, f);
      const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
      const under = kids.map((c) => block(c, f, depth + 1)).filter(Boolean).join('\n');
      return marker + box + head.replace(/\n/g, '\n    ') + (under ? `\n${prefix(under, '    ')}` : '');
    })
    .join('\n');
}

function fenced(source, f, lang = '') {
  const text = source.replace(/\n+$/, '').replace(/```/g, '``ˋ');
  if (text.trim() === '') return '';
  return `\`\`\`${f === FLAVORS.discord ? lang.replace(/[^\w+-]/g, '') : ''}\n${f === FLAVORS.slack ? slackEsc(text) : text}\n\`\`\``;
}

const rowCells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
const cellText = (c) => plain(isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);

function table(b, f) {
  let head = asList(fieldOf(b, 'head'));
  let rows = asList(b.rows);
  if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [rowCells(rows[0]), rows.slice(1)];
  const text = tableOut(head.map(cellText), rows.map((r) => rowCells(r).map(cellText)), false);
  return text === '' ? '' : fenced(text, f);
}

function image(b, f) {
  const alt = f.esc(nonblank(b.alt));
  const src = emailHref(str(b.src), /^https?:/i);
  if (src === null) return alt;
  return alt ? `${alt}: <${src}>` : `<${src}>`;
}

const HEADING = /^h[1-6]$/;

function block(b, f, depth) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (type === 'heading' || HEADING.test(type)) {
    const text = inline(body(b), f).replace(/\s*\n\s*/g, ' ').trim();
    return text === '' ? '' : f.bold(text);
  }
  if (LIST_TYPES.includes(type)) return list(b, f, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'paragraph': case 'text': return f.start(inline(body(b), f).trim());
    case 'quote': case 'blockquote': case 'pullquote': {
      const text = inline(body(b), f).trim();
      const cite = nonblank(fieldOf(b, 'cite'));
      return text || cite ? prefix(text + (cite ? `\n— ${f.esc(cite)}` : ''), '> ') : '';
    }
    case 'callout': {
      const label = f.bold(f.esc(nonblank(b.title) || nonblank(b.tone) || 'Note'));
      const text = inline(body(b), f).trim();
      const rest = asList(isMap(b.slots) ? b.slots.body : undefined).map((c) => block(c, f, depth + 1)).filter(Boolean);
      return prefix([`${label}${text ? `: ${text}` : ''}`, ...rest].join('\n'), '> ');
    }
    case 'code': return fenced(codeSource(b), f, str(fieldOf(b, 'lang')));
    case 'divider': return '———';
    case 'image': return image(b, f);
    case 'figure': {
      const caption = nonblank(b.caption);
      return [block(b.child, f, depth + 1), caption && `_${f.esc(caption)}_`].filter(Boolean).join('\n');
    }
    case 'table': return table(b, f);
    // Any other block: its readable plain text, escaped for the app.
    default: return f.esc(toPlainText([b]).trim());
  }
}

const FENCE = /^([\s>]*)```/;

/** A piece longer than `limit` as parts that each fit: cut between lines, a fence closed before
 * the cut and opened again after it; a line too long alone is cut, at a space outside code when one
 * sits in its second half, and never inside a surrogate pair. */
function splitPiece(piece, limit) {
  const parts = [];
  let lines = [];
  // The opening fence line while the lines so far leave a fence open, else null.
  let open = null;
  const closer = (o) => (o === null ? '' : `\n${FENCE.exec(o)[1]}\`\`\``);
  const size = () => lines.reduce((n, l) => n + l.length, 0) + Math.max(lines.length - 1, 0);
  const flush = () => {
    if (lines.length > (open === null ? 0 : 1)) parts.push(lines.join('\n') + closer(open));
    lines = open === null ? [] : [open];
  };
  const fits = (line, after) => size() + (lines.length ? 1 : 0) + line.length + closer(after).length <= limit;
  for (let line of piece.split('\n')) {
    const after = FENCE.test(line) ? (open === null ? line : null) : open;
    if (!fits(line, after)) flush();
    while (!fits(line, after)) {
      const room = limit - size() - (lines.length ? 1 : 0) - closer(open).length;
      const cps = Array.from(line);
      let n = 0;
      for (let len = 0; n < cps.length && len + cps[n].length <= room; ) len += cps[n++].length;
      const space = open === null ? cps.slice(0, n).join('').lastIndexOf(' ') : -1;
      if (space > room / 2) n = Array.from(line.slice(0, space)).length;
      n = Math.max(n, 1);
      const cut = cps.slice(0, n).join('');
      lines.push(open === null ? cut.trimEnd() : cut);
      flush();
      line = cps.slice(n).join('');
      if (open === null) line = line.replace(/^ +/, '');
    }
    lines.push(line);
    open = after;
  }
  if (lines.length > (open === null ? 0 : 1)) parts.push(lines.join('\n') + closer(open));
  return parts.filter((p) => p.trim() !== '');
}

/**
 * A doc (an array of blocks, or `{ blocks }`) as chat messages for `flavor` 'slack' (mrkdwn, 4000
 * characters each) or 'discord' (Markdown, 2000). [] for a doc with nothing to say.
 */
export function toChatMessages(doc, options) {
  const flavor = isMap(options) ? options.flavor : undefined;
  if (flavor !== 'slack' && flavor !== 'discord') throw new TypeError("toChatMessages: flavor must be 'slack' or 'discord'");
  const f = FLAVORS[flavor];
  const limit = CHAT_LIMITS[flavor];
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const messages = [];
  let cur = '';
  for (const b of blocks) {
    let piece;
    try {
      piece = block(b, f, 0).replace(/\n+$/, '');
    } catch {
      piece = '';
    }
    if (piece.trim() === '') continue;
    for (const part of piece.length > limit ? splitPiece(piece, limit) : [piece]) {
      if (cur !== '' && cur.length + 2 + part.length <= limit) cur += `\n\n${part}`;
      else {
        if (cur !== '') messages.push(cur);
        cur = part;
      }
    }
  }
  if (cur !== '') messages.push(cur);
  return messages;
}
