// SPDX-License-Identifier: Apache-2.0
// fromGemfile: a Ruby Gemfile as a dependency doc, read as text: no line is evaluated, Bundler never runs,
// and no git or path source is read or fetched. Read: source 'url', ruby '…', gemspec, gem 'name',
// constraints… with key: value options (require:, platforms:, group:, git:, github:, branch:, tag:, ref:,
// path:, source:, …), group/platforms/source/git/path/github … do … end blocks nested by do/end, a call
// carried on over lines ending in a comma or an open bracket, and # comments (the lines right above a gem,
// or after it on its line: its note). A line with other Ruby (if/unless/case blocks and what is inside
// them, variables, method calls, "#{…}") is kept as written in an "Evaluated at runtime" list, one notice.
// Written: the file name as the title; a facts table (sources, Ruby version, gemspec); a table per group,
// the default group first (gem, constraint, platforms, require, source, note). A user or password in an
// address is left out. Every line is charged to the import's work meter (import-work.js) before it is read,
// every block frame before it is opened and every table before it is written. Last, the finished doc goes
// through the shared URL masking (maskDoc), which can only hide more of it.

import { OPENS, call, hidden, tokens, unsecret } from './brewfile-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { maskedImport, urlPasswords } from './url-secret.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'gemfile_runtime';
const CUT = "The rest of this Gemfile was not read: the import's work budget ran out.";
const BLOCKS = new Set(['group', 'platforms', 'platform', 'source', 'git', 'path', 'github']);
const WORDS = new Set([...BLOCKS, 'gem', 'ruby', 'gemspec']);
const SOURCE_KEYS = ['git', 'github', 'path', 'source', 'branch', 'tag', 'ref'];
const HEAD = ['Gem', 'Constraint', 'Platforms', 'Require', 'Source', 'Note'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const depthOf = (tk) => tk.reduce((n, [k, v]) => n + (k !== 'p' ? 0 : '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0), 0);
const goesOn = (o) => o.depth > 0 || o.tk.at(-1)?.[0] === 'p' && (o.tk.at(-1)[1] === ',' || o.tk.at(-1)[1] === '=>');
// Arguments after a word that takes no name first (group :a, :b / ruby '3.2' / gemspec path: 'x').
const args = (tk) => call([['s', ''], ['p', ','], ...tk]);

// An address as inline nodes: a link when it is http(s) and safe, else text; a user or password left out.
function address(s) {
  const [url, gone] = hidden(s);
  const href = /^https?:\/\//i.test(url) ? safeUrl(url) : null;
  return [...(href ? [{ type: 'link', href, children: t(url) }] : t(url)), ...(gone ? t(' (user and password hidden)') : [])];
}

// Where a gem comes from, as inline nodes: git (with branch, tag or ref), GitHub, a path (never read) or a source.
function whence(o) {
  const get = (k) => o.find(([key]) => key === k)?.[1].text;
  const pin = ['branch', 'tag', 'ref'].filter(get).map((k) => `${k} ${get(k)}`).join(', ');
  const more = pin ? t(` (${pin})`) : [];
  if (get('git')) return [...t('git '), ...address(get('git')), ...more];
  if (get('github')) return [...t(`GitHub ${get('github')}`), ...more];
  if (get('path')) return t(`path ${get('path')}`);
  if (get('source')) return address(get('source'));
  return more;
}

// A value that only names a variable, or is hidden already: no password to hide.
const VARIABLES = /^(?:#\{[^{}]*\}|\$?\{(?:[A-Z][A-Z\d_]*|[a-z][a-z_.]*)\}|\$(?:[A-Z][A-Z\d_]*|[a-z_]+)|\(hidden\))+[()[\]:;,.]*$/;

/** `text` with the passwords the shared masking (url-secret.js) finds in its addresses shown as (hidden). */
export function hideInText(text) {
  // No address, or none with a user or a field in it.
  if (!text.includes('/') || !(text.includes('@') || (text.includes('=') && /[?&;][\w.%~-]*=/.test(text)))) return text;
  let out = '';
  let at = 0;
  let from = 0;
  let inAddress = false;
  for (const { start, end } of urlPasswords(text)) {
    // Not a name=value outside an address, nor an IPv6 host's own colon. Read once, from the find before.
    const before = text.slice(from, start);
    const space = before.search(/[\s"'`<>][^\s"'`<>]*$/);
    const word = before.slice(space + 1);
    inAddress = (space === -1 && inAddress) || word.includes('://') || (word.includes('/') && word.lastIndexOf('?') > word.indexOf('/'));
    from = end;
    const found = text.slice(start, end);
    if (!inAddress || VARIABLES.test(found) || (/:\/\/\[[\da-f]*:$/i.test(word) && found.includes(']') && !urlPasswords(found).length)) continue;
    out += `${text.slice(at, start)}(hidden)`;
    at = end;
  }
  return out + text.slice(at);
}

// A doc, or a part of one, with every string through hideInText: only a string that changes is written.
function masked(node) {
  if (typeof node === 'string') return hideInText(node);
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const shown = masked(node[i]);
      if (shown !== node[i]) node[i] = shown;
    }
  } else {
    for (const key in node) {
      const shown = masked(node[key]);
      if (shown !== node[key]) node[key] = shown;
    }
  }
  return node;
}

/** An importer's finished { doc, notices } with the doc masked: its words, code, titles and links. */
export const maskDoc = (result) => ({ ...result, doc: masked(result.doc) });

/**
 * A Gemfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else
 * "Gemfile"). `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish is a
 * usage failure, decision 0022), runs nothing, reads no file and fetches nothing.
 */
export function fromGemfile(source, limits, options) {
  return maskedImport((text, budget, given) => maskDoc(read(text, budget, given)), source, limits, options);
}

function read(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^﻿/, '');
  const sources = [];
  const facts = [];
  const groups = new Map([['', []]]);
  const runtime = [];
  const notices = [];
  const frames = [{ groups: [], platforms: [], from: null }];
  let note = [];
  let block = 0;
  let open = null;
  let stop = null;
  let runtimeAt = 0;
  const keep = (lines, line) => {
    runtimeAt ||= line;
    for (const l of lines) runtime.push(unsecret(l));
    note = [];
  };

  // A whole call (gem, source, ruby or gemspec) read; one it cannot read is runtime code.
  function finish(o) {
    note = [];
    const got = o.word === 'gem' ? call(o.tk) : args(o.tk);
    const words = o.trail.join(' ') || o.note;
    if (!got || got.more.some((v) => v.kind !== 's') || (o.word !== 'gem' && o.word !== 'ruby' && o.word !== 'gemspec' && got.more.length !== 1)) return keep(o.lines, o.line);
    const opts = (list) => list.map(([k, v]) => `${k}: ${v.text}`).join('; ');
    if (o.word === 'source') return void sources.push(got.more[0].text);
    if (o.word === 'ruby' || o.word === 'gemspec') return void facts.push([o.word === 'ruby' ? 'Ruby version' : 'Gemspec', [got.more.map((v) => v.text).join(', '), opts(got.opts)].filter(Boolean).join('; ') || 'yes']);
    if (o.word !== 'gem') return keep(o.lines, o.line);
    const frame = frames.at(-1);
    const own = (k) => got.opts.filter(([key]) => key === k || key === `${k}s`).map(([, v]) => v.text);
    const key = [...new Set([...frame.groups, ...own('group').join(', ').split(/,\s*/).filter(Boolean)])].join(', ');
    const rest = got.opts.filter(([k]) => !['require', 'group', 'groups', 'platform', 'platforms', ...SOURCE_KEYS].includes(k));
    const from = got.opts.some(([k]) => SOURCE_KEYS.includes(k)) ? whence(got.opts) : (frame.from ?? []);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([
      code(got.name),
      t(got.more.map((v) => v.text).join(', ')),
      t([...frame.platforms, ...own('platform')].join(', ')),
      t(got.opts.find(([k]) => k === 'require')?.[1].text ?? ''),
      from,
      t(flat([opts(rest), words].filter(Boolean).join('; '))),
    ]);
  }

  let lineNo = 0;
  for (let at = 0; at <= src.length; ) {
    const nl = src.indexOf('\n', at);
    const end = nl === -1 ? src.length : nl;
    lineNo++;
    if (!meter.spend(LINE_WORK + end - at)) {
      stop = lineNo;
      break;
    }
    const line = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    const bare = line.trim();
    if (open) {
      const tk = tokens(line);
      if (!tk) keep([...open.lines, line], open.line), (open = null);
      else {
        open.lines.push(line);
        if (tk.at(-1)?.[0] === '#') open.trail.push(tk.pop()[1]);
        for (const k of tk) open.tk.push(k);
        open.depth += depthOf(tk);
        if (!goesOn(open)) finish(open), (open = null);
      }
      continue;
    }
    if (!bare) {
      note = [];
      continue;
    }
    if (block) {
      if (OPENS.test(line)) block++;
      else if (/^end\b/.test(bare)) block--;
      keep([line], lineNo);
      continue;
    }
    if (bare.startsWith('#')) {
      note.push(bare.replace(/^#+\s?/, '').trim());
      continue;
    }
    if (/^end\s*(?:#.*)?$/.test(bare) && frames.length > 1) {
      frames.pop(), (note = []);
      continue;
    }
    const word = /^([a-z_]+)(?=[\s"':]|$)/.exec(bare)?.[1];
    const hasDo = /\sdo\s*(?:#.*)?$/.exec(bare);
    const tk = WORDS.has(word) && tokens(bare.slice(word.length, hasDo && BLOCKS.has(word) ? hasDo.index : bare.length));
    if (tk && hasDo && BLOCKS.has(word)) {
      const got = args(tk);
      const names = got?.more.map((v) => v.text) ?? [];
      const parent = frames.at(-1);
      const grows = word === 'group' ? parent.groups : word.startsWith('platform') ? parent.platforms : [];
      if (!got || !names.length || got.more.some((v) => v.kind === '[' || v.kind === '{') || (!word.startsWith('platform') && word !== 'group' && names.length !== 1) || !meter.spend(CELL_WORK + grows.length + names.length)) {
        if (meter.over) {
          stop = lineNo;
          break;
        }
        block++, keep([line], lineNo);
        continue;
      }
      const frame = { ...parent };
      if (word === 'group') frame.groups = [...parent.groups, ...names];
      else if (word.startsWith('platform')) frame.platforms = [...parent.platforms, ...names];
      else frame.from = whence([[word, got.more[0]], ...got.opts]);
      if (word === 'source') sources.push(names[0]);
      frames.push(frame), (note = []);
      continue;
    }
    if (!tk || OPENS.test(line) || BLOCKS.has(word) && word !== 'source') {
      if (OPENS.test(line)) block++;
      keep([line], lineNo);
      continue;
    }
    const o = { word, tk, lines: [line], trail: [], note: note.join(' '), line: lineNo };
    if (tk.at(-1)?.[0] === '#') o.trail.push(tk.pop()[1]);
    o.depth = depthOf(tk);
    if (goesOn(o)) open = o;
    else finish(o);
  }
  if (open && stop === null) keep(open.lines, open.line);

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = false;
  const rows = [...(sources.length ? [['Sources', sources.flatMap((s, i) => [...(i ? t(', ') : []), ...address(s)])]] : []), ...facts.map(([k, v]) => [k, t(flat(v))])];
  if (rows.length) {
    if (pay(CELL_WORK * 2 * (rows.length + 1) + sources.reduce((n, s) => n + s.length, 0))) blocks.push({ type: 'table', head: [t('Field'), t('Value')], rows: rows.map(([k, v]) => [t(k), v]) });
    else cut = true;
  }
  // A table per group, charged row by row: where the meter runs out the rows read so far are kept.
  const size = (cells) => cells.reduce((n, nodes) => n + nodes.reduce((m, x) => m + (x.value ?? x.children[0]?.value ?? '').length, 0), 0);
  for (const [key, list] of groups) {
    if (cut || !list.length) continue;
    if (!pay(CELL_WORK * HEAD.length + key.length)) {
      cut = true;
      continue;
    }
    const written = [];
    for (const row of list) {
      if (!pay(CELL_WORK * HEAD.length + size(row))) {
        cut = true;
        break;
      }
      written.push(row);
    }
    if (!written.length) continue;
    blocks.push({ type: 'heading', level: 2, content: t(key ? `${key.includes(', ') ? 'Groups' : 'Group'} ${key}` : 'Default gems') });
    blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows: written });
  }
  if (runtime.length && !cut) {
    if (!pay(CELL_WORK * runtime.length + runtime.reduce((n, l) => n + l.length, 0))) cut = true;
    else {
      blocks.push(
        { type: 'heading', level: 2, content: t('Evaluated at runtime') },
        para('These lines use Ruby beyond the Gemfile words. They were not run, so the gems they would add are not in the tables above.'),
        { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(l.trim()) })) },
      );
      notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Gemfile words; listed under "Evaluated at runtime", never run` });
    }
  }
  if (stop !== null || cut) {
    blocks.push(para(CUT));
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, src.split('\n').length - from + 1));
  }
  return { doc: importMeta({ title: title || 'Gemfile', blocks }), notices };
}
