// SPDX-License-Identifier: Apache-2.0
// Internal. Each reader sees its container, never an unbounded
// suffix of the document. Offsets into that container are UTF-16 indices.
import MarkdownIt from 'markdown-it';
import { MaskingRefused } from './url-mask-map.js';

// markdown-it emits no public inline offsets. Record its own UTF-16
// cursor at emission on this parser instance only. Link rules constrain
// pos..posMax to the label. Image rules push at ! and retain raw content.
const markdown = new MarkdownIt();
const labels = new WeakMap();
markdown.inline.State = class extends markdown.inline.State {
  push(type, tag, nesting) {
    const token = super.push(type, tag, nesting);
    if (type === 'link_open') labels.set(token, [this.pos - 1, this.posMax]);
    if (type === 'image') labels.set(token, [this.pos + 1]);
    return token;
  }
};
const syntax = new MarkdownIt('zero').enable(['escape', 'backticks']);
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
    if (token.level || !labels.has(token) || token.markup === 'autolink' || token.meta?.label) continue;
    const [open, stop = open + 1 + token.content.length] = labels.get(token);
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
  let lower = 0, upper = text.length, project = pos => pos;
  function charge(n, depth = 0) {
    if ((work -= n) < 0 || depth > 32) throw new MaskingRefused('masking_limit');
  }
  if (text.length > 2_000_000 || work > 16_000_000) throw new MaskingRefused('masking_limit');
  charge(text.length);
  function mark(start, end, kind) {
    if (start === end) return;
    start = project(start);
    end = project(end);
    // A nested field may narrow its caller's grant but cannot escape
    // it. In a Markdown link the grant is exactly the raw destination.
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < lower || end > upper || start < (tokens.at(-1)?.layers[0][0][1] ?? 0) || end < start)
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
        if (i + 1 < value.length && (!name || (authority && context !== 'connection'))) continue;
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

  function invalid() { throw new MaskingRefused('masking_boundary'); }

  // Read structure before URLs. Each grant is local to a single string,
  // destination or intervening piece of text, even inside embedded JSON.
  function containers(value, depth, origin) {
    charge(value.length, depth);
    function bounded(a, b) {
      if (a >= b) return;
      lower = origin(a);
      upper = origin(b);
      project = origin;
      scan(value.slice(a, b), a, depth, false, true);
    }

    // Walk the raw spelling to keep duplicate fields and escape widths.
    // Validate the complete container before allowing a result to escape.
    function json(start) {
      const stack = [];
      for (let i = start; i < value.length; i++) {
        const c = value[i];
        if (c === '{' || c === '[') {
          stack.push(c === '{' ? '}' : ']');
          charge(1, depth + stack.length);
        } else if (c === '}' || c === ']') {
          if (stack.pop() !== c) invalid();
          if (!stack.length) {
            try { JSON.parse(value.slice(start, i + 1)); } catch { invalid(); }
            return i + 1;
          }
        } else if (c === '"') {
          const end = closing(value, i);
          if (end < 0) invalid();
          const a = i + 1;
          let next = end + 1;
          while (/\s/.test(value[next])) next++;
          if (value[next] === ':') {
            i = end; // JSON key. The old pass still sees the entire input.
            continue;
          }
          let decoded;
          try { decoded = JSON.parse(value.slice(i, end + 1)); } catch { invalid(); }
          if (decoded.length === end - a) {
            containers(decoded, depth + Math.max(1, stack.length), pos => origin(a + pos));
          } else {
            const edges = new Uint32Array(decoded.length + 1);
            let pos = a;
            for (let j = 0; j < decoded.length; j++) {
              edges[j] = origin(pos);
              pos += value[pos] !== '\\' ? 1 : value[pos + 1] === 'u' ? 6 : 2;
            }
            if (pos !== end) invalid();
            edges[decoded.length] = origin(end);
            containers(decoded, depth + Math.max(1, stack.length), pos => edges[pos]);
          }
          if (!stack.length) return end + 1;
          i = end;
        }
      }
      invalid();
    }

    // Do not grant text around brackets. Validate unresolved links as
    // well as recognized tokens, since markdown-it falls back to text for
    // a broken destination or title. Only its emitted tokens and confirmed
    // reference definitions may grant new ownership.
    function links() {
      const inline = value.includes('](');
      const state = new syntax.inline.State(value, syntax, {}, []);
      const env = {}, blocks = [], definitions = new Map();
      if (value.includes(']:')) {
        markdown.block.parse(value, markdown, env, blocks);
        const lines = [0];
        for (let i = 0; i < value.length; i++) if (value[i] === '\n') lines.push(i + 1);
        for (const token of blocks) if (token.type === 'reference_definition') {
          let start = lines[token.map[0]];
          while (value[start] === ' ') start++;
          if (value[start] === '[') definitions.set(start, token.meta.label);
        }
      }
      function spaces(pos, newline = true) {
        while (value[pos] === ' ' || value[pos] === '\t' || (newline && /[\r\n]/.test(value[pos]))) pos++;
        return pos;
      }
      for (let i = value.indexOf('['); i >= 0; i = value.indexOf('[', i)) {
        const stop = parseLinkLabel(state, i, false);
        if (stop < 0) invalid();
        const key = definitions.get(i);
        i = stop + 1;
        const reference = value[i] === ':' && key && env.references[key];
        if (!reference && value[i] !== '(') continue;
        const start = spaces(i + 1);
        if (!reference && value[start] === ')') {
          i = start + 1;
          continue;
        }
        const dest = parseLinkDestination(value, start, value.length);
        if (!dest.ok) invalid();
        let close = spaces(dest.pos, !reference);
        if (close > dest.pos && /["'(]/.test(value[close])) {
          const title = parseLinkTitle(value, close, value.length);
          if (!title.ok) invalid();
          close = spaces(title.pos, !reference);
        }
        if (reference) {
          if (close < value.length && !/[\r\n]/.test(value[close])) invalid();
          if (reference.href === markdown.normalizeLink(dest.str) && !inline) bounded(start, dest.pos);
          i = close;
        } else {
          if (value[close] !== ')') invalid();
          i = close + 1;
        }
      }
      for (const [a, b] of destinations(value, charge)) bounded(a, b);
    }

    if (/^"\s*[[{]/.test(value) && closing(value, 0) === value.length - 1) {
      json(0);
      return;
    }
    let from = 0;
    const possibleLink = value.includes('](');
    function validArray(input, start) {
      try { return Array.isArray(JSON.parse(input.slice(start))); } catch { return false; }
    }
    const opening = /\[|\{(?=\s*")/g;
    const array = /(?:\[\s*)+(?:"|\{|(?:-?\d[\d.eE+-]*|null|true|false)\s*,)/y;
    for (let match; (match = opening.exec(value));) {
      const i = match.index;
      array.lastIndex = i;
      if (value[i] === '[' && (!array.test(value) || value[i - 1] === '!' ||
          (possibleLink && !validArray(value, i)))) {
        // A bracketed IPv6 address is URL syntax, not a Markdown label.
        if (!from && /^(?:[a-z][\w+.-]*:)?\/\/[^\s[\]]*\[[a-f\d.]*:[a-f\d:.]+\](?::\d+)?(?:[/?#][^\s[\]]*)?$/i.test(value))
          bounded(0, value.length);
        else if (!from) links();
        else invalid();
        return;
      }
      bounded(from, i);
      from = opening.lastIndex = json(i);
    }
    bounded(from, value.length);
  }
  if (context === 'text' && /[[{]/.test(text)) containers(text, 0, project);
  else scan(text, 0, 0, false, context !== 'field');
  return tokens;
}
