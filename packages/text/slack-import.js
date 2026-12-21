// SPDX-License-Identifier: Apache-2.0
// fromSlackExport: one day of a channel from a Slack export (<channel>/<YYYY-MM-DD>.json, an array of
// message objects) as a doc, so a question settled in Slack is kept. The messages in ts order, each led by a
// paragraph of its author (user_profile.real_name, else the export's users, else the user id) and its time as
// UTC ISO 8601, then its text read as mrkdwn:
//   *b* _i_ ~s~ `code`          strong, em, strike, code
//   ``` ... ```                 a code block
//   > (&gt;) at a line's start  a blockquote, one level as Slack has; >>> quotes the rest of the message
//   <url|words> <url>           links when safeUrl keeps them, a token in the address dropped, the words' marks read
//   <@U1> <#C1|name> <!here>    @name (the export's users, else its label or the id), #name, @here
//   :emoji: &amp; &lt; &gt;     kept as written; the characters
// A thread's replies (thread_ts) are blockquotes under their parent, in order; a reply whose parent is no top
// message here (another day's, or a reply itself, as in a cycle) is a message of its own. A file is a link to
// its permalink by its name, never fetched (url_private needs a token and is never read); an attachment is a
// callout of its title and text. Bot messages and joins or leaves are left out, one slack_message_left_out
// notice per kind. Nothing is fetched and nothing but the text is read. The JSON text, each message, each scan
// of a text and each reply placed is charged to the import's work meter; where it runs out the rest of the
// messages are one plain paragraph with the budget notice.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const str = (v) => (typeof v === 'string' ? v : '');
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TS = /^\d{1,12}(?:\.\d{1,6})?$/;
const LEFT = new Map([['bot_message', 'bot'], ['channel_join', 'join or leave'], ['channel_leave', 'join or leave'], ['group_join', 'join or leave'], ['group_leave', 'join or leave']]);
const INLINE = /<([^<>\n]*)>|`([^`\n]+)`|(?<![\p{L}\p{N}])(?:\*(?!\s)([^*\n]+)(?<!\s)\*|_(?!\s)([^_\n]+)(?<!\s)_|~(?!\s)([^~\n]+)(?<!\s)~)(?![\p{L}\p{N}])/gu;
const MARK = ['strong', 'em', 'strike'];
// What placing one message or reply costs: its blocks, its head, its time and its text read, about 16 table cells.
const MESSAGE_WORK = 16 * CELL_WORK;
const QUOTE = /^(?:>|&gt;)[ \t]?/;
const REST = /^(?:>>>|&gt;&gt;&gt;)[ \t]?/;
const TOKEN_KEY = /^(?:t|token|access_token|auth|key|sig|signature)$/i;
const ENTITY = { amp: '&', lt: '<', gt: '>' };
const decode = (s) => s.replace(/&(amp|lt|gt);/g, (m, e) => ENTITY[e]);
const iso = (ts) => new Date(Math.floor(Number(ts) * 1000)).toISOString().replace(/\.\d{3}Z$/, 'Z');
// A ts as text that sorts as its time: 12 digits of seconds, 6 of the fraction.
const sortKey = (ts) => `${ts.split('.')[0].padStart(12, '0')}${(ts.split('.')[1] ?? '').padEnd(6, '0')}`;
// Two messages in time order: by the ts as a number, which rounds two close ts only to the same number, then by the text.
const inOrder = (a, b) => a.at - b.at || (a.m.ts === b.m.ts ? 0 : sortKey(a.m.ts) < sortKey(b.m.ts) ? -1 : 1);
const plain = (nodes) => nodes.map((n) => n.value ?? plain(n.children ?? [])).join('');

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value) out.push(n);
  }
  return out;
}

/** An http(s) address with no token in it: query keys that carry one, values shaped like Slack's, and a user:password. */
function noToken(href) {
  if (!/^https?:/i.test(href) || !URL.canParse(href)) return href;
  const url = new URL(href);
  const keys = [];
  url.searchParams.forEach((value, key) => {
    if (TOKEN_KEY.test(key) || /^xox[a-z]-/i.test(value)) keys.push(key);
  });
  if (!keys.length && !url.username && !url.password) return href;
  for (const key of keys) url.searchParams.delete(key);
  url.username = '';
  url.password = '';
  return url.href;
}

/**
 * A Slack channel export's day (its JSON text) as { doc, notices }, or { doc: null, notices: [], failure } when it
 * is not a JSON array. `name`: the file's path; a day file's folder (<channel>/<YYYY-MM-DD>.json) is the title,
 * else the first message's first words; `users`: the export's users.json, for @names; `thread`: a ts, keeping only that thread; `limits`:
 * the import's limits or meter. Fetches nothing; never throws.
 */
export function fromSlackExport(json, { name, users, thread, limits } = {}) {
  const meter = meterFor(limits);
  const failure = (message) => ({ doc: null, notices: [], failure: { kind: 'slack', message } });
  const src = str(json).replace(/^\uFEFF/, '');
  meter.spend(src.length);
  let data;
  try {
    data = JSON.parse(src);
  } catch (error) {
    return failure(`not JSON: ${error.message}`);
  }
  if (!Array.isArray(data)) return failure('not a Slack channel export: its root is not an array of messages');
  const names = new Map();
  for (const user of Array.isArray(users) ? users : []) {
    meter.spend(CELL_WORK);
    const said = isMap(user) && (str(user.profile?.real_name) || str(user.real_name) || str(user.name));
    if (said && typeof user.id === 'string') names.set(user.id, said);
  }
  const author = (m) => str(m.user_profile?.real_name) || names.get(m.user) || str(m.user) || str(m.username) || 'someone';

  function control(body) {
    const bar = body.indexOf('|');
    const target = bar < 0 ? body : body.slice(0, bar);
    const label = bar < 0 ? '' : decode(body.slice(bar + 1));
    if (target[0] === '@') return text(`@${names.get(target.slice(1)) ?? (label.replace(/^@/, '') || target.slice(1))}`);
    if (target[0] === '#') return text(`#${label || target.slice(1)}`);
    if (target[0] === '!') return text(label || `@${target.slice(1).split('^')[0]}`);
    const href = safeUrl(noToken(decode(target)));
    // A link's words are mrkdwn too: toChatMessages writes a mark on them inside the brackets, <url|*words*>.
    return href ? { type: 'link', href, children: label ? inline(body.slice(bar + 1)) : [text(href)] } : text(label || decode(target));
  }

  function inline(s) {
    if (!meter.spend(2 + s.length)) return [text(decode(s))];
    const out = [];
    let at = 0;
    for (const m of s.matchAll(INLINE)) {
      out.push(text(decode(s.slice(at, m.index))));
      at = m.index + m[0].length;
      if (m[1] !== undefined) out.push(control(m[1]));
      else if (m[2] !== undefined) out.push({ type: 'code', value: decode(m[2]) });
      else {
        const k = m[3] !== undefined ? 0 : m[4] !== undefined ? 1 : 2;
        out.push({ type: MARK[k], children: merge(inline(m[3 + k])) });
      }
    }
    out.push(text(decode(s.slice(at))));
    return merge(out);
  }

  // Lines outside code: paragraphs split at blank lines, > lines (and all after >>>) a blockquote.
  function prose(src, out) {
    meter.spend(2 + src.length);
    let para = [];
    let quote = null;
    let rest = false;
    const flush = () => {
      if (para.length) out.push({ type: 'paragraph', content: merge(para) });
      if (quote?.length) out.push({ type: 'blockquote', content: merge(quote) });
      para = [];
      quote = null;
    };
    for (const line of src.split('\n')) {
      const all = !rest && REST.exec(line);
      if (all) rest = true;
      const q = all || (!rest && QUOTE.exec(line));
      const quoted = rest || Boolean(q);
      const words = q ? line.slice(q[0].length) : line;
      if (!quoted && !words.trim()) {
        flush();
        continue;
      }
      if (quoted !== (quote !== null)) flush();
      const into = quoted ? (quote ??= []) : para;
      if (into.length) into.push(text('\n'));
      for (const n of inline(words)) into.push(n);
    }
    flush();
  }

  function blocksOf(m) {
    const out = [];
    const src = str(m.text);
    for (let at = 0; ; ) {
      const open = src.indexOf('```', at);
      const close = open < 0 ? -1 : src.indexOf('```', open + 3);
      meter.spend((close < 0 ? src.length : close + 3) - at);
      if (close < 0) {
        prose(src.slice(at), out);
        break;
      }
      prose(src.slice(at, open), out);
      const value = decode(src.slice(open + 3, close)).replace(/^\n/, '').replace(/\n$/, '');
      if (value.trim()) out.push({ type: 'code', value });
      at = close + 3;
    }
    const links = [];
    for (const file of Array.isArray(m.files) ? m.files : []) {
      meter.spend(CELL_WORK);
      const called = isMap(file) && (str(file.name) || str(file.title));
      if (!called) continue;
      const href = safeUrl(noToken(str(file.permalink)));
      if (links.length) links.push(text(', '));
      links.push(href ? { type: 'link', href, children: [text(called)] } : text(called));
    }
    if (links.length) out.push({ type: 'paragraph', content: links });
    for (const a of Array.isArray(m.attachments) ? m.attachments : []) {
      meter.spend(CELL_WORK);
      if (!isMap(a)) continue;
      const title = decode(str(a.title));
      const content = inline(str(a.text) || str(a.fallback));
      if (title || content.length) out.push({ type: 'callout', tone: 'info', ...(title ? { title } : {}), content });
    }
    return out;
  }

  const head = (m) => [{ type: 'strong', children: [text(author(m))] }, text(`, ${iso(m.ts)}`)];
  const left = new Map();
  const kept = [];
  let cut = data.length;
  for (let i = 0; i < data.length; i++) {
    // A message past what the budget left could place is never sorted or placed: the rest are words.
    if (!meter.spend(8) || meter.spent + kept.length * MESSAGE_WORK > meter.limits.budget) {
      cut = i;
      break;
    }
    const m = data[i];
    const kind = !isMap(m) || m.type !== 'message' || !TS.test(str(m.ts)) ? 'not a message' : LEFT.get(m.subtype) ?? (m.bot_id && !m.user ? 'bot' : undefined);
    if (kind) left.set(kind, (left.get(kind) ?? 0) + 1);
    else kept.push({ m, at: Number(m.ts) });
    if (!kind && typeof m.user === 'string' && !names.has(m.user) && str(m.user_profile?.real_name)) names.set(m.user, m.user_profile.real_name);
  }
  // The messages past the cut as `author: text` lines now, so the parse of them is let go before placing.
  const unread = [];
  for (let i = cut; i < data.length; i++) if (isMap(data[i])) unread.push(`${author(data[i])}: ${str(data[i].text)}`);
  data.length = cut;
  kept.sort(inOrder);
  const list = thread === undefined ? kept : kept.filter(({ m }) => m.ts === thread || m.thread_ts === thread);
  if (thread !== undefined && !list.some(({ m }) => m.ts === thread)) return failure(`no message in the export has ts ${thread}`);
  const byTs = new Map();
  const top = (m) => typeof m.thread_ts !== 'string' || m.thread_ts === m.ts;
  const roots = [];
  for (const x of list) {
    meter.spend(8);
    const parent = top(x.m) ? undefined : byTs.get(x.m.thread_ts);
    if (parent) (parent.replies ??= []).push(x);
    else roots.push(x);
    if (top(x.m) && !byTs.has(x.m.ts)) byTs.set(x.m.ts, x);
  }

  const blocks = [];
  const notices = [];
  let first = null;
  let r = 0;
  for (; r < roots.length && !meter.over; r++) {
    const { m, replies } = roots[r];
    meter.spend(MESSAGE_WORK);
    blocks.push({ type: 'paragraph', content: head(m) });
    const own = blocksOf(m);
    first ??= own[0] ?? null;
    for (const b of own) blocks.push(b);
    for (const reply of replies ?? []) {
      meter.spend(MESSAGE_WORK);
      const content = head(reply.m);
      for (const b of blocksOf(reply.m)) {
        content.push(text('\n'));
        if (b.type === 'code') content.push({ type: 'code', value: b.value });
        else for (const n of b.title ? [text(`${b.title}: `), ...b.content] : b.content) content.push(n);
      }
      blocks.push({ type: 'blockquote', content: merge(content) });
    }
  }
  for (const [kind, count] of left) notices.push({ code: 'slack_message_left_out', path: '/blocks', kind, count, fix: kind === 'not a message' ? 'only objects of type message with a ts are read' : 'bot messages and joins or leaves are not part of the talk' });
  // Past the budget: the messages not placed, as `author: text` lines; a message read past it has its marks as text.
  const words = [];
  for (const { m, replies } of roots.slice(r)) for (const x of [{ m }, ...(replies ?? [])]) words.push(`${author(x.m)}: ${str(x.m.text)}`);
  for (const line of unread) words.push(line);
  if (words.length) blocks.push({ type: 'paragraph', content: [text(words.join('\n'))] });
  if (meter.over || words.length) notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, 1, words.length));
  const folder = /([^/\\]+)[/\\]\d{4}-\d{2}-\d{2}\.[^./\\]+$/.exec(str(name))?.[1];
  const said = first ? (first.type === 'code' ? first.value : plain(first.content)) : '';
  const title = folder && folder !== '.' && folder !== '..' ? folder : said.split(/\s+/).filter(Boolean).slice(0, 8).join(' ');
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
