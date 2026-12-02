// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages. Slack reads its own mrkdwn (*bold*,
// _italic_, ~strike~, <url|words>, no headings, no tables); Discord reads Markdown but caps a
// message at 2000 characters. Headings become bold lines, tables aligned text in a code fence,
// images their alt and address, and the doc is cut between blocks into messages under the
// platform's limit, a code fence closed in each message it spans.

import { MAX_DEPTH, asList, capitalize, codeSpan, fence, isMap, nonblank, str, tableOut } from './util.js';
import { body, bodyOf, codeSource, LIST_TYPES } from './blocks-prose.js';
import { emailHref } from './email-html.js';
import { inlineText } from './inline.js';
import { fieldOf } from './read-aliases.js';

export const CHAT_LIMITS = Object.freeze({ slack: 4000, discord: 2000 });

const SLACK_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const slackEsc = (s) => s.replace(/[&<>]/g, (c) => SLACK_ESC[c]);
const discordEsc = (s) => s.replace(/[\\*_~`|[\]<]/g, '\\$&').replace(/^([#>-])/gm, '\\$1');

/** `l` and `r` around the words of `s`, its edge spaces left outside, as both apps need. */
function around(s, l, r) {
  const [, lead, core, tail] = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return core === '' ? s : `${lead}${l}${core}${r}${tail}`;
}

const FLAVORS = {
  slack: {
    text: slackEsc,
    code: (s) => `\`${slackEsc(s.replace(/[`\n]/g, ' '))}\``,
    bold: (s) => around(s, '*', '*'),
    italic: (s) => around(s, '_', '_'),
    strike: (s) => around(s, '~', '~'),
    underline: (s) => s,
    link: (s, url) => `<${url.replace(/[<>|]/g, encodeURIComponent)}|${s.replace(/\|/g, '¦')}>`,
    bare: (url) => `<${url.replace(/[<>|]/g, encodeURIComponent)}>`,
    fence: (source) => ({ open: '```', close: '```', body: slackEsc(source) }),
    bullet: '•',
  },
  discord: {
    text: discordEsc,
    code: (s) => codeSpan(s),
    bold: (s) => around(s, '**', '**'),
    italic: (s) => around(s, '*', '*'),
    strike: (s) => around(s, '~~', '~~'),
    underline: (s) => around(s, '__', '__'),
    link: (s, url) => `[${s}](<${url.replace(/[<> ]/g, encodeURIComponent)}>)`,
    bare: (url) => `<${url.replace(/[<> ]/g, encodeURIComponent)}>`,
    fence: (source, lang) => {
      const lines = fence(source, lang).split('\n');
      return { open: lines[0], close: lines.at(-1), body: lines.slice(1, -1).join('\n') };
    },
    bullet: '-',
  },
};

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');

function leaf(f, text, m) {
  if (text === '') return '';
  let out = m.code ? f.code(text) : f.text(text);
  for (const k of ['underline', 'strike', 'italic', 'bold']) if (m[k]) out = f[k](out);
  return m.href ? f.link(out, m.href) : out;
}

function inline(f, nodes, m = {}, depth = 0) {
  if (depth >= MAX_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return leaf(f, str(nodes), m);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(f, n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(f, asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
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
        else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
      }
      return leaf(f, text, own);
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'underline': return kids({ underline: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return leaf(f, str(n.value ?? n.text), { ...m, code: true });
    case 'link': return kids(m.href ? {} : { href: emailHref(str(n.href)) });
    case 'tag': return leaf(f, `#${str(n.name)}`, m);
    case 'hardBreak': case 'break': return '\n';
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : leaf(f, str(n.text ?? n.value), m);
  }
}

/* ── blocks: each gives a list of pieces, { text } or a fence { open, close, body } ── */

const prose = (text) => (text.trim() === '' ? [] : [{ text }]);
const quoted = (s) => s.split('\n').map((l) => `> ${l}`).join('\n');

function list(f, b, depth, ordered) {
  const pieces = [];
  let lines = [];
  let n = ordered && Number.isInteger(b.start) ? b.start : 1;
  const flush = () => (lines.length && pieces.push({ text: lines.join('\n') }), (lines = []));
  const walk = (items, level) => {
    for (const item of asList(items)) {
      const head = inline(f, isMap(item) ? bodyOf(item, 'list.items[]') : item).replace(/\n/g, ' ');
      const box = isMap(item) && typeof item.checked === 'boolean' ? (item.checked ? '☑ ' : '☐ ') : '';
      const mark = level === 0 && ordered ? `${n++}.` : f.bullet;
      lines.push(`${'    '.repeat(level)}${mark} ${box}${head}`);
      for (const kid of isMap(item) ? asList(item.children) : []) {
        if (!isMap(kid)) continue;
        if (LIST_TYPES.includes(str(kid.type)) && level + depth < MAX_DEPTH) walk(kid.items, level + 1);
        // Another block in an item (code, a table) stands after the lines so far, as its own piece.
        else flush(), pieces.push(...block(f, kid, depth + level + 1));
      }
    }
  };
  walk(b.items, 0);
  flush();
  return pieces;
}

function table(f, b) {
  const cells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
  const words = (c) => inlineText(isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
  let head = asList(fieldOf(b, 'head'));
  let rows = asList(b.rows);
  if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [cells(rows[0]), rows.slice(1)];
  const text = tableOut(head.map(words), rows.map((r) => cells(r).map(words)), false);
  return text === '' ? [] : [f.fence(text, '')];
}

function block(f, b, depth) {
  if (!isMap(b) || depth >= MAX_DEPTH) return [];
  const type = str(b.type);
  const words = () => inline(f, body(b));
  if (type === 'heading' || /^h[1-6]$/.test(type)) return prose(f.bold(words().replace(/\n/g, ' ')));
  if (LIST_TYPES.includes(type)) return list(f, b, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'quote': case 'blockquote': case 'pullquote': {
      const cite = nonblank(fieldOf(b, 'cite'));
      const text = [words(), cite && `— ${f.text(cite)}`].filter(Boolean).join('\n');
      return text.trim() === '' ? [] : [{ text: quoted(text) }];
    }
    case 'callout': {
      const head = f.bold(f.text(nonblank(b.title) || capitalize(/^\w+$/.test(str(b.tone)) ? str(b.tone) : 'info')));
      const text = words();
      const rest = isMap(b.slots) ? asList(b.slots.body).flatMap((k) => block(f, k, depth + 1)) : [];
      return [{ text: quoted(text.trim() ? `${head}\n${text}` : head) }, ...rest];
    }
    case 'code': {
      const source = codeSource(b).replace(/\n+$/, '');
      return source.trim() === '' ? [] : [f.fence(source, str(fieldOf(b, 'lang')))];
    }
    case 'divider': return [{ text: '———' }];
    case 'image': {
      const src = emailHref(str(b.src), /^https?:/i);
      return prose([f.text(nonblank(b.alt)), src && f.bare(src)].filter(Boolean).join(' '));
    }
    case 'figure': return [...block(f, b.child, depth + 1), ...prose(f.italic(f.text(nonblank(b.caption))))];
    case 'table': return table(f, b);
    default: return prose(words());
  }
}

/* ── messages ── */

/** `s` cut into parts of at most `max`, at the last line break, else space, before it; a surrogate pair is never split. */
function cut(s, max) {
  const parts = [];
  while (s.length > max) {
    let at = s.lastIndexOf('\n', max);
    if (at <= 0) at = s.lastIndexOf(' ', max);
    if (at <= 0) at = /[\ud800-\udbff]/.test(s[max - 1]) ? max - 1 : max;
    parts.push(s.slice(0, at));
    s = s.slice(at).replace(/^[\n ]/, '');
  }
  return s === '' ? parts : [...parts, s];
}

/** A piece as strings that each fit `max`: prose cut between lines or words, a fence cut between its lines and closed in each part. */
function fit(piece, max) {
  if (!piece.open) return cut(piece.text, max);
  const room = max - piece.open.length - piece.close.length - 2;
  const lines = piece.body.split('\n').flatMap((l) => (l.length > room ? cut(l, room) : [l]));
  const out = [];
  let run = [];
  for (const l of lines) {
    if (run.length && run.join('\n').length + 1 + l.length > room) out.push(run), (run = []);
    run.push(l);
  }
  out.push(run);
  return out.map((r) => `${piece.open}\n${r.join('\n')}\n${piece.close}`);
}

/**
 * A doc (an array of blocks, or `{ blocks }`) as chat messages for `flavor` 'slack' (mrkdwn, 4000
 * characters a message) or 'discord' (Markdown, 2000). Blocks are joined by a blank line and the
 * messages cut between them; a block too long for one message is cut between its lines.
 */
export function toChatMessages(doc, options) {
  const flavor = isMap(options) ? options.flavor : undefined;
  if (!Object.hasOwn(FLAVORS, flavor ?? '')) throw new TypeError("toChatMessages: flavor must be 'slack' or 'discord'");
  const f = FLAVORS[flavor];
  const max = CHAT_LIMITS[flavor];
  const list = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const messages = [];
  let now = '';
  for (const text of list.flatMap((b) => block(f, b, 0)).flatMap((p) => fit(p, max))) {
    if (now !== '' && now.length + 2 + text.length <= max) now += `\n\n${text}`;
    else (now !== '' && messages.push(now), (now = text));
  }
  if (now !== '') messages.push(now);
  return messages;
}
