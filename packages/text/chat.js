// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages, in Slack's mrkdwn or Discord's Markdown.
// Headings become bold lines, tables aligned text in a code fence, images their alt and address.
// The text is split between blocks into messages under the platform's limit, never inside a fence.
// Each field is read as toSlackBlocks reads it, and a block with no form of its own (steps, tabs,
// a footnote, a stat) is its plain text, escaped, so the word test holds both flavours to the same words.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { MAX_DEPTH, TOO_DEEP, asList, capitalize, isMap, nonblank, safeUrl, str } from './util.js';
import { body, codeSource, LIST_TYPES } from './blocks-prose.js';
import { fieldOf } from './read-aliases.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';
import { emailHref } from './email-html.js';
import { codeValue, inlineText, leafValue, objectText } from './inline.js';
import { texText } from './tex-text.js';

/** Each platform's message cap, in UTF-16 units (never fewer than its characters). */
export const CHAT_LIMITS = Object.freeze({ slack: 4000, discord: 2000 });

// No backtick run can close a code span or fence early: each becomes a fullwidth grave accent, no letter.
const noTicks = (s) => s.replace(/`/g, '｀');
const same = (s) => s;

const FLAVORS = {
  slack: {
    bold: (s) => `*${s}*`, italic: (s) => `_${s}_`, strike: (s) => `~${s}~`,
    link: (url, words) => (words === '' || words === url ? `<${url}>` : `<${url}|${words}>`),
    esc: (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    url: (u) => u.replace(/[|<>\s]/g, encodeURIComponent),
    // Slack reads &, < and > as control characters everywhere, in code too.
    raw: (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    bullet: '•',
  },
  discord: {
    bold: (s) => `**${s}**`, italic: (s) => `*${s}*`, strike: (s) => `~~${s}~~`,
    link: (url, words) => (words === '' || words === url ? `<${url}>` : `[${words}](<${url}>)`),
    // @everyone and @here ping a whole server in plain text; a zero-width space keeps them words.
    esc: (s) => s.replace(/[\\*_~`|[\]<>]/g, '\\$&').replace(/@(everyone|here)\b/g, '@\u200b$1'),
    url: (u) => u.replace(/[<>\s]/g, encodeURIComponent),
    raw: (s) => s,
    bullet: '-',
  },
};
for (const f of Object.values(FLAVORS)) f.code = (s) => `\`${noTicks(f.raw(s))}\``;
// The words of a table cell, which sits in a code fence: no marks, a link's address after its words.
const PLAIN = { bold: same, italic: same, strike: same, link: null, esc: same, url: same, raw: same, code: same };

/** Slack's mrkdwn forms (escaping, links, marks), which toSlackBlocks writes its text in too. */
export const SLACK = FLAVORS.slack;

/* ── inline: each field read as toSlackBlocks reads it, so a chat message keeps the same words ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/** A mark round the words, not the spaces either side, so Slack and Discord both read it. */
function around(s, wrap) {
  const core = s.trim();
  if (core === '' || wrap === same) return s;
  const lead = s.length - s.trimStart().length;
  return s.slice(0, lead) + wrap(core) + s.slice(lead + core.length);
}

/** Linked words: a web or mail address as the platform's link, any other the doc allows written after them. */
function href(f, url, label) {
  if (url === null || url.startsWith('#')) return label;
  const web = f.link && emailHref(url);
  if (web) return f.link(f.url(web), label);
  return label.trim() === '' ? f.esc(url) : `${label} (${f.esc(url)})`;
}

function leaf(f, n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push(f.bold); break;
      case 'italic': case 'em': wraps.push(f.italic); break;
      case 'strike': case 's': case 'strikethrough': wraps.push(f.strike); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) url = safeUrl(markAttr(m, 'href')); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = code ? f.code(text) : f.esc(text);
  for (const w of wraps) out = around(out, w);
  return url === undefined ? out : href(f, url, out);
}

function inline(f, nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return f.esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return f.esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(f, n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(f, asList(n.children).length ? n.children : asList(n.content), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(f, n, linked);
    case 'strong': case 'bold': return around(kids(), f.bold);
    case 'em': case 'italic': return around(kids(), f.italic);
    case 'strike': case 's': case 'strikethrough': return around(kids(), f.strike);
    case 'underline': return kids();
    case 'code': return f.code(codeValue(n));
    case 'link': return linked ? kids() : href(f, safeUrl(str(n.href)), kids(true));
    case 'hardBreak': case 'break': return '\n';
    case 'wikilink': return f.esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return f.esc(`^${str(n.anchor)}`);
    case 'tag': return f.esc(`#${str(n.name)}`);
    case 'chip': return f.esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return f.esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: return asList(n.children).length || 'content' in n ? kids() : f.esc(objectText(n));
  }
}

/* ── blocks: each is a string, or { fence, lines } for text that stays inside a code fence ── */

const plain = (v) => (typeof v === 'string' ? v : inlineText(v)).replace(/\s+/g, ' ').trim();
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const quoted = (s) => s.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);
const PARAGRAPHS = new Set(['paragraph', 'ingress', 'eyebrow']);
const fenced = (lang, lines) => `\`\`\`${lang}\n${lines.join('\n').replace(/```/g, '｀｀｀')}\n\`\`\``;
/** A block nested in a list item or callout, a fence written out in place. */
const nestedText = (k) => (typeof k === 'string' ? k : fenced(k.fence, k.lines));

function listOf(f, b, depth, ordered) {
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  return asList(b.items).map((item, i) => {
    const marker = b.task === true ? (isMap(item) && item.checked === true ? '☑' : '☐') : ordered ? `${start + i}.` : f.bullet;
    const head = inline(f, itemContent(item)).trim();
    const kids = listChildren(item).map((c) => nestedText(block(f, c, depth + 1))).filter((k) => k !== '');
    const nested = kids.map((k) => k.replace(/^/gm, '    ')).join('\n');
    return `${marker} ${head}${nested ? `\n${nested}` : ''}`;
  }).join('\n');
}

/** A table as aligned text in a fence; keyed rows, merged cells and drawn columns as their plain text. */
function table(f, b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(f, b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = (head.length ? [head, ...cells] : cells).map((r) => Array.from({ length: n }, (_, j) => oneLine(inline(PLAIN, cellContent(r[j] ?? '')))));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, [...r[j]].length), 0));
  const line = (r) => r.map((c, j) => c + ' '.repeat(widths[j] - [...c].length)).join('  ').trimEnd();
  const lines = rows.map((r) => f.raw(line(r)));
  if (head.length) lines.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  return { fence: '', lines };
}

function image(f, b) {
  const src = str(b.src).trim();
  const alt = f.esc(plain(str(b.alt)));
  // A path with no scheme is kept as written; a scheme only as a link would allow it.
  const url = src === '' ? null : safeUrl(src) ?? (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') ? null : src);
  const web = url && emailHref(url, /^https?:/i);
  return [alt, web ? `<${f.url(web)}>` : url && `(${f.esc(url)})`].filter(Boolean).join(' ');
}

// Another block (steps, tabs, columns, cards, a footnote, a stat): its plain text, escaped, each equation in it as its TeX in a code span.
function fallback(f, b) {
  try {
    return heldText(b, f.esc, (tex) => f.code(tex)).trim();
  } catch {
    return '';
  }
}

function block(f, b, depth = 0) {
  if (!isMap(b)) return '';
  if (depth >= MAX_DEPTH) return f.esc(TOO_DEEP);
  const type = str(b.type);
  if (HEADINGS.has(type)) {
    const text = oneLine(inline(f, body(b)));
    return text === '' ? '' : f.bold(text);
  }
  if (PARAGRAPHS.has(type)) return inline(f, body(b)).trim();
  if (LIST_TYPES.includes(type)) return listOf(f, b, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'code': {
      const source = codeSource(b).replace(/\n+$/, '');
      return source.trim() === '' ? '' : { fence: f === FLAVORS.discord ? str(fieldOf(b, 'lang')).replace(/\W/g, '').slice(0, 30) : '', lines: f.raw(source).split('\n') };
    }
    case 'quote': case 'blockquote': case 'pullquote': {
      const text = inline(f, body(b)).trim();
      const cite = nonblank(fieldOf(b, 'cite'));
      return text === '' && cite === '' ? '' : quoted(text + (cite ? `\n— ${f.esc(cite)}` : ''));
    }
    case 'callout': {
      const head = f.bold(f.esc(nonblank(b.title) || capitalize(/^\w+$/.test(str(b.tone)) ? str(b.tone) : 'note')));
      const rest = [inline(f, body(b)).trim(), ...asList(isMap(b.slots) ? b.slots.body : []).map((c) => nestedText(block(f, c, depth + 1)))];
      return quoted([head, ...rest.filter((k) => k !== '')].join('\n'));
    }
    // Chat has no math: an equation reads as plain text writes it (E = mc²), on its own line.
    case 'equation': return str(b.tex).trim() === '' ? '' : f.esc(texText(str(b.tex).trim()));
    case 'divider': return '──────────';
    case 'image': return image(f, b);
    case 'figure': {
      const child = block(f, b.child, depth + 1);
      const caption = plain(str(b.caption));
      return typeof child !== 'string' ? child : [child, caption && f.italic(f.esc(caption))].filter(Boolean).join('\n');
    }
    case 'table': return table(f, b);
    default: return fallback(f, b);
  }
}

/* ── splitting ── */

/** `s` cut into pieces of at most `max` units, at a line break, else a space, never inside a surrogate pair. */
function cut(s, max) {
  const out = [];
  while (s.length > max) {
    let at = s.lastIndexOf('\n', max);
    if (at <= 0) at = s.lastIndexOf(' ', max);
    if (at <= 0) at = /[\ud800-\udbff]/.test(s[max - 1]) ? max - 1 : max;
    out.push(s.slice(0, at));
    s = s.slice(at).replace(/^[\n ]/, '');
  }
  return [...out, s];
}

/** A fence's opening or closing line, under any list indent or quote marks of the block it sits in. */
const FENCE = /^((?:> |    )*)```(\w*)$/;

/**
 * `s` cut between lines into pieces of at most `max`; a fence nested in a list item or callout that
 * runs over a cut is closed at the end of one piece and reopened at the start of the next.
 */
function cutNested(s, max) {
  const out = [];
  let lines = [];
  let open = null; // the fence `lines` ends inside: its opening line, closing line and prefix
  const own = () => lines.length > (open ? 1 : 0);
  for (const raw of s.split('\n')) {
    const m = FENCE.exec(raw);
    const next = !m ? open : open ? null : { start: raw, end: `${m[1]}\`\`\``, prefix: m[1] };
    const pad = open ? open.prefix : '';
    const room = max - (open ? open.start.length + open.end.length + 2 : 0) - pad.length;
    const parts = raw.length <= room + pad.length ? [raw] : cut(raw.slice(pad.length), room).map((c) => pad + c);
    for (const line of parts) {
      if (own() && [...lines, line, ...(next ? [next.end] : [])].join('\n').length > max) {
        out.push([...lines, ...(open ? [open.end] : [])].join('\n'));
        lines = open ? [open.start] : [];
      }
      lines.push(line);
    }
    open = next;
  }
  if (own()) out.push([...lines, ...(open ? [open.end] : [])].join('\n'));
  return out;
}

/** A block as one or more pieces each within `max`; a fenced block is cut between lines into whole fences. */
function pieces(b, max) {
  if (typeof b === 'string') return b.length <= max ? [b] : b.split('\n').some((l) => FENCE.test(l)) ? cutNested(b, max) : cut(b, max);
  const room = max - fenced(b.fence, ['']).length;
  const out = [];
  let lines = [];
  for (const line of b.lines.flatMap((l) => (l.length <= room ? [l] : cut(l, room)))) {
    if (lines.length && fenced(b.fence, [...lines, line]).length > max) {
      out.push(fenced(b.fence, lines));
      lines = [];
    }
    lines.push(line);
  }
  return [...out, fenced(b.fence, lines)];
}

/**
 * A doc (an array of blocks, or `{ blocks }`) as chat messages for `flavor` 'slack' (mrkdwn) or
 * 'discord' (Markdown), each under the platform's limit (Slack 4000, Discord 2000). Blocks are
 * kept whole in a message where they fit; a code fence is never cut, only closed and reopened.
 * [] for a doc with nothing to say. Throws a TypeError for any other flavor.
 */
export function toChatMessages(doc, options) {
  const flavor = isMap(options) ? options.flavor : undefined;
  if (!Object.hasOwn(CHAT_LIMITS, flavor)) throw new TypeError("toChatMessages: flavor must be 'slack' or 'discord'");
  const f = FLAVORS[flavor];
  const max = CHAT_LIMITS[flavor];
  const list = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const messages = [];
  let now = '';
  for (const b of list) {
    const rendered = block(f, b);
    if (rendered === '') continue;
    for (const piece of pieces(rendered, max)) {
      if (now !== '' && now.length + 2 + piece.length > max) {
        messages.push(now);
        now = '';
      }
      now = now === '' ? piece : `${now}\n\n${piece}`;
    }
  }
  return now === '' ? messages : [...messages, now];
}
