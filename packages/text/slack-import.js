// SPDX-License-Identifier: Apache-2.0
// fromSlackExport: a Slack channel export (one day's .json, an array of message objects) as a doc, the
// reader the slack and slack-blocks writers lack. Messages are read in ts order:
//   a message        a paragraph led by its author in bold (user_profile.real_name, else the users given,
//                    else the user id) and its time as UTC ISO 8601, then its text as blocks
//   mrkdwn           *bold* _italic_ ~strike~ `code`; ``` blocks as code; > lines as a quote; <url|words>
//                    links (safeUrl; token query parameters dropped); <@U1> as @name; <#C1|name> as #name;
//                    <!here> as @here; :emoji: as written; &lt; &gt; &amp; read
//   a reply          (thread_ts naming a message that is no reply) one quote under its parent, in ts order;
//                    a reply to a reply, or to a message not in the file, stands as a message of its own
//   files            the name, linked to its permalink; url_private and every other address of it dropped
//   attachments      a callout of its title and text
// Bot messages and channel joins and leaves are left out, one notice per kind. `thread` keeps only the
// thread whose first message has that ts. Nothing is fetched and no other file is read. Every message,
// line and character is charged on the import's work meter (import-work.js); where it runs out, the
// rest of the messages keep their text as one paragraph, with the budget notice.

import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The most characters of JSON read; a bigger export is refused before it is parsed. */
export const MAX_SLACK_CHARS = 64 * 1024 * 1024;
// What parsing costs per character of JSON, and what each message costs to sort and nest, and to write
// as its group of blocks past its characters (about what 256 characters of text cost).
const PARSE_SHARE = 16;
const SCAN_WORK = 8;
const MESSAGE_WORK = 256;
const LEFT_OUT = { bot_message: 'bot', channel_join: 'join', channel_leave: 'leave', group_join: 'join', group_leave: 'leave' };
const LEFT_SAID = { bot: 'a bot message is left out', join: 'a channel join is left out', leave: 'a channel leave is left out', other: 'an entry that is no message is left out' };
const MARKS = { '*': 'strong', _: 'em', '~': 'strikethrough' };
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
const TS = /^\d{1,12}(?:\.\d{1,9})?$/;
const TOKEN_KEY = /^(?:t|token|access_token|auth|key|sig|signature|x-amz-[a-z-]+)$/i;
const ENTITY = { lt: '<', gt: '>', amp: '&' };
const DAY_FILE = /(?:^|[/\\])([^/\\]+)[/\\]\d{4}-\d{2}-\d{2}\.json$/i;

const decode = (s) => s.replace(/&(lt|gt|amp);/g, (_, e) => ENTITY[e]);
const text = (value) => ({ type: 'text', value });
const str = (v) => (typeof v === 'string' ? v : '');
const tsOf = (v) => (typeof v === 'string' && TS.test(v) ? v : null);
const fail = (message) => ({ failure: { kind: 'read', message } });
const isReply = (m) => tsOf(m.thread_ts) !== null && m.thread_ts !== m.ts;
const timeOf = (ts) => new Date(Math.floor(Number(ts)) * 1000).toISOString().replace('.000Z', 'Z');

/** Push `node` onto `nodes`, joining a text to the text before it. */
function add(nodes, node) {
  const last = nodes.at(-1);
  if (node.type === 'text' && last?.type === 'text') last.value += node.value;
  else if (node.type !== 'text' || node.value) nodes.push(node);
}

/** An address with each token-like query parameter left out. */
function untokened(href, meter) {
  const q = href.indexOf('?');
  if (q === -1) return href;
  const hash = href.indexOf('#', q);
  const query = href.slice(q + 1, hash === -1 ? undefined : hash).split('&');
  meter.spend(query.length);
  const kept = query.filter((p) => !TOKEN_KEY.test(p.split('=')[0]) && !/xox[a-z]-/i.test(p));
  return `${href.slice(0, q)}${kept.length ? `?${kept.join('&')}` : ''}${hash === -1 ? '' : href.slice(hash)}`;
}

/** What `<inner>` stands for: a mention, a channel, a command or a link. */
function bracket(inner, ctx) {
  const bar = inner.indexOf('|');
  const head = bar === -1 ? inner : inner.slice(0, bar);
  const label = bar === -1 ? '' : decode(inner.slice(bar + 1));
  if (head[0] === '@') return text(`@${label.replace(/^@/, '') || ctx.names.get(head.slice(1)) || head.slice(1)}`);
  if (head[0] === '#') return text(`#${label || head.slice(1)}`);
  if (head[0] === '!') return text(label || `@${head.slice(1).split('^')[0]}`);
  const href = safeUrl(untokened(decode(head), ctx.meter));
  const words = label || decode(head);
  return href ? { type: 'link', href, children: [text(words)] } : text(words);
}

/** mrkdwn text as inline nodes, one character a unit of work; where the meter runs out the rest is plain text. */
function inline(s, ctx) {
  const stack = [{ nodes: [] }];
  let from = 0;
  let noTick = false;
  let noAngle = false;
  const flush = (to) => {
    if (to > from) add(stack.at(-1).nodes, text(decode(s.slice(from, to))));
  };
  // The open marks above `at` are their characters again, as typed.
  const unwind = (at) => {
    while (stack.length > at) {
      const frame = stack.pop();
      ctx.meter.spend(frame.nodes.length);
      add(stack.at(-1).nodes, text(frame.char));
      for (const node of frame.nodes) add(stack.at(-1).nodes, node);
    }
  };
  let i = 0;
  for (; i < s.length && ctx.meter.spend(1); i++) {
    const c = s[i];
    const close = c === '`' && !noTick ? s.indexOf('`', i + 1) : c === '<' && !noAngle ? s.indexOf('>', i + 1) : -2;
    if (close === -1 && c === '`') noTick = true;
    else if (close === -1) noAngle = true;
    if (close > i + 1) {
      ctx.meter.spend(close - i);
      flush(i);
      const inner = s.slice(i + 1, close);
      add(stack.at(-1).nodes, c === '`' ? { type: 'code', value: decode(inner) } : bracket(inner, ctx));
      from = close + 1;
      i = close;
    } else if (MARKS[c]) {
      const before = s[i - 1];
      const after = s[i + 1];
      const open = stack.findIndex((frame) => frame.char === c);
      if (open > 0 && before !== undefined && !SPACE.test(before) && (after === undefined || !WORD.test(after))) {
        flush(i);
        unwind(open + 1);
        const frame = stack.pop();
        if (frame.nodes.length) add(stack.at(-1).nodes, { type: MARKS[c], children: frame.nodes });
        from = i + 1;
      } else if (open === -1 && (before === undefined || !WORD.test(before)) && after !== undefined && !SPACE.test(after) && after !== c) {
        flush(i);
        stack.push({ char: c, nodes: [] });
        from = i + 1;
      }
    }
  }
  flush(s.length);
  unwind(1);
  const nodes = stack[0].nodes;
  if (nodes[0]?.type === 'text') nodes[0].value = nodes[0].value.trimStart();
  if (nodes.at(-1)?.type === 'text') nodes.at(-1).value = nodes.at(-1).value.trimEnd();
  return nodes.filter((n) => n.type !== 'text' || n.value);
}

/** A message's text as blocks: ``` code, runs of > lines as quotes, the rest paragraphs split at blank lines. */
function body(s, ctx) {
  const out = [];
  const parts = s.split('```');
  const shut = parts.length % 2 === 1;
  let lines = [];
  let quoted = false;
  const end = () => {
    const content = lines.length ? inline(lines.join('\n'), ctx) : [];
    if (content.length) out.push({ type: quoted ? 'blockquote' : 'paragraph', content });
    lines = [];
  };
  // Each part and line is charged; past the budget inline() keeps the rest as plain text, so no words are lost.
  for (const [k, part] of parts.entries()) {
    ctx.meter.spend(1);
    if (k % 2 === 1 && (shut || k < parts.length - 1)) {
      end();
      const value = decode(part).replace(/^\n|\n$/g, '');
      if (value) out.push({ type: 'code', value });
      continue;
    }
    for (const line of (k % 2 === 1 ? `\`\`\`${part}` : part).split('\n')) {
      ctx.meter.spend(1);
      const quote = /^(?:>|&gt;) ?/.exec(line);
      if (!quote && !line.trim()) end();
      else {
        if (lines.length && quoted !== Boolean(quote)) end();
        quoted = Boolean(quote);
        lines.push(quote ? line.slice(quote[0].length) : line);
      }
    }
  }
  end();
  return out;
}

/** A message as blocks: its lead (author, time), its text, its files and its attachments; a reply as one quote of them. */
function group(m, ctx, reply) {
  const author = str(m.user_profile?.real_name) || ctx.names.get(m.user) || str(m.user) || str(m.username) || 'unknown';
  const lead = [{ type: 'strong', children: [text(author)] }, text(` ${timeOf(m.ts)}`)];
  const blocks = body(str(m.text), ctx);
  for (const file of Array.isArray(m.files) ? m.files : []) {
    ctx.meter.spend(SCAN_WORK);
    const name = str(file?.name) || str(file?.title) || 'file';
    const href = safeUrl(untokened(str(file?.permalink), ctx.meter));
    blocks.push({ type: 'paragraph', content: [text('File: '), href ? { type: 'link', href, children: [text(name)] } : text(name)] });
  }
  for (const att of Array.isArray(m.attachments) ? m.attachments : []) {
    ctx.meter.spend(SCAN_WORK);
    const title = str(att?.title).trim();
    const content = inline(str(att?.text) || str(att?.fallback), ctx);
    if (title || content.length) blocks.push({ type: 'callout', tone: 'info', ...(title ? { title } : {}), content });
  }
  if (!reply) return [{ type: 'paragraph', content: lead }, ...blocks];
  const content = lead;
  for (const block of blocks) {
    add(content, text('\n'));
    if (block.title) add(content, text(`${block.title}: `));
    if (block.type === 'code') content.push({ type: 'code', value: block.value });
    else for (const node of block.content) add(content, node);
  }
  return [{ type: 'blockquote', content }];
}

/** The users given, a users.json list or { id: name }, as a map of id to name. */
function namesOf(users, meter) {
  const names = new Map();
  const list = Array.isArray(users) ? users : users && typeof users === 'object' ? Object.entries(users).map(([id, name]) => ({ id, name })) : [];
  for (const u of list) {
    if (!meter.spend(SCAN_WORK)) break;
    const name = str(u?.real_name) || str(u?.profile?.real_name) || str(u?.name);
    if (str(u?.id) && name) names.set(u.id, name);
  }
  return names;
}

/**
 * A Slack channel export's day file (JSON text) as { doc, notices }, or { failure } when it is not one.
 * `name`, the file's path: a <channel>/<YYYY-MM-DD>.json names the doc by its channel, else the first
 * message's first words do. `thread`, a ts: only that thread. `users`, the export's users.json list (or
 * { id: name }), for authors and mentions. `limits`, the import's (importLimits) or its meter.
 */
export function fromSlackExport(text, { name, thread, users, limits } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  if (src.length > MAX_SLACK_CHARS) return fail('the Slack export is over 64 MB');
  meter.spend(Math.ceil(src.length / PARSE_SHARE));
  let all;
  try {
    all = JSON.parse(src);
  } catch (error) {
    return fail(`the Slack export is not JSON: ${error.message}`);
  }
  if (!Array.isArray(all)) return fail('not a Slack export: give a channel day file, an array of messages');
  const ctx = { meter, names: namesOf(users, meter) };
  const left = new Map();
  const kept = [];
  let i = 0;
  for (; i < all.length && meter.spend(SCAN_WORK); i++) {
    const m = all[i];
    if (m === null || typeof m !== 'object' || m.type !== 'message' || tsOf(m.ts) === null) left.set('other', (left.get('other') ?? 0) + 1);
    else {
      if (str(m.user) && str(m.user_profile?.real_name) && !ctx.names.has(m.user)) ctx.names.set(m.user, m.user_profile.real_name);
      if (thread !== undefined && m.ts !== thread && m.thread_ts !== thread) continue;
      const kind = m.subtype === 'bot_message' || m.bot_id ? 'bot' : LEFT_OUT[m.subtype];
      if (kind) left.set(kind, (left.get(kind) ?? 0) + 1);
      else kept.push({ m, at: i, replies: [] });
    }
  }
  const tail = all.slice(i);
  if (thread !== undefined && !kept.some(({ m }) => m.ts === thread)) return fail(`no thread with ts ${thread} in the Slack export`);
  meter.spend(kept.length * SCAN_WORK);
  kept.sort((a, b) => Number(a.m.ts) - Number(b.m.ts) || a.at - b.at);
  // One level of threads: a reply goes under a message that is no reply, so no chain of thread_ts can loop.
  const parents = new Map();
  for (const k of kept) if (meter.spend(1) && !isReply(k.m)) parents.set(k.m.ts, k);
  const roots = [];
  for (const k of kept) {
    meter.spend(1);
    const parent = isReply(k.m) ? parents.get(k.m.thread_ts) : undefined;
    if (parent) parent.replies.push(k);
    else roots.push(k);
  }
  const order = roots.flatMap((k) => [{ m: k.m, reply: false }, ...k.replies.map((r) => ({ m: r.m, reply: true }))]);
  const blocks = [];
  let n = 0;
  for (; n < order.length && meter.spend(MESSAGE_WORK); n++) for (const block of group(order[n].m, ctx, order[n].reply)) blocks.push(block);
  const notices = [...left].map(([kind, count]) => ({ code: 'slack_message_left_out', path: '/blocks', kind, count, fix: LEFT_SAID[kind] }));
  if (n < order.length || tail.length || meter.over) {
    const rest = [...order.slice(n).map((o) => str(o.m.text)), ...tail.map((m) => str(m?.text))].filter(Boolean).join('\n').replace(/\s+/g, ' ').trim();
    notices.push(budgetNotice(meter, `/blocks/${blocks.length}`, 1, order.length - n + tail.length));
    if (rest) blocks.push({ type: 'paragraph', content: [text(decode(rest))] });
  }
  const first = roots[0] ? str(roots[0].m.text).slice(0, 2000).replace(/<[^<>|]*\|([^<>]*)>/g, '$1').replace(/<[@#!]?([^<>]*)>/g, '$1').replace(/[*_~`]/g, '') : '';
  const title = DAY_FILE.exec(str(name))?.[1] ?? decode(first).split(/\s+/).filter(Boolean).slice(0, 8).join(' ');
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
