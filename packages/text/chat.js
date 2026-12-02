// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages, in Slack's mrkdwn or Discord's Markdown.
// Headings become bold lines, tables aligned text in a code fence, images their alt and address.
// The text is split between blocks into messages under the platform's limit, never inside a fence.
// Inline content is read as the plain-text writer reads it, and a block with no form here is its
// plain text (toPlainText), so the word test (writers-keep-words.test.mjs) holds this writer to the
// same words.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { MAX_DEPTH, TOO_DEEP, asList, capitalize, isMap, nonblank, safeUrl, str } from './util.js';
import { body, codeSource, itemContent, LIST_TYPES } from './blocks-prose.js';
import { fieldOf } from './read-aliases.js';
import { emailHref } from './email-html.js';
import { codeValue, inlineText, leafValue, objectText, renderInline } from './inline.js';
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
// A backtick inside code, which would end it: a lookalike that is no letter, so the words either side stay two.
const TICK = '\uff40';

function leaf(f, text, m) {
  if (text === '') return '';
  let out = m.code ? `\`${f.raw(text.replace(/`/g, TICK))}\`` : f.esc(text);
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

const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/** Inline content in the flavor's marks, read as the plain-text writer reads it (inline.js flatten), to MAX_VALUE_DEPTH. */
function inline(f, nodes, m = {}, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return f.esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return leaf(f, str(nodes), m);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(f, n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(f, asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
  const linkTo = (href, words) => {
    if (m.href) return words();
    const url = emailHref(href);
    if (url !== null) return f.link(f.url(url), words({ href: url }));
    // An address a chat app does not link (a relative one, tel:) follows the words, as plain text writes it.
    const other = safeUrl(href);
    const said = words();
    return other === null || other.startsWith('#') ? said : `${said} (${f.esc(other)})`;
  };
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      let text = leafValue(n);
      const marks = asList(n.marks);
      // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
      for (let i = marks.length - 1; i >= 0; i--) {
        const mark = marks[i];
        const name = markName(mark);
        if (Object.hasOwn(MARKS, name)) own[MARKS[name]] = true;
        else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
        else if (name === 'blockref') text = `^${markAttr(mark, 'anchor')}`;
        else if (name === 'valueref') text = markAttr(mark, 'fallback');
      }
      const link = marks.find((mark) => markName(mark) === 'link');
      return link === undefined ? leaf(f, text, own) : linkTo(markAttr(link, 'href'), (extra = {}) => leaf(f, text, { ...own, ...extra }));
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return leaf(f, codeValue(n), { ...m, code: true });
    case 'link': return linkTo(str(n.href), (extra = {}) => kids(extra));
    case 'tag': return leaf(f, `#${str(n.name)}`, m);
    case 'wikilink': return leaf(f, (str(n.alias) || inlineText(n.children) || str(n.target)).trim(), m);
    case 'blockref': return leaf(f, `^${str(n.anchor)}`, m);
    case 'chip': return leaf(f, [str(n.text), str(n.note)].filter(Boolean).join(' — '), m);
    case 'valueref': return leaf(f, typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), m);
    case 'hardBreak': case 'break': return '\n';
    default: return asList(n.children).length || 'content' in n ? kids({}) : leaf(f, objectText(n), m);
  }
}

/* ── blocks: each is a string, or { fence, lines } for text that stays inside a code fence ── */

const plain = (v) => (typeof v === 'string' ? v : inlineText(v)).replace(/\s+/g, ' ').trim();
const quoted = (s) => s.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);
const fenced = (lang, lines) => `\`\`\`${lang}\n${lines.join('\n').replace(/```/g, TICK.repeat(3))}\n\`\`\``;
/** A block nested in a list item or callout, a fence written out in place. */
const nestedText = (k) => (typeof k === 'string' ? k : fenced(k.fence, k.lines));

function listOf(f, b, depth, ordered) {
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  return asList(b.items).map((item, i) => {
    const marker = ordered ? `${start + i}.` : f.bullet;
    const head = inline(f, itemContent(item)).trim();
    const kids = isMap(item) ? asList(item.children).map((c) => nestedText(block(f, c, depth + 1))).filter((k) => k !== '') : [];
    const nested = kids.map((k) => k.replace(/^/gm, '    ')).join('\n');
    return `${marker} ${head}${nested ? `\n${nested}` : ''}`;
  }).join('\n');
}

/** A table: the plain-text writer's aligned text, in a code fence. */
function table(f, b) {
  const text = toPlainText([b]);
  return text === '' ? '' : { fence: '', lines: f.raw(text).split('\n') };
}

/** A block with no form here: its plain text, escaped for the flavor. */
const plainText = (f, b) => f.esc(toPlainText([b]));

function block(f, b, depth = 0) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (HEADINGS.has(type)) {
    const text = renderInline(body(b), false, { oneLine: true });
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
      // An address a chat app does not show (a relative one) is written as plain text writes it.
      const other = src === null ? safeUrl(str(b.src).trim()) : null;
      const alt = plain(str(b.alt));
      return [f.esc(alt), src ? `<${f.url(src)}>` : other && `(${f.esc(other)})`].filter(Boolean).join(' ');
    }
    case 'figure': {
      const child = block(f, b.child, depth + 1);
      const caption = plain(str(b.caption));
      return [nestedText(child), caption && f.italic(f.esc(caption))].filter(Boolean).join('\n');
    }
    case 'table': return table(f, b);
    case 'paragraph': case 'ingress': case 'eyebrow': return inline(f, body(b)).trim();
    // Any other block (steps, tabs, columns, cards, a footnote, a stat, a chat) reads as its plain text.
    default: return plainText(f, b);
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
