// SPDX-License-Identifier: Apache-2.0
// toChatMessages: a PortableDoc document as chat messages. Slack reads its own mrkdwn (*bold*,
// _italic_, ~strike~, <url|words>; no headings, no tables); Discord reads Markdown but no
// tables, and caps a message at 2000 characters. A heading is a bold line in both. Each
// top-level block is one piece; pieces join into messages under the platform's limit, and a
// piece too long for one is cut between lines, a code fence closed before the cut and opened after.

import { MAX_DEPTH, asList, escInline, fence, isMap, safeUrl, str } from './util.js';
import { LIST_TYPES, body, bodyOf, codeSource } from './blocks-prose.js';
import { inlineLeaves, inlineText } from './inline.js';
import { fieldOf } from './read-aliases.js';

/** The longest message each platform takes, in characters. */
export const CHAT_LIMITS = Object.freeze({ slack: 4000, discord: 2000 });

const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);
const QUOTES = new Set(['quote', 'blockquote', 'pullquote']);
const ORDERED = new Set(['ordered-list', 'numbered_list']);
// A GFM table's rule line, as tableOut writes it: neither chat reads a table.
const TABLE_RULE = /^\| ---:?(?: \| ---:?)* \|$/m;

/** Slack's three escapes; every other character is as written. */
const esc = (s) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const WRAP = { strong: '*', em: '_', strike: '~' };

/** Inline content as Slack mrkdwn: each leaf in its own marks, a run under one link as <url|words>. */
function slackInline(nodes) {
  let out = '';
  let link = null;
  const close = () => {
    const words = link.words.trim();
    const url = esc(link.url);
    // A #anchor leads nowhere in a chat: its words alone.
    if (link.url.startsWith('#')) out += link.words;
    else {
      // Spaces at the link's edges stay outside it.
      const lead = link.words.slice(0, link.words.length - link.words.trimStart().length);
      const trail = words === '' ? '' : link.words.slice(link.words.trimEnd().length);
      out += lead + (words === '' || words === url ? `<${url}>` : `<${url}|${words.replace(/\|/g, '¦')}>`) + trail;
    }
    link = null;
  };
  for (const leaf of inlineLeaves(nodes)) {
    const url = leaf.marks.find((m) => m.url !== undefined)?.url ?? null;
    if (link && link.url !== url) close();
    const core = leaf.text.trim();
    let piece = esc(leaf.text);
    if (core !== '') {
      let t = leaf.code ? `\`${esc(core)}\`` : esc(core);
      for (const m of leaf.marks) if (WRAP[m.key]) t = WRAP[m.key] + t + WRAP[m.key];
      piece = leaf.text.slice(0, leaf.text.length - leaf.text.trimStart().length) + t + leaf.text.slice(leaf.text.trimEnd().length);
    }
    if (url === null) out += piece;
    else (link ??= { url, words: '' }).words += piece;
  }
  if (link) close();
  return out.replace(/\r\n?/g, '\n').trim();
}

const SLACK = {
  bold: (t) => `*${t}*`,
  text: esc,
  url: (u) => `<${esc(u)}>`,
  code: (s) => '```\n' + esc(s) + '\n```',
  other(b, w, depth) {
    const type = str(b.type);
    if (type === 'paragraph') return slackInline(body(b));
    if (LIST_TYPES.includes(type)) return slackList(b, b.ordered === true || ORDERED.has(type), w, depth);
    if (QUOTES.has(type)) {
      const cite = oneLine(fieldOf(b, 'cite'));
      const t = [slackInline(body(b)), cite && `— ${esc(cite)}`].filter(Boolean).join('\n');
      return t && t.replace(/^/gm, '> ');
    }
    if (type === 'code') {
      const source = codeSource(b).replace(/\n+$/, '');
      return source.trim() === '' ? '' : SLACK.code(source);
    }
    return esc(w.toPlainText([b]).trimEnd());
  },
};

const DISCORD = {
  bold: (t) => `**${t}**`,
  text: escInline,
  // A bare address: Discord shows an image's preview under it.
  url: (u) => u,
  code: (s) => fence(s),
  other: (b, w) => w.toMarkdown([b]).trimEnd(),
};

function slackList(b, ordered, w, depth) {
  const start = ordered && Number.isInteger(b.start) ? b.start : 1;
  const line = (item, i) => {
    const marker = b.task === true ? (isMap(item) && item.checked === true ? '☑' : '☐') : ordered ? `${start + i}.` : '•';
    const head = slackInline(isMap(item) ? bodyOf(item, 'list.items[]') : item);
    const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
    const rest = kids.map((c) => block(c, SLACK, w, depth + 1)).filter(Boolean).join('\n').replace(/^(?=.)/gm, '    ');
    return rest ? `${marker} ${head}\n${rest}` : `${marker} ${head}`;
  };
  return asList(b.items).map(line).join('\n');
}

/** One block as the flavor writes it: '' when it shows nothing. */
function block(b, f, w, depth = 0) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (HEADINGS.has(type)) {
    const t = oneLine(inlineText(body(b)));
    return t && f.bold(f.text(t));
  }
  if (type === 'divider') return '———';
  if (type === 'image') {
    const url = safeUrl(str(b.src).trim());
    const alt = oneLine(b.alt);
    return [alt && f.text(alt), url && f.url(url)].filter(Boolean).join(' ');
  }
  if (type === 'figure') return [block(b.child, f, w, depth + 1), f.text(oneLine(b.caption))].filter(Boolean).join('\n');
  // A table, or a block that writes one (a chart, a sheet), as aligned plain text in a code fence.
  if (TABLE_RULE.test(w.toMarkdown([b]))) return f.code(w.toPlainText([b]).trimEnd());
  return f.other(b, w, depth);
}

// A fence line, inside a quote or not: its prefix, its marker and the rest.
const FENCE = /^((?:> ?)*[ \t]*)(`{3,}|~{3,})(.*)$/;

/** A piece too long for one message, cut between lines; a line too long alone is cut inside it.
 * A cut inside a code fence closes the fence before it and opens it again after. */
function cut(text, limit) {
  const out = [];
  let cur = [];
  let size = -1;
  let open = null;
  const push = (line) => (cur.push(line), (size += line.length + 1));
  const flush = () => {
    if (open) cur.push(open.close);
    out.push(cur.join('\n'));
    cur = [];
    size = -1;
    if (open) push(open.line);
  };
  for (const line of text.split('\n')) {
    const m = FENCE.exec(line);
    const closes = open !== null && m !== null && m[2][0] === open.marker[0] && m[2].length >= open.marker.length && m[3].trim() === '';
    const after = closes ? null : open ?? (m ? { line, marker: m[2], close: m[1] + m[2] } : null);
    // Keep room for the closing line a cut would add.
    const room = limit - (after ? after.close.length + 1 : 0);
    let rest = line;
    while (size + 1 + rest.length > room) {
      if (cur.length > (open ? 1 : 0)) {
        flush();
        continue;
      }
      let n = Math.max(1, room - size - 1);
      if (/[\ud800-\udbff]/.test(rest[n - 1] ?? '') && n > 1) n--;
      push(rest.slice(0, n));
      rest = rest.slice(n);
      flush();
    }
    push(rest);
    open = after;
  }
  if (cur.length > (open ? 1 : 0)) out.push(cur.join('\n'));
  return out;
}

/** Pieces joined by a blank line into messages of at most `limit` characters. */
function pack(pieces, limit) {
  const out = [];
  let cur = '';
  for (const p of pieces) {
    if (cur !== '' && cur.length + 2 + p.length <= limit) {
      cur += `\n\n${p}`;
      continue;
    }
    if (cur !== '') out.push(cur);
    const parts = p.length <= limit ? [p] : cut(p, limit).filter((s) => s.trim() !== '');
    out.push(...parts.slice(0, -1));
    cur = parts.at(-1) ?? '';
  }
  if (cur !== '') out.push(cur);
  return out;
}

/** toChatMessages, given index.js's toMarkdown and toPlainText as `w`. */
export function chatMessages(doc, options, w) {
  const flavor = isMap(options) ? options.flavor : undefined;
  if (typeof flavor !== 'string' || !Object.hasOwn(CHAT_LIMITS, flavor)) throw new TypeError("toChatMessages: flavor must be 'slack' or 'discord'");
  const f = flavor === 'slack' ? SLACK : DISCORD;
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const pieces = blocks.map((b) => block(b, f, w)).filter((p) => p.trim() !== '');
  return pack(pieces, CHAT_LIMITS[flavor]);
}
