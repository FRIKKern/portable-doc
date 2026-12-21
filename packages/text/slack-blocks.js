// SPDX-License-Identifier: Apache-2.0
// toSlackBlocks: a PortableDoc document as Slack Block Kit messages, for an app or bot to send.
// h1 and h2 are header blocks, dividers divider blocks, web images image blocks, a callout a
// context block (its tone's emoji, its title) over a section; everything else is section text in
// Slack's mrkdwn, with toChatMessages' escaping and link forms (chat.js SLACK). Each field is read
// as toConfluence reads it, and a block with no form of its own is its plain text, so the word
// test (writers-keep-words.test.mjs) holds this writer to the same words. Nothing is sent.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutTone } from './callout-tone.js';
import { fieldOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';
import { emailHref } from './email-html.js';
import { SLACK } from './chat.js';

/** Slack's caps: blocks in a message, characters in a section's text, a header's, an image's alt. */
export const SLACK_BLOCK_LIMITS = Object.freeze({ blocks: 50, section: 3000, header: 150, alt: 2000 });
const L = SLACK_BLOCK_LIMITS;
// A context block holds at most 10 elements; an image's address at most 3000 characters.
const CONTEXT_ELEMENTS = 10;
const URL_MAX = 3000;

const TONES = { info: 'ℹ️', neutral: '📝', peace: '🕊️', success: '✅', warning: '⚠️', danger: '⛔', loss: '🔻' };

// Each whitespace run holding a \n is one space, other runs kept: what /\s*\n\s*/g wrote, as its match
// always spans one whole run, but each run is read once, not once per space, so a long one stays linear.
const oneLine = (s) => s.replace(/\s+/g, (ws) => (ws.includes('\n') ? ' ' : ws)).trim();
// No backtick run can close a code span or fence early: each becomes a fullwidth grave accent, no letter.
const noTicks = (s) => s.replace(/`/g, '｀');
/** Lines in a code fence: Slack reads &, < and > as control characters there too. */
const fenced = (lines) => `\`\`\`\n${lines.map((l) => noTicks(SLACK.raw(l))).join('\n')}\n\`\`\``;
const indent = (s) => s.replace(/^/gm, '    ');
const join = (parts, sep = '\n') => parts.filter((p) => p !== '').join(sep);

/* ── inline: toConfluence's reading, in mrkdwn, or as plain text for a header ── */

/** A mark round the words, not the spaces either side, as toChatMessages writes it. */
function around(s, wrap) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return s.slice(0, lead) + wrap(core) + s.slice(lead + core.length);
}
const MRKDWN = {
  esc: SLACK.esc,
  code: (s) => `\`${noTicks(SLACK.raw(s))}\``,
  bold: (s) => around(s, SLACK.bold),
  italic: (s) => around(s, SLACK.italic),
  strike: (s) => around(s, SLACK.strike),
  link: (url, label) => SLACK.link(SLACK.url(url), label),
};
const same = (s) => s;
const PLAIN = { esc: same, code: same, bold: same, italic: same, strike: same, link: null };

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/** Linked words: a web or mail address as a mrkdwn link, any other the doc allows written after them. */
function href(f, url, label) {
  if (url === null || url.startsWith('#')) return label;
  const web = f.link && emailHref(url);
  if (web) return f.link(web, label);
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
      case 'bold': case 'strong': wraps.push('bold'); break;
      case 'italic': case 'em': wraps.push('italic'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('strike'); break;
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
  // Every mark round the words at once: each of * _ ~ ends its words in no space, so a later mark's
  // trim takes nothing off, and around read once is what around read per mark wrote. Per mark, each
  // trim read the whole of a text n marks long, a square on a long list of marks.
  if (f === MRKDWN) out = around(out, (core) => wraps.reduce((s, w) => SLACK[w](s), core));
  else for (const w of wraps) out = f[w](out);
  return url === undefined ? out : href(f, url, out);
}

/** Inline content, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(f, nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return f.esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return f.esc(str(nodes));
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(f, n, depth + 1, linked)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked) => inline(f, asList(n.children), depth + 1, inLink);
  switch (str(n.type)) {
    case 'text': return leaf(f, n, linked);
    case 'strong': case 'bold': return f.bold(kids());
    case 'em': case 'italic': return f.italic(kids());
    case 'strike': case 's': case 'strikethrough': return f.strike(kids());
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

/* ── a block as mrkdwn text: a top-level block's section, or a block inside a list item or callout ── */

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};

function list(b, c, ordered) {
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  const inner = { depth: c.depth + 1 };
  return join(asList(b.items).map((item, i) => {
    const mark = b.task === true ? (isMap(item) && item.checked === true ? '☑' : '☐') : ordered ? `${start + i}.` : SLACK.bullet;
    const kids = join(listChildren(item).map((k) => text(k, inner)));
    return join([`${mark} ${inline(MRKDWN, itemContent(item)).trim()}`, kids && indent(kids)]);
  }));
}

/** A callout's head (its tone's emoji, its title in bold) and the rest: its content and body. */
function calloutParts(b, c) {
  const title = oneLine(str(b.title));
  const head = join([TONES[calloutTone(b.tone)], title && SLACK.bold(SLACK.esc(title))], ' ');
  const inner = { depth: c.depth + 1 };
  const rest = join([inline(MRKDWN, body(b)).trim(), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => text(k, inner))], '\n\n');
  return { head, rest };
}

function quote(b, cite) {
  const t = join([inline(MRKDWN, body(b)).trim(), cite && `— ${SLACK.esc(cite)}`]);
  return t === '' ? '' : t.replace(/^/gm, '> ');
}

/**
 * `s` without its trailing line breaks, as `s.replace(/\n+$/, '')` gives it, by a walk back from the end:
 * that regex retries from each break of a long run in the middle of a source, a square on a hostile one.
 */
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

function code(b) {
  const source = dropTrailingBreaks(codeSource(b));
  return source.trim() === '' ? '' : fenced(source.split('\n'));
}

/** A table as aligned text in a fence; merged cells, drawn columns and keyed rows past the cell cap as plain text. */
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const rows = (head.length ? [head, ...cells] : cells).map((r) => Array.from({ length: n }, (_, j) => oneLine(inline(PLAIN, cellContent(r[j] ?? '')))));
  const widths = Array.from({ length: n }, (_, j) => rows.reduce((w, r) => Math.max(w, [...r[j]].length), 0));
  const line = (r) => r.map((cell, j) => cell + ' '.repeat(widths[j] - [...cell].length)).join('  ').trimEnd();
  const lines = rows.map(line);
  if (head.length) lines.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  return fenced(lines);
}

function imageText(b) {
  const src = str(b.src).trim();
  if (src === '') return '';
  // A path with no scheme is kept as written; a scheme only as a link would allow it.
  const url = safeUrl(src) ?? (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') ? null : src);
  const alt = SLACK.esc(oneLine(str(b.alt)));
  if (url === null) return alt;
  const web = emailHref(url, /^https?:/i);
  return join([alt, web ? `<${SLACK.url(web)}>` : `(${SLACK.esc(url)})`], ' ');
}

const footnotes = (b) => asList(b.notes).map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : '']).filter(([, t]) => t !== '').map(([i, t]) => `[${i}] ${SLACK.esc(t)}`);

// Another block: its plain text, escaped, each equation in it kept as its TeX in a code span.
const fallback = (b) => heldText(b, SLACK.esc, (tex) => MRKDWN.code(tex));

const TEXT = {
  heading: (b) => {
    const t = oneLine(inline(MRKDWN, body(b)));
    return t === '' ? '' : SLACK.bold(t);
  },
  paragraph: (b) => inline(MRKDWN, body(b)),
  blockquote: (b) => quote(b, nonblank(fieldOf(b, 'cite'))),
  pullquote: (b) => quote(b, ''),
  callout: (b, c) => {
    const { head, rest } = calloutParts(b, c);
    return join([head, rest]);
  },
  code,
  equation: (b) => (str(b.tex).trim() === '' ? '' : fenced(str(b.tex).trim().split('\n'))),
  image: imageText,
  figure: (b, c) => join([isMap(b.child) ? text(b.child, { depth: c.depth + 1 }) : '', oneLine(str(b.caption)) && SLACK.italic(SLACK.esc(oneLine(str(b.caption))))]),
  table,
  footnote: (b) => footnotes(b).join('\n'),
  divider: () => '──────────',
};
for (const t of ['h1', 'h2', 'h3']) TEXT[t] = TEXT.heading;
for (const t of ['ingress', 'eyebrow']) TEXT[t] = TEXT.paragraph;
TEXT.quote = TEXT.blockquote;
for (const t of LIST_TYPES) TEXT[t] = (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list');

function text(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return SLACK.esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(TEXT, type) ? TEXT[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

/* ── splitting text under a block's cap ── */

/** One line cut into pieces of at most `max`, at a space where there is one, never inside a surrogate pair. */
function cutLine(s, max) {
  const out = [];
  let at = 0;
  while (s.length - at > max) {
    let end = at + s.slice(at, at + max + 1).lastIndexOf(' ');
    if (end <= at) end = at + max - (/[\ud800-\udbff]/.test(s[at + max - 1]) ? 1 : 0);
    out.push(s.slice(at, end));
    at = s[end] === ' ' ? end + 1 : end;
  }
  return [...out, s.slice(at)];
}

// A fence's line: this writer opens and closes a fence with the same line, under any list indent.
const FENCE = /^ *```$/;

/**
 * `s` cut between lines into pieces of at most `max`. A fence is never cut inside: one that runs
 * over a cut is closed at the end of one piece and opened again at the start of the next.
 */
function splitText(s, max) {
  if (s.length <= max) return [s];
  const out = [];
  let lines = [];
  let size = -1; // the length of `lines` joined
  let open = null; // the fence line the lines so far sit inside
  const own = () => lines.length > (open === null ? 0 : 1);
  const flush = () => {
    out.push([...lines, ...(open === null ? [] : [open])].join('\n'));
    lines = [];
    size = -1;
  };
  const add = (line) => {
    lines.push(line);
    size += line.length + 1;
  };
  for (const raw of s.split('\n')) {
    const next = FENCE.test(raw) ? (open === null ? raw : null) : open;
    const room = max - (open === null ? 0 : 2 * (open.length + 1));
    for (const line of raw.length <= room ? [raw] : cutLine(raw, room)) {
      // Room is kept for the line that closes a fence the piece would end inside.
      if (own() && size + 1 + line.length + (next === null ? 0 : next.length + 1) > max) {
        flush();
        if (open !== null) add(open);
      }
      add(line);
    }
    open = next;
  }
  if (own()) flush();
  return out;
}

/* ── Block Kit ── */

const sections = (s) => (s.trim() === '' ? [] : splitText(s, L.section).filter((t) => t.trim() !== '').map((t) => ({ type: 'section', text: { type: 'mrkdwn', text: t } })));

function context(texts) {
  const parts = texts.filter((t) => t.trim() !== '').flatMap((t) => splitText(t, L.section));
  const out = [];
  for (let i = 0; i < parts.length; i += CONTEXT_ELEMENTS) out.push({ type: 'context', elements: parts.slice(i, i + CONTEXT_ELEMENTS).map((t) => ({ type: 'mrkdwn', text: t })) });
  return out;
}

function heading(b, c, fixed) {
  // A header is plain text: a link in it keeps its address after its words.
  const plain = oneLine(inline(PLAIN, body(b)));
  if (plain === '') return [];
  if (levelOf(b, fixed) <= 2 && plain.length <= L.header) return [{ type: 'header', text: { type: 'plain_text', text: plain, emoji: true } }];
  return sections(text(b, c));
}

function image(b, c) {
  const web = emailHref(str(b.src), /^https?:/i);
  if (!web || web.length > URL_MAX) return sections(text(b, c));
  const alt = oneLine(str(b.alt));
  const short = alt.length <= L.alt;
  // Slack wants an alt; one over its cap is cut there, and written whole as a section below.
  return [{ type: 'image', image_url: web, alt_text: (short ? alt : cutLine(alt, L.alt)[0]) || 'image' }, ...(short ? [] : sections(SLACK.esc(alt)))];
}

function blocksOf(b, c, notes) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return sections(text(b, c));
  const type = str(b.type);
  try {
    switch (type) {
      case 'heading': return heading(b, c);
      case 'h1': return heading(b, c, 1);
      case 'h2': return heading(b, c, 2);
      case 'h3': return heading(b, c, 3);
      case 'divider': return [{ type: 'divider' }];
      case 'image': return image(b, c);
      case 'figure': {
        const caption = oneLine(str(b.caption));
        return [...blocksOf(b.child, { depth: c.depth + 1 }, notes), ...context([caption && SLACK.italic(SLACK.esc(caption))])];
      }
      case 'callout': {
        const { head, rest } = calloutParts(b, c);
        return [...context([head]), ...sections(rest)];
      }
      case 'footnote':
        for (const note of footnotes(b)) notes.push(note);
        return [];
      default: return sections(text(b, c));
    }
  } catch {
    return [];
  }
}

/**
 * A doc (an array of blocks, or `{ blocks }`) as Slack Block Kit messages: `{ messages: [{ blocks }] }`,
 * each message at most 50 blocks, each section's text at most 3000 characters, each header 150.
 * h1 and h2 are header blocks, deeper headings bold text; paragraphs, lists, quotes, code (in a
 * fence) and tables (aligned text in a fence) are sections of mrkdwn; dividers are divider blocks;
 * an image with an http or https address is an image block with its alt; a callout is a context
 * block of its tone's emoji and title over a section; footnotes are a context block at the end.
 * Text is split between lines, never inside a fence. Any other block is its plain text.
 * `{ messages: [] }` for a doc with nothing to say.
 */
export function toSlackBlocks(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const notes = [];
  const blocks = [...all.flatMap((b) => blocksOf(b, { depth: 0 }, notes)), ...context(notes)];
  const messages = [];
  for (let i = 0; i < blocks.length; i += L.blocks) messages.push({ blocks: blocks.slice(i, i + L.blocks) });
  return { messages };
}
