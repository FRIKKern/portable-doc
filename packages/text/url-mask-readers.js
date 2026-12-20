// SPDX-License-Identifier: Apache-2.0
// Internal, shadow only. Each reader sees its container, never an unbounded
// suffix of the document. Offsets into that container are UTF-16 indices.
import MarkdownIt from 'markdown-it';
import { MaskingRefused } from './url-mask-map.js';

// Let the label helper skip escapes and code, without recursively
// invoking Markdown's link rule when it encounters a nested bracket.
const markdown = new MarkdownIt('zero').enable(['escape', 'backticks']);
const { parseLinkLabel, parseLinkDestination, parseLinkTitle } = markdown.helpers;
const PREFIX = /^(?:gh[oprsu]_|github_pat_|glpat-|xox[abprs]-|npm_|sk_live_|sk_test_|rk_live_|rk_test_|sk-|AKIA|ASIA|AIza)/;
const SECRET = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;
const secret = name => SECRET.test(name) && !/(?:name|file|path)$/i.test(name);
const START = /(?:[A-Za-z][A-Za-z0-9+.-]*|\{\{[\w.-]+\}\}):\/\/|\/\//y;
const NAME = /^[^\s:/?#&=;<>`"']+=/;
const PAIR = /([^\s;?&#=]+)=/y;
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
  function charge(n, depth = 0) {
    if ((work -= n) < 0 || depth > 32) throw new MaskingRefused('masking_limit');
  }
  if (text.length > 2_000_000 || work > 16_000_000) throw new MaskingRefused('masking_limit');
  charge(text.length);
  function mark(start, end, kind) {
    if (start === end) return;
    if (start < (tokens.at(-1)?.layers[0][0][1] ?? 0) || end < start || end > text.length)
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
        if (!name || (authority && context !== 'connection')) continue;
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
      // First reserve the siblings of a form or query. Its values will
      // re-enter here and split their own lists, bounded by those siblings.
      const close = nested && c === ']' && (i + 1 === value.length || STOP.test(value[i + 1]));
      const list = /[,;|]/.test(c) && starts(value, i + 1);
      if (i < value.length && !close && !STOP.test(c) && (form || nested || !list)) continue;
      if (start < i) word(value.slice(start, i), base + start, depth, forced, top);
      start = i + 1;
    }
  }

  // Derive Markdown spans before scanning fields. Never feed a parsed
  // destination back into the link parser. Use the raw offsets, not the
  // helper's decoded URL, so escapes cannot shift the source map.
  function line(value, base) {
    const state = new markdown.inline.State(value, markdown, {}, []);
    const end = value.length;
    function read(a, b) {
      if (a < b) scan(value.slice(a, b), base + a, 0, false, true);
    }
    function spaces(pos) {
      while (value[pos] === ' ' || value[pos] === '\t') pos++;
      return pos;
    }
    function label(a, b) {
      // Peel only wrappers confirmed by the parser. Delimiters inside
      // the URL remain data. A parser limit leaves the old mask intact.
      while (value[a] === '[' || value[a] === '(') {
        charge(b - a);
        const close = value[a] === '[' ? parseLinkLabel(state, a, false)
          : parseLinkDestination(value, a + 1, b).pos;
        if (close !== b - 1 || (value[a] === '(' && value[close] !== ')')) return;
        a++;
        b--;
      }
      read(a, b);
    }
    let from = 0;
    for (let i = value.indexOf('['); i >= 0; i = value.indexOf('[', i)) {
      const stop = parseLinkLabel(state, i, false);
      if (stop < 0) {
        // An incomplete label cannot own a trustworthy continuation.
        read(from, i);
        return;
      }
      if (value[stop + 1] !== '(') {
        if (scheme(value.slice(i + 1, stop))) {
          read(from, i);
          label(i + 1, stop);
          from = stop + 1;
        }
        i = stop + 1;
        continue;
      }
      read(from, i);
      const start = spaces(stop + 2);
      const dest = parseLinkDestination(value, start, end);
      let pos = spaces(dest.ok ? dest.pos : start);
      const title = dest.ok && pos > dest.pos ? parseLinkTitle(value, pos, end) : null;
      const close = title?.ok ? spaces(title.pos) : pos;
      if ((dest.ok || value[start] === ')') && value[close] === ')') {
        label(i + 1, stop);
        if (dest.ok) read(start, dest.pos);
        if (title?.ok) read(pos + 1, title.pos - 1);
        from = i = close + 1;
      } else {
        // Invalid or over-nested destination. Add nothing to this
        // occurrence. Resume after its word, without borrowing a closing
        // delimiter or searching inside it for another link.
        pos = start;
        while (pos < end && !/\s/.test(value[pos])) pos++;
        from = i = pos;
      }
    }
    read(from, end);
  }
  if (context === 'text' && text.includes('[')) {
    for (let from = 0; from < text.length;) {
      const next = text.indexOf('\n', from);
      const end = next < 0 ? text.length : next;
      const value = text.slice(from, end);
      if (value.includes('[')) line(value, from);
      else scan(value, from, 0, false, true);
      from = end + 1;
    }
  } else scan(text, 0, 0, false, context !== 'field');
  return tokens;
}
