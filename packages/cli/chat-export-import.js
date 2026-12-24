// SPDX-License-Identifier: Apache-2.0
// `import conversations.json -o folder`: a ChatGPT or Claude conversation export, one doc per conversation.
//   title (ChatGPT) or name (Claude)        the doc's title; the file <slug of it>.json (-2, -3 for a clash)
//   create_time (s) or created_at (ISO)     meta.date
//   each turn, in order                     a section with no heading: the role in bold, then its text read as
//                                           Markdown (a code fence a code block); attachments and images by name
//   mapping + current_node (ChatGPT)        the parent chain from current_node (else the latest leaf) up
//   parent_message_uuid (Claude)            the same, from the latest message, when the export branches
// The walk up the chain charges each step on the import's one meter (import-work.js), each turn a fixed
// TURN_WORK, and every turn's Markdown is read on the same meter, so a huge export is cut where the work
// passes the budget; a cycle in the chain, or a chain over MAX_CHAIN, stops the walk with a notice.
// The input file is the one thing read: no address is fetched, no other file opened.
import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readMarkdown } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { format } from './import-formats/chat-export.js';
import { notJson } from './json.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The most conversations one export imports; past it the rest are left out with one notice. */
export const MAX_CONVERSATIONS = 10_000;
/** The largest export read, in bytes. */
export const MAX_CHAT = 256 * 1024 * 1024;
/** The longest parent chain walked; past it the walk stops with a notice. */
export const MAX_CHAIN = 100_000;
// What a turn costs the meter besides its text: a read of its own, about 2 kB of text's work.
const TURN_WORK = 2_000;
const ROLES = { user: 'You', human: 'You', assistant: 'Assistant', system: 'System', tool: 'Tool' };

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const isChat = (c) => isMap(c) && (isMap(c.mapping) || Array.isArray(c.chat_messages));
const titleOf = (c) => (str(c.title) || str(c.name)).trim();
const timeOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? v * 1000 : typeof v === 'string' ? Date.parse(v) : NaN);
const iso = (ms) => (Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString().replace(/\.000Z$/, 'Z') : undefined);

/** A .json file whose first 4 kB open as an array of conversations; true for one it cannot open, so its run says why. */
export function isChatExport(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return true;
  }
  try {
    const head = Buffer.alloc(4096);
    return format.root(head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8'));
  } catch {
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The chain of ids from the root to the leaf of `nodes` (id -> { parent, time }): `current` when it is a node,
 * else the latest node no other names as its parent. Each step is charged on `meter`; a cycle, a chain over
 * MAX_CHAIN or the meter running out stops the walk with a notice, keeping the turns walked so far.
 */
function chainOf(nodes, current, meter, notices) {
  let leaf = nodes.has(current) ? current : undefined;
  if (leaf === undefined) {
    const parents = new Set([...nodes.values()].map((n) => n.parent));
    let best = -Infinity;
    for (const [id, n] of nodes) if (!parents.has(id) && meter.spend(1) && !(n.time < best)) [leaf, best] = [id, Number.isFinite(n.time) ? n.time : best];
    // Every node a parent: the chain is a loop, walked from the last node until it comes back.
    leaf ??= [...nodes.keys()].at(-1);
  }
  const seen = new Set();
  const chain = [];
  for (let id = leaf; nodes.has(id); id = nodes.get(id).parent) {
    const stop = seen.has(id) ? ['chat_parent_cycle', 'the parent chain comes back to a message it passed; the turns before it are left out'] : chain.length >= MAX_CHAIN ? ['chat_chain_too_deep', `the parent chain is over ${MAX_CHAIN} messages; the turns before them are left out`] : !meter.spend(1) ? ['chat_turns_left_out', "the import's work budget ran out; import it alone with --conversation"] : null;
    if (stop) {
      notices.push({ code: stop[0], path: '/blocks', fix: stop[1] });
      break;
    }
    seen.add(id);
    chain.push(id);
  }
  return chain.reverse();
}

/** A ChatGPT message's content as Markdown, and the names of the images in it. */
function chatGptText(content, names) {
  if (!isMap(content)) return '';
  if (content.content_type === 'code' && typeof content.text === 'string') {
    let long = 2;
    for (const run of content.text.match(/`+/g) ?? []) long = Math.max(long, run.length);
    const fence = '`'.repeat(long + 1);
    const lang = /^[\w+#.-]{1,40}$/.test(str(content.language)) && content.language !== 'unknown' ? content.language : '';
    return `${fence}${lang}\n${content.text}\n${fence}`;
  }
  if (!Array.isArray(content.parts)) return str(content.text);
  const said = [];
  for (const part of content.parts) {
    if (typeof part === 'string') said.push(part);
    else if (isMap(part) && typeof part.asset_pointer === 'string') names.push(part.asset_pointer.replace(/^[a-z-]+:\/\//, ''));
  }
  return said.join('\n\n');
}

/** A conversation's turns in order, as { role, text, names }. */
function turnsOf(chat, meter, notices) {
  if (isMap(chat.mapping)) {
    const nodes = new Map();
    for (const [id, node] of Object.entries(chat.mapping)) if (meter.spend(1) && isMap(node)) nodes.set(id, { parent: node.parent, time: timeOf(node.message?.create_time), node });
    return chainOf(nodes, chat.current_node, meter, notices).flatMap((id) => {
      const m = nodes.get(id).node.message;
      if (!isMap(m) || m.metadata?.is_visually_hidden_from_conversation === true) return [];
      const names = Array.isArray(m.metadata?.attachments) ? m.metadata.attachments.map((a) => str(a?.name)).filter(Boolean) : [];
      return [{ role: str(m.author?.role), text: chatGptText(m.content, names), names }];
    });
  }
  let messages = chat.chat_messages.filter(isMap);
  const nodes = new Map(messages.filter((m) => typeof m.uuid === 'string').map((m) => [m.uuid, { parent: m.parent_message_uuid, time: timeOf(m.created_at), m }]));
  if (messages.some((m) => nodes.has(m.parent_message_uuid))) messages = chainOf(nodes, undefined, meter, notices).map((id) => nodes.get(id).m);
  return messages.map((m) => {
    const texts = Array.isArray(m.content) ? m.content.filter((c) => isMap(c) && c.type === 'text' && typeof c.text === 'string').map((c) => c.text) : [];
    const names = [...(Array.isArray(m.attachments) ? m.attachments : []), ...(Array.isArray(m.files) ? m.files : [])].map((a) => str(a?.file_name)).filter(Boolean);
    return { role: str(m.sender), text: texts.length ? texts.join('\n\n') : str(m.text), names };
  });
}

/**
 * An export's text as { docs: [{ name, doc, notices }], notices } (each doc named `name`.json), or
 * { error: { kind, message } } when it is no export or has no conversation `conversation` names (an id or a
 * title). `limits` are readMarkdown's; the walk and every turn's read draw on one meter. Fetches nothing.
 */
export function readChat(text, { limits, conversation } = {}) {
  let data;
  try {
    data = JSON.parse(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '');
  } catch {
    return { error: { kind: 'read', message: notJson(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '') } };
  }
  if (!Array.isArray(data) || !isChat(data[0])) return { error: { kind: 'read', message: 'not a ChatGPT or Claude export: its top level is not an array of conversations, each with a mapping or chat_messages' } };
  let chats = data.filter(isChat);
  if (conversation !== undefined) {
    const one = chats.find((c) => [c.id, c.conversation_id, c.uuid].includes(conversation)) ?? chats.find((c) => titleOf(c) === conversation.trim());
    if (!one) return { error: { kind: 'read', message: `no conversation has the id or title ${JSON.stringify(conversation)}` } };
    chats = [one];
  }
  const meter = meterFor(limits);
  const notices = [];
  if (chats.length > MAX_CONVERSATIONS) notices.push({ code: 'chat_conversations_left_out', path: 'export', count: chats.length - MAX_CONVERSATIONS, fix: `an export imports at most ${MAX_CONVERSATIONS} conversations; import the rest with --conversation` });
  const taken = new Set();
  const next = new Map();
  const docs = [];
  for (const [at, chat] of chats.slice(0, MAX_CONVERSATIONS).entries()) {
    if (!meter.spend(TURN_WORK)) {
      notices.push({ code: 'chat_conversations_left_out', path: 'export', count: Math.min(chats.length, MAX_CONVERSATIONS) - at, fix: "the import's work budget ran out; import the rest one at a time with --conversation" });
      break;
    }
    const title = titleOf(chat) || 'Untitled conversation';
    const own = [];
    const blocks = [];
    const turns = turnsOf(chat, meter, own).filter((turn) => turn.text.trim() || turn.names.length);
    for (const [i, turn] of turns.entries()) {
      if (!meter.spend(TURN_WORK)) {
        own.push({ code: 'chat_turns_left_out', path: `/blocks/${blocks.length}`, count: turns.length - i, fix: "the import's work budget ran out; import it alone with --conversation" });
        break;
      }
      // The label first, so a turn opening with --- is never read as front matter.
      const role = Object.hasOwn(ROLES, turn.role) ? ROLES[turn.role] : turn.role.replace(/[^\w -]/g, '').trim().slice(0, 40) || 'Message';
      const read = readMarkdown(`**${role}**\n\n${turn.text}`, meter);
      const names = turn.names.length ? [{ type: 'paragraph', content: [{ type: 'text', value: `Attached: ${turn.names.join(', ')}` }] }] : [];
      for (const n of read.notices) own.push(typeof n.path === 'string' ? { ...n, path: n.path.replace(/^\/blocks\//, `/blocks/${blocks.length}/blocks/`) } : n);
      blocks.push({ type: 'section', blocks: [...read.blocks, ...names] });
    }
    const date = iso(timeOf(chat.create_time ?? chat.created_at));
    const doc = importMeta({ title, ...(date ? { meta: { date } } : {}), blocks });
    docs.push({ name: unique(slug(title).slice(0, 80).replace(/-+$/, '') || 'conversation', taken, next), doc, notices: own });
  }
  return { docs, notices };
}

/** `import conversations.json -o folder`: one doc per conversation; 0, or 2 when the export cannot be read or a file written. */
export function runChatExport(file, output, opts, io) {
  const fail = (error, at = shown(file)) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(at !== shown(file) ? { output: at } : {}), error }));
    else io.stderr(`${at}: ${error.message}\n`);
    return 2;
  };
  let text;
  try {
    if (fs.statSync(file).size > MAX_CHAT) return fail({ kind: 'read', message: `the export is over ${MAX_CHAT} bytes; split it` });
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return fail({ kind: 'read', message: readWords(error) });
  }
  if (output === undefined) throw new UsageError('importing a ChatGPT or Claude export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a ChatGPT or Claude export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a ChatGPT or Claude export');
  const got = readChat(text, { conversation: opts.conversation });
  if (got.error) return fail(got.error);
  const files = [];
  try {
    fs.mkdirSync(output, { recursive: true });
  } catch (error) {
    return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, shown(output));
  }
  for (const chat of got.docs) {
    if (opts.ids) withIds(chat.doc, chat.notices);
    const target = path.join(output, `${chat.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(chat.doc));
    } catch (error) {
      return fail({ kind: 'write', message: `cannot write: ${writeWords(error)}` }, shown(target));
    }
    files.push({ output: shown(target), notices: chat.notices.map((n) => ({ ...n, page: `${chat.name}.json` })) });
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files, notices: got.notices }));
  else {
    io.stdout(files.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...files.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.page ? `:${n.page}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
