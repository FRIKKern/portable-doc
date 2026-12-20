// SPDX-License-Identifier: Apache-2.0
// Internal, shadow only. Each reader sees its container, never an unbounded
// suffix of the document. Offsets into that container are UTF-16 indices.
import MarkdownIt from 'markdown-it';
import { parser as product } from './from-markdown-inline.js';
import { MaskingRefused } from './url-mask-map.js';

// markdown-it emits no public inline offsets. Record its own UTF-16
// cursor at emission on this parser instance only. Link rules constrain
// pos..posMax to the label. Image rules push at ! and retain raw content.
const markdown = new MarkdownIt('default', product.options);
const labels = new WeakMap();
markdown.inline.State = class extends markdown.inline.State {
  push(type, tag, nesting) {
    const token = super.push(type, tag, nesting);
    if (type === 'link_open') labels.set(token, [this.pos - 1, this.posMax]);
    if (type === 'image') labels.set(token, [this.pos + 1]);
    return token;
  }
};
const syntax = new MarkdownIt('zero', product.options).enable(['escape', 'backticks']);
const { parseLinkLabel, parseLinkDestination, parseLinkTitle } = markdown.helpers;

// Only a top-level emitted link/image can grant a destination. Require
// unmodified source coordinates and agreement with the raw syntax. Never
// resume a text scan after an apparent label close. Ambiguity cancels
// the whole grant list, including any earlier provisional destinations.
function destinations(text, charge) {
  if (!text.includes('](') || /[\r\n]/.test(text)) return [];
  // Bound work before entering the parser, including failed label scans.
  for (let i = text.indexOf('['); i >= 0; i = text.indexOf('[', i + 1)) charge(text.length);
  const blocks = markdown.parse(text, {});
  if (blocks.length !== 3 || blocks[1].type !== 'inline' || blocks[1].content !== text) return [];
  const state = new syntax.inline.State(text, syntax, {}, []);
  const grants = [];
  let from = 0;
  function spaces(pos) {
    while (text[pos] === ' ' || text[pos] === '\t') pos++;
    return pos;
  }
  for (const token of blocks[1].children) {
    if (token.level || !labels.has(token) || token.markup || token.meta?.label) continue;
    const [open, stop = open + 1 + token.content.length] = labels.get(token);
    // A preceding bare URL can be linkified across the apparent opening.
    // Accept only detached constructs, including the image's leading !.
    const startOfToken = open - Number(token.type === 'image');
    if (startOfToken && !/\s/.test(text[startOfToken - 1])) return [];
    if (open !== text.indexOf('[', from) || text[open] !== '[' || text[stop] !== ']' ||
        parseLinkLabel(state, open, false) !== stop || text[stop + 1] !== '(' ||
        text.slice(open + 1, stop).includes('](')) return [];
    const start = spaces(stop + 2);
    const dest = parseLinkDestination(text, start, text.length);
    if (!dest.ok || markdown.normalizeLink(dest.str) !== token.attrGet(token.type === 'image' ? 'src' : 'href')) return [];
    let close = spaces(dest.pos);
    if (close > dest.pos && text[close] !== ')') {
      const title = parseLinkTitle(text, close, text.length);
      if (!title.ok || title.str !== (token.attrGet('title') ?? '')) return [];
      close = spaces(title.pos);
    }
    if (text[close] !== ')') return [];
    grants.push([start, dest.pos]);
    from = close + 1;
  }
  return text.includes('[', from) ? [] : grants;
}
// Markdown-it deliberately emits ordinary text for unfinished markup.
// Inspect rejected constructs for refusal only. Such a fallback can never
// grant a mask. Successful references need a block token and matching href.
function markdownRanges(value, charge) {
  const invalid = () => { throw new MaskingRefused('masking_boundary'); };
  const candidate = s => (s.includes('//') && s.includes('@')) || /[?&#;][^?&#;\s=]+=/.test(s);
  const state = new markdown.inline.State(value, markdown, {}, []);
  const env = {}, blocks = [], definitions = new Map();
  const lines = [0];
  for (let i = 0; i < value.length; i++) if (value[i] === '\n') lines.push(i + 1);
  markdown.block.parse(value, markdown, env, blocks);
  for (const token of blocks) if (token.type === 'reference_definition') {
    let start = lines[token.map[0]];
    while (value[start] === ' ') start++;
    if (value[start] === '[') definitions.set(start, token.meta.label);
  }
  function spaces(pos, newline = true) {
    while (value[pos] === ' ' || value[pos] === '\t' || (newline && /[\r\n]/.test(value[pos]))) pos++;
    return pos;
  }
  const grants = [];
  for (let i = value.indexOf('['); i >= 0; i = value.indexOf('[', i)) {
    const open = i, stop = parseLinkLabel(state, open, false);
    if (stop < 0) {
      if (candidate(value.slice(open))) invalid();
      return [];
    }
    i = stop + 1;
    const ref = value[i] === ':' && (open === 0 || /\s/.test(value[open - 1]));
    if (!ref && value[i] !== '(') continue;
    const start = spaces(i + 1);
    if (!ref && value[start] === ')') { i = start + 1; continue; }
    const dest = parseLinkDestination(value, start, value.length);
    if (!dest.ok) {
      const part = value.slice(start).split(/\s/, 1)[0];
      // The helper reports its depth limit and an unclosed destination
      // with the same ok:false. Neither path receives a grant.
      if ((part.match(/\(/g)?.length ?? 0) > 32) throw new MaskingRefused('masking_limit');
      if (candidate(part)) invalid();
      return [];
    }
    let close = spaces(dest.pos, !ref);
    if (close > dest.pos && /["'(]/.test(value[close])) {
      const title = parseLinkTitle(value, close, value.length);
      if (!title.ok) {
        if (candidate(value.slice(start))) invalid();
        return [];
      }
      close = spaces(title.pos, !ref);
    }
    if (ref) {
      const key = definitions.get(open);
      if (key && env.references[key].href === markdown.normalizeLink(dest.str)) grants.push([start, dest.pos]);
      i = close;
    } else {
      if (value[close] !== ')') {
        if (!value.includes(')', close) && candidate(value.slice(start))) invalid();
        return [];
      }
      i = close + 1;
    }
  }
  return definitions.size ? grants : destinations(value, charge);
}

const PREFIX = /^(?:gh[oprsu]_|github_pat_|glpat-|xox[abprs]-|npm_|sk_live_|sk_test_|rk_live_|rk_test_|sk-|AKIA|ASIA|AIza)/;
const SECRET = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;
const secret = name => SECRET.test(name) && !/(?:name|file|path)$/i.test(name);
const START = /(?:[A-Za-z][A-Za-z0-9+.-]*|\{\{[\w.-]+\}\}):\/\/|\/\//y;
const NAME = /^[^\s:/?#&=;,|<>`"']+=/;
const PAIR = /([^\s;,|?&#=]+)=/y;
const STOP = /[\s<>`]/;

function starts(value, at) {
  START.lastIndex = at;
  return START.test(value);
}

// Match a complete scheme alphabet run first. Requiring :// in the same
// unanchored regex would retry a long near miss at every letter.
function scheme(value) {
  if (value.startsWith('//')) return 2;
  const names = /[A-Za-z][A-Za-z0-9+.-]*|\{\{[\w.-]+\}\}/g;
  for (let name; (name = names.exec(value));)
    if (value.startsWith('://', names.lastIndex)) return names.lastIndex + 3;
  return 0;
}

function closing(value, at) {
  const quote = value[at];
  if (quote !== '"' && quote !== "'") return -1;
  for (let i = at + 1; i < value.length && !/[\r\n]/.test(value[i]); i++) {
    if (value[i] === quote) return i;
    if (value[i] === '\\' && !/[\r\n]/.test(value[i + 1])) i++;
  }
  return -1;
}

function tokenUser(user) {
  return user.length >= 20 || (user.length >= 8 && /\d/.test(user)) || PREFIX.test(user);
}

// Standard userinfo ends at the last @ in the authority. A colon before
// the first slash also admits ambiguous credentials, within THIS value only.
// Neither an IPv6 literal nor a complete port before a path supplies evidence.
function credentials(value, policy, address, truncated) {
  const stop = value.search(/[/?#]/);
  const authority = stop < 0 ? value : value.slice(0, stop);
  const standard = authority.lastIndexOf('@');
  const slash = value.indexOf('/');
  const colon = value.indexOf(':');
  const bracket = value.indexOf('[');
  const port = slash >= 0 && /^\d+$/.test(value.slice(colon + 1, slash));
  const plausible = colon >= 0 && (slash < 0 || colon < slash) && !port &&
    !(bracket >= 0 && bracket < colon && value.indexOf(']', bracket) > colon);
  const end = plausible ? value.lastIndexOf('@') : standard;
  const through = truncated && plausible && end < 0 ? value.length : end;
  if (through <= 0) return;
  if (policy === 'userinfo' && !address) return [0, through];
  if (colon >= 0 && colon < through) return [colon + 1, through];
  if (tokenUser(value.slice(0, through))) return [0, through];
}

// Return one disjoint map per credential or secret value, in source order.
// No URL escapes are decoded. Form/JSON and shell readers can supply an
// already bounded value and compose their own decoding layers later.
export function readUrlTokens(text, { policy = 'shared', context = 'text', work = 16_000_000 } = {}) {
  if (typeof text !== 'string' || !['shared', 'userinfo'].includes(policy) ||
      !['text', 'field', 'address', 'connection'].includes(context) || !Number.isSafeInteger(work) || work < 0)
    throw new MaskingRefused('masking_boundary');
  const tokens = [];
  let lower = 0, upper = text.length;
  function charge(n, depth = 0) {
    if ((work -= n) < 0 || depth > 32) throw new MaskingRefused('masking_limit');
  }
  if (text.length > 2_000_000 || work > 16_000_000) throw new MaskingRefused('masking_limit');
  charge(text.length);
  function mark(start, end, kind) {
    if (start === end) return;
    // A nested field may narrow its caller's grant but cannot escape
    // it. In a Markdown link the grant is exactly the raw destination.
    if (start < lower || end > upper || start < (tokens.at(-1)?.layers[0][0][1] ?? 0) || end < start)
      throw new MaskingRefused('masking_boundary');
    charge(8);
    tokens.push({ kind, layers: [[[start, end]]], matches: [[0, end - start]] });
  }

  // Split raw siblings before descending. Only the first = belongs to
  // the name. A quoted form value owns escaped delimiters up to its close.
  function fields(value, base, depth, forced, form = false) {
    charge(value.length, depth);
    let from = 0, eq = -1, authority = false;
    for (let i = 0; i <= value.length; i++) {
      const c = value[i];
      if (eq < 0 && c === '=') {
        eq = i;
        authority = starts(value, i + 1);
        if (form) i = Math.max(i, closing(value, i + 1));
        continue;
      }
      if (i < value.length && c !== '&') {
        if (c === '@') authority = false;
        if (c !== ';' || starts(value, i + 1)) continue;
        PAIR.lastIndex = i + 1;
        const name = PAIR.exec(value)?.[1];
        // Before the first @ the URL reader must also inspect the left
        // side of a secret pair. Afterwards ;name= is a sibling here.
        if (i + 1 < value.length && (!name || authority)) continue;
      }
      const start = eq < 0 ? from : eq + 1;
      const hide = forced || (eq >= 0 && secret(value.slice(from, eq)));
      if (start < i) scan(value.slice(start, i), base + start, depth + 1, hide, false);
      from = i + 1;
      eq = -1;
      authority = false;
    }
  }

  function url(word, offset, at, depth, forced) {
    const value = word.slice(at), base = offset + at;
    const connection = /^jdbc:/i.test(word);
    charge(value.length, depth);
    // A ? or # with no assignment can be username/password data. Further
    // question marks in a pair value remain data unless a nested URL owns them.
    const hash = value.indexOf('#');
    const question = value.indexOf('?');
    const beforeHash = hash < 0 ? value.length : hash;
    const query = question >= 0 && question < beforeHash && value.slice(question + 1, beforeHash).includes('=');
    const fragment = hash >= 0 && value.slice(hash + 1).includes('=');
    let end = query ? question : fragment ? hash : value.length;
    // Standalone userinfo can contain ;name= and &name=. Independently
    // reserve secret pairs, and all named pairs in connection strings.
    for (let i = 0; i < end; i++) {
      if (value[i] !== ';' && value[i] !== '&') continue;
      PAIR.lastIndex = i + 1;
      const name = PAIR.exec(value)?.[1];
      if (name && (connection || secret(name))) { end = i; break; }
    }
    const head = value.slice(0, end);
    const rest = value.slice(end + 1);
    PAIR.lastIndex = 0;
    const next = PAIR.exec(rest);
    const suspect = next && secret(next[1]) && rest.slice(next[0].length).split(/[&;#]/, 1)[0].includes('@');
    if (forced) mark(offset, base + end, 'field');
    else {
      const truncated = suspect && (value[end] === ';' || value[end] === '&');
      const match = credentials(head, policy, !at, truncated);
      if (match) {
        const [a, b] = match;
        mark(base + a, base + b, a ? 'password' : 'userinfo');
        if (suspect && head[b] === '@' && !/[/?#]/.test(head.slice(b + 1))) {
          const host = head.slice(b + 1).replace(/:\d+$/, '');
          mark(base + b + 1, base + b + 1 + host.length, 'host');
        }
      }
    }
    if (end < value.length) parts(value, base, end, depth, forced);
  }

  function parts(value, base, end, depth, forced) {
    const hash = value.indexOf('#');
    const split = hash > end ? hash : value.length;
    fields(value.slice(end + 1, split), base + end + 1, depth + 1, forced);
    if (split < value.length) fields(value.slice(split + 1), base + split + 1, depth + 1, forced);
  }

  function word(value, base, depth, forced, top) {
    charge(value.length, depth);
    if (top && NAME.test(value)) {
      fields(value, base, depth + 1, forced, true);
      return;
    }
    const at = scheme(value);
    const pair = value.search(/[?&#;]/);
    if (top && pair >= 0 && (!at || pair < at) && value.includes('=', pair)) {
      parts(value, base, pair, depth, false);
    } else if (at || (context === 'address' && top)) url(value, base, at, depth, forced);
    else if (forced) mark(base, base + value.length, 'field');
  }

  function scan(value, base, depth, forced, top) {
    charge(value.length, depth);
    let start = 0, form = false, query = false, nested = false;
    for (let i = 0; i <= value.length; i++) {
      const c = value[i];
      if (i === start) {
        form = top && NAME.test(value.slice(start));
        query = nested = false;
      }
      if (c === '?' || c === '#') query = true;
      if (query && c === '=') nested = true;
      if ((i === start || (form && value[i - 1] === '=')) && (c === '"' || c === "'")) {
        const close = closing(value, i);
        if (close >= 0) {
          if (i === start) {
            scan(value.slice(i + 1, close), base + i + 1, depth + 1, forced, top);
            start = close + 1;
          }
          i = close;
          continue;
        }
      }
      // Split a list before parsing even the first field. A secret
      // parent's flag can never reach the next URL or address.
      const split = !form && (c === ',' || c === '|');
      const close = nested && /[\]})"']/.test(c);
      const list = c === ';' && starts(value, i + 1);
      if (i < value.length && !split && !close && !STOP.test(c) && (form || nested || !list)) continue;
      if (start < i) word(value.slice(start, i), base + start, depth, forced, top);
      forced = false;
      start = i + 1;
    }
  }

  // Only the connection grammar owns semicolons. Strip a matched quote
  // pair before handing a value to the URL reader. Never resume in a
  // broken quote or treat the trailing delimiter as a value.
  function connection() {
    for (let from = 0; from < text.length;) {
      const next = text.indexOf(';', from);
      const end = next < 0 ? text.length : next;
      const field = text.slice(from, end);
      const eq = field.indexOf('=');
      const name = field.slice(0, eq).trim();
      let a = from + eq + 1, b = end;
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
      if (text[a] === '"' || text[a] === "'") {
        if (closing(text, a) !== b - 1) return [];
        a++;
        b--;
      }
      if (a < b) {
        const value = text.slice(a, b);
        if (eq > 0 && secret(name)) {
          if (/[,|]/.test(value)) return [];
          mark(a, b, 'field');
        } else scan(value, a, 1, false, false);
      }
      from = end + 1;
    }
    return tokens;
  }

  // JSON structure and decoding belong to a later adapter. Never infer
  // ownership inside a serialized value from a URL-shaped substring.
  if (/\{\s*\\*"|\[\s*(?:\\*"|\{|(?:-?\d[\d.eE+-]*|null|true|false)\s*,)/.test(text)) return tokens;
  if (context === 'connection') return connection();
  if (context === 'text' && text.includes('[')) {
    for (const [a, b] of markdownRanges(text, charge)) {
      lower = a;
      upper = b;
      scan(text.slice(a, b), a, 0, false, true);
    }
  } else scan(text, 0, 0, false, context !== 'field');
  return tokens;
}
