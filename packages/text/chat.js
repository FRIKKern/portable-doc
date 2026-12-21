// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages, in Slack's mrkdwn or Discord's Markdown.
// Headings become bold lines, tables and heatmaps aligned text in a code fence, images their alt and address,
// a terminal its title, its code in a fence and its footer.
// Any other block (a diagram, a stat, tabs, steps, a footnote) is its words as the plain-text
// writer (toPlainText) writes them, escaped, so the word test (writers-keep-words.test.mjs) holds
// these messages to the same words.
// The text is split between blocks into messages under the platform's limit, never inside a fence.

import { MAX_DEPTH, asList, isMap, nonblank, str, tableOut } from './util.js';
import { body, bodyOf, codeSource, LIST_TYPES } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf, readField } from './read-aliases.js';
import { emailHref } from './email-html.js';
import { codeValue, inlineText, leafValue } from './inline.js';
import { texText } from './tex-text.js';
import { toPlainText } from './index.js';
import { docLang } from './route-stats.js';
import { HEAT_TURNED, heatmapTable } from './blocks-data.js';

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
    discord: true,
  },
};

/** Slack's mrkdwn forms (escaping, links, marks), which toSlackBlocks writes its text in too. */
export const SLACK = FLAVORS.slack;

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const MARKS = { bold: 'bold', strong: 'bold', italic: 'italic', em: 'italic', strike: 'strike', s: 'strike', strikethrough: 'strike', code: 'code' };

function leaf(f, text, m) {
  if (text === '') return '';
  let out = m.code ? `\`${f.raw(text.replace(/`/g, 'ʼ'))}\`` : f.esc(text);
  // A mark wraps the words, not the spaces round them, so Slack and Discord both read it.
  // trim's white space is \s's, so this is /^(\s*)([\s\S]*?)(\s*)$/ read once, not once per space of a run.
  const core = out.trim();
  const lead = out.slice(0, out.length - out.trimStart().length);
  const tail = core === '' ? '' : out.slice(lead.length + core.length);
  out = core;
  if (core !== '') {
    if (m.strike) out = f.strike(out);
    if (m.italic) out = f.italic(out);
    if (m.bold) out = f.bold(out);
  }
  return lead + out + tail;
}

function inline(f, nodes, m = {}, depth = 0) {
  if (depth >= MAX_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return leaf(f, str(nodes), m);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(f, n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(f, asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
  const linkTo = (href, words) => {
    const url = m.href ? null : emailHref(href);
    return url === null ? words() : f.link(f.url(url), words({ href: url }));
  };
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      let text = leafValue(n);
      let href = null;
      for (const mark of asList(n.marks)) {
        const name = markName(mark);
        if (Object.hasOwn(MARKS, name)) own[MARKS[name]] = true;
        else if (name === 'link' && !href) href = markAttr(mark, 'href');
        else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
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
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : leaf(f, str(n.text ?? n.value), m);
  }
}

/* ── blocks: each is a string, or { fence, lines } for text that stays inside a code fence ── */

const plain = (v) => (typeof v === 'string' ? v : inlineText(v)).replace(/\s+/g, ' ').trim();
const quoted = (s) => s.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);
const fenced = (lang, lines) => `\`\`\`${lang}\n${lines.join('\n').replace(/```/g, 'ʼʼʼ')}\n\`\`\``;
/** The blocks whose body is their words, written with their marks and links. */
const PROSE = new Set(['paragraph', 'ingress']);
/** A block chat has no form for: its plain text, escaped, with no line that would open a fence. */
const asText = (f, b) => f.esc(toPlainText({ meta: { lang: f.lang }, blocks: [b] }).trim()).replace(/```/g, 'ʼʼʼ');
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
  const cells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
  const text = (c) => plain(isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
  let head = asList(fieldOf(b, 'head'));
  let rest = asList(b.rows);
  // With no head, a table's columns are its head, and a keyed column's cells sit under its key.
  const read = readField(b, 'columns');
  const columns = read.name === 'columns' ? asList(read.value) : [];
  if (!head.length && columns.length && columns.every(isMap)) {
    head = columns.map((c) => itemOf(c, 'table.columns[]', 'text') ?? str(c.key));
    if (columns.every((c) => typeof c.key === 'string' && c.key !== '')) rest = rest.map((r) => (isMap(r) ? columns.map((c) => r[c.key] ?? '') : r));
  }
  const rows = [head, ...rest.map(cells)].filter((r) => r.length).map((r) => r.map(text));
  if (!rows.length) return '';
  const widths = [];
  for (const r of rows) r.forEach((c, i) => { widths[i] = Math.max(widths[i] ?? 0, [...c].length); });
  const line = (r) => r.map((c, i) => c + ' '.repeat(widths[i] - [...c].length)).join('  ').trimEnd();
  const lines = rows.map((r) => f.raw(line(r)));
  if (head.length) lines.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  return { fence: '', lines };
}

/** `s` without the line breaks it ends in: /\n+$/ removed, without a scan per break of a run inside it. */
function dropEndBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

function block(f, b, depth = 0) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (HEADINGS.has(type)) {
    // Its words bold on one line, its links kept as links.
    // A white-space run holding a line break is one space, as /\s*\n\s*/g, without a scan per space of the run.
    return inline(f, body(b), { bold: true }).replace(/\s+/g, (run) => (run.includes('\n') ? ' ' : run)).trim();
  }
  if (LIST_TYPES.includes(type)) return listOf(f, b, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'code': {
      const source = dropEndBreaks(codeSource(b));
      return source.trim() === '' ? '' : { fence: f.discord ? str(fieldOf(b, 'lang')).replace(/\W/g, '').slice(0, 30) : '', lines: f.raw(source).split('\n') };
    }
    case 'quote': case 'blockquote': case 'pullquote': {
      const text = inline(f, body(b)).trim();
      const cite = nonblank(fieldOf(b, 'cite'));
      return text === '' && cite === '' ? '' : quoted(text + (cite ? `\n— ${f.esc(cite)}` : ''));
    }
    case 'callout': {
      const head = f.bold(f.esc(calloutLabel(b)));
      const rest = [inline(f, body(b)).trim(), ...asList(isMap(b.slots) ? b.slots.body : []).map((c) => nestedText(block(f, c, depth + 1)))];
      return quoted([head, ...rest.filter((k) => k !== '')].join('\n'));
    }
    // Chat has no math: an equation reads as plain text writes it (E = mc²), on its own line.
    case 'equation': return str(b.tex).trim() === '' ? '' : f.esc(texText(str(b.tex).trim()));
    case 'divider': return '──────────';
    case 'image': {
      const src = emailHref(str(b.src), /^https?:/i);
      const alt = plain(str(b.alt));
      return [f.esc(alt), src && `<${f.url(src)}>`].filter(Boolean).join(' ');
    }
    case 'figure': {
      const child = block(f, b.child, depth + 1);
      const caption = plain(str(b.caption));
      return typeof child !== 'string' ? child : [child, caption && f.italic(f.esc(caption))].filter(Boolean).join('\n');
    }
    case 'table': return table(f, b);
    // An action (a button) as a link of its label, as Slack and Discord write links; its label alone when its address is not http, https or mailto.
    case 'action': {
      const label = plain(str(b.label));
      const url = emailHref(str(b.href));
      return url === null || label === '' ? f.esc(label) : f.link(f.url(url), f.esc(label));
    }
    // Columns one after the other, each block written as it is alone, so a card's action stays a link.
    case 'columns': return asList(b.columns).flatMap((col) => asList(col)).map((c) => nestedText(block(f, c, depth + 1))).filter((k) => k !== '').join('\n\n');
    // A card as plain text writes it, but each action in it a link, as it is written alone.
    case 'card': {
      const slots = isMap(b.slots) ? b.slots : {};
      const acts = asList(slots.action).map((c) => nestedText(block(f, c, depth + 1)));
      return [asText(f, { ...b, slots: { ...slots, action: [] } }), ...acts].filter((k) => k !== '').join('\n\n');
    }
    case 'heatmap': {
      // Its numbers as an aligned grid in a fence, a wide character two columns (heatmapTable, tableOut).
      const t = heatmapTable(b);
      if (!t) return asText(f, b);
      const lines = tableOut(t.head, t.body, false).split('\n').map(f.raw);
      return { fence: '', lines: t.turned ? [HEAT_TURNED, '', ...lines] : lines };
    }
    // A kicker as an italic line above the heading it introduces.
    case 'eyebrow': {
      const text = inline(f, body(b)).trim();
      return text === '' ? '' : f.italic(text);
    }
    // Any other block as plain text writes it: a badge as "[label: tone]" and its title.
    default: return PROSE.has(type) ? inline(f, body(b)).trim() : asText(f, b);
  }
}

/**
 * A terminal at the top of a doc, as the blocks it posts in its place: its title in bold, its
 * children (a code block a fence, so its commands and output stay apart and copyable), its footer.
 */
function terminal(f, b) {
  const live = b.live === true || b.live === 'true' || b.live === 'live';
  const line = (s) => f.esc(plain(s)).replace(/```/g, 'ʼʼʼ');
  const title = line([str(b.title), live ? '(live)' : ''].filter(Boolean).join(' '));
  return [title && f.bold(title), ...asList(fieldOf(b, 'children')).map((c) => block(f, c, 1)), line(str(b.footer))];
}

/* ── splitting ── */

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The last place at most `max` units into `s` where one character a reader sees ends (an emoji
 * with its skin tone or ZWJ family, a letter with its accent), else 0: one character longer than `max`. */
function clusterEnd(s, max) {
  let at = 0;
  for (const { index } of graphemes.segment(s)) {
    if (index > max) break;
    at = index;
  }
  return at;
}

/** `s` cut into pieces of at most `max` units, at a line break, else a space, else between two
 * characters a reader sees, never inside one (nor inside a surrogate pair). */
function cut(s, max) {
  const out = [];
  while (s.length > max) {
    let at = s.lastIndexOf('\n', max);
    if (at <= 0) at = s.lastIndexOf(' ', max);
    if (at <= 0) at = clusterEnd(s, max);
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
  let size = 0; // lines.join('\n').length, kept as lines grow, so no line joins the piece again
  const own = () => lines.length > (open ? 1 : 0);
  const add = (line) => {
    size += (lines.length ? 1 : 0) + line.length;
    lines.push(line);
  };
  for (const raw of s.split('\n')) {
    const m = FENCE.exec(raw);
    const next = !m ? open : open ? null : { start: raw, end: `${m[1]}\`\`\``, prefix: m[1] };
    const pad = open ? open.prefix : '';
    const room = max - (open ? open.start.length + open.end.length + 2 : 0) - pad.length;
    const parts = raw.length <= room + pad.length ? [raw] : cut(raw.slice(pad.length), room).map((c) => pad + c);
    for (const line of parts) {
      // [...lines, line, next's closing line].join('\n').length, from the length kept.
      if (own() && size + 1 + line.length + (next ? 1 + next.end.length : 0) > max) {
        out.push([...lines, ...(open ? [open.end] : [])].join('\n'));
        lines = [];
        size = 0;
        if (open) add(open.start);
      }
      add(line);
    }
    open = next;
  }
  if (own()) out.push([...lines, ...(open ? [open.end] : [])].join('\n'));
  return out;
}

/** A block as one or more pieces each within `max`; a fenced block is cut between lines into whole fences. */
function pieces(b, max) {
  if (typeof b === 'string') {
    if (b.length <= max) return [b];
    if (b.split('\n').some((l) => FENCE.test(l))) return cutNested(b, max);
    // A quote or callout cut over messages stays one in each: a piece that starts inside a line gets its > back.
    const inQuote = (s) => /^>( |$)/.test(s);
    const quote = b.split('\n').every(inQuote);
    return cut(b, quote ? max - 2 : max).map((p) => (quote && !inQuote(p) ? `> ${p}` : p));
  }
  const room = max - fenced(b.fence, ['']).length;
  const out = [];
  let lines = [];
  // A fence is its lines joined and its own `max - room` units (a ``` written ʼʼʼ keeps its length), so the
  // piece's length is kept as lines are added, not found by joining every line of it again for each one.
  let size = 0;
  for (const line of b.lines.flatMap((l) => (l.length <= room ? [l] : cut(l, room)))) {
    if (lines.length && size + 1 + line.length > room) {
      out.push(fenced(b.fence, lines));
      lines = [];
      size = 0;
    }
    size += (lines.length ? 1 : 0) + line.length;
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
  // lang: the doc's, for the numbers a block written as plain text shows (a route's stats).
  const f = { ...FLAVORS[flavor], lang: docLang(doc) };
  const max = CHAT_LIMITS[flavor];
  const list = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const messages = [];
  let now = '';
  for (const b of list) {
    for (const rendered of isMap(b) && b.type === 'terminal' ? terminal(f, b) : [block(f, b)]) {
      if (rendered === '') continue;
      for (const piece of pieces(rendered, max)) {
        if (now !== '' && now.length + 2 + piece.length > max) {
          messages.push(now);
          now = '';
        }
        now = now === '' ? piece : `${now}\n\n${piece}`;
      }
    }
  }
  return now === '' ? messages : [...messages, now];
}
