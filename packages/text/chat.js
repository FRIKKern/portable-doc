// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages, in Slack's mrkdwn or Discord's Markdown.
// Headings become bold lines, tables aligned text in a code fence, images their alt and address.
// The text is split between blocks into messages under the platform's limit, never inside a fence.
// A block with no form here is its plain text (toPlainText), escaped, and inline nodes read as plain
// text reads them, so the word test (writers-keep-words.test.mjs) holds this writer to the same words.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { MAX_DEPTH, asList, capitalize, isMap, nonblank, safeUrl, str } from './util.js';
import { body, bodyOf, codeSource, LIST_TYPES } from './blocks-prose.js';
import { fieldOf } from './read-aliases.js';
import { emailHref } from './email-html.js';
import { codeValue, leafText, nodeText, objectText, renderInline, unwrap } from './inline.js';
import { toPlainText } from './index.js';

/** Each platform's message cap, in UTF-16 units (never fewer than its characters). */
export const CHAT_LIMITS = Object.freeze({ slack: 4000, discord: 2000 });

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

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const MARKS = { bold: 'bold', strong: 'bold', italic: 'italic', em: 'italic', strike: 'strike', s: 'strike', strikethrough: 'strike', code: 'code' };

function leaf(f, text, m) {
  if (text === '') return '';
  // A backtick in code is a reversed prime, no letter, so the words either side stay apart.
  let out = m.code ? `\`${f.raw(text.replace(/`/g, '‵'))}\`` : f.esc(text);
  // A mark wraps the words, not the spaces round them, so Slack and Discord both read it.
  const [, lead, core, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(out);
  out = core;
  if (core !== '') {
    if (m.strike) out = f.strike(out);
    if (m.italic) out = f.italic(out);
    if (m.bold) out = f.bold(out);
  }
  return lead + out + tail;
}

function inline(f, nodes, m = {}, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return leaf(f, str(nodes), m);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(f, n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(f, asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
  const linkTo = (href, words) => {
    if (m.href) return words();
    const url = emailHref(href);
    if (url !== null) return f.link(f.url(url), words({ href: url }));
    // An address a chat does not link (relative, tel:) follows its words, as plain text writes it.
    const shown = safeUrl(href);
    const said = words(shown === null ? {} : { href: shown });
    return shown === null || shown.startsWith('#') || said.trim() === f.esc(shown) ? said : `${said} (${f.esc(shown)})`;
  };
  const nodeWords = nodeText(n);
  if (nodeWords !== null) return leaf(f, nodeWords, m);
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      const text = leafText(n);
      // Only the first link mark links, as plain text and the HTML renderer read it.
      const link = asList(n.marks).find((mark) => markName(mark) === 'link');
      const href = link === undefined ? null : markAttr(link, 'href');
      for (const mark of asList(n.marks)) {
        const name = markName(mark);
        if (Object.hasOwn(MARKS, name)) own[MARKS[name]] = true;
      }
      return href === null ? leaf(f, text, own) : linkTo(href, (extra = {}) => leaf(f, text, { ...own, ...extra }));
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return leaf(f, codeValue(n), { ...m, code: true });
    case 'link': return linkTo(str(n.href), (extra = {}) => kids(extra));
    case 'tag': return leaf(f, `#${str(n.name)}`, m);
    case 'hardBreak': case 'break': return '\n';
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : leaf(f, objectText(n), m);
  }
}

/* ── blocks: each is a string, or { fence, lines } for text that stays inside a code fence ── */

const plain = (v) => (typeof v === 'string' ? v : renderInline(v, false, { oneLine: true })).replace(/\s+/g, ' ').trim();
/** A block's plain text, escaped for the flavour. */
const asText = (f, b) => f.esc(toPlainText([b]));
const quoted = (s) => s.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);
const fenced = (lang, lines) => `\`\`\`${lang}\n${lines.join('\n').replace(/```/g, '‵‵‵')}\n\`\`\``;
/** A block nested in a list item or callout, a fence written out in place. */
const nestedText = (k) => (typeof k === 'string' ? k : fenced(k.fence, k.lines));

function listOf(f, b, depth, ordered) {
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  return asList(b.items).map((item, i) => {
    const marker = ordered ? `${start + i}.` : f.bullet;
    const head = inline(f, isMap(item) ? bodyOf(item, 'list.items[]') : item).trim();
    const kids = isMap(item) ? asList(item.children).map((c) => nestedText(block(f, c, depth + 1))).filter((k) => k !== '') : [];
    const nested = kids.map((k) => k.replace(/^/gm, '    ')).join('\n');
    return `${marker} ${head}${nested ? `\n${nested}` : ''}`;
  }).join('\n');
}

function table(f, b) {
  // Columns build the head and key the rows, and cols type the cells: the plain-text writer reads those.
  if (asList(b.columns).length || asList(b.cols).length) return asText(f, b);
  const cells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
  const text = (c) => plain(isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
  const rows = [asList(fieldOf(b, 'head')), ...asList(b.rows).map(cells)].filter((r) => r.length).map((r) => r.map(text));
  if (!rows.length) return '';
  const widths = [];
  for (const r of rows) r.forEach((c, i) => { widths[i] = Math.max(widths[i] ?? 0, [...c].length); });
  const line = (r) => r.map((c, i) => c + ' '.repeat(widths[i] - [...c].length)).join('  ').trimEnd();
  const lines = rows.map((r) => f.raw(line(r)));
  if (asList(fieldOf(b, 'head')).length) lines.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  return { fence: '', lines };
}

function block(f, b, depth = 0) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (HEADINGS.has(type)) {
    const text = plain(body(b));
    return text === '' ? '' : f.bold(f.esc(text));
  }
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
    case 'divider': return '──────────';
    case 'image': {
      const src = emailHref(str(b.src), /^https?:/i);
      const alt = plain(str(b.alt));
      // An address a chat does not link (relative, tel:) is written as text, as plain text writes it.
      const shown = src === null ? safeUrl(str(b.src).trim()) : null;
      return [f.esc(alt), src && `<${f.url(src)}>`, shown && shown !== alt && `(${f.esc(shown)})`].filter(Boolean).join(' ');
    }
    case 'figure': {
      const child = block(f, b.child, depth + 1);
      const caption = plain(str(b.caption));
      return typeof child !== 'string' ? child : [child, caption && f.italic(f.esc(caption))].filter(Boolean).join('\n');
    }
    case 'table': return table(f, b);
    case 'paragraph': case 'eyebrow': case 'ingress': return inline(f, body(b)).trim();
    // Any other block (steps, tabs, columns, cards, a footnote, a stat, a chat, an unknown kind) is its plain text.
    default: return asText(f, b);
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
    // One line break or space at the cut goes; sliced, so a long text is not copied at every cut.
    s = s.slice(s[at] === '\n' || s[at] === ' ' ? at + 1 : at);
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
