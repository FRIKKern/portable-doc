// SPDX-License-Identifier: Apache-2.0
// fromPodfile: a CocoaPods Podfile as an iOS dependency doc, read as text: no line is evaluated, CocoaPods
// never runs, and no git, path or podspec source is read or fetched. Read: platform :ios, '…'; source '…';
// flags (use_frameworks!, inhibit_all_warnings!, inherit! …); workspace and project; pod 'Name',
// constraints… with options (:git, :branch, :tag, :commit, :path, :podspec, :subspecs, :configurations, …);
// target and abstract_target … do … end blocks nested by do/end; a call carried on over lines ending in a
// comma or an open bracket; and # comments (the lines right above a pod, or after it on its line: its note).
// pre_install, post_install, pre_integrate and post_integrate hooks are kept as code, never run; any other
// Ruby line (and what is inside its block) is kept as written in an "Evaluated at runtime" list, one notice.
// Written: the file name as the title; a facts table (platform, sources, flags, workspace, project); per
// target a heading, nested under its abstract target, its own settings and a pods table (pod, constraint,
// source, subspecs, note). A user or password in an address, and a value whose name holds KEY, TOKEN, SECRET
// or PASSWORD, show as (hidden). Every line is charged to the import's work meter (import-work.js) before it
// is read, every target before it is opened and every table before it is written.

import { call, tokens } from './brewfile-import.js';
import { hideSecrets } from './composer-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'podfile_runtime';
const CUT = "The rest of this Podfile was not read: the import's work budget ran out.";
const HIDDEN = '(hidden)';
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HOOKS = new Set(['pre_install', 'post_install', 'pre_integrate', 'post_integrate']);
const WORDS = new Set(['pod', 'platform', 'source', 'workspace', 'project']);
const SOURCE_KEYS = ['git', 'branch', 'tag', 'commit', 'path', 'podspec'];
const HEAD = ['Pod', 'Constraint', 'Source', 'Subspecs', 'Note'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const depthOf = (tk) => tk.reduce((n, [k, v]) => n + (k !== 'p' ? 0 : '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0), 0);
const goesOn = (o) => o.depth > 0 || o.tk.at(-1)?.[0] === 'p' && (o.tk.at(-1)[1] === ',' || o.tk.at(-1)[1] === '=>');
// Arguments after a word that takes no name first (platform :ios, '15.0' / use_frameworks! :linkage => :static).
const args = (tk) => call([['s', ''], ['p', ','], ...tk]);
const PAIRS = { '(': ')', '[': ']', '{': '}', '<': '>' };
const REGEX_KEYWORDS = new Set(['if', 'unless', 'while', 'until', 'when', 'and', 'or', 'not', 'return', 'yield', 'case', 'in', 'then', 'else', 'elsif', 'do', 'begin', 'rescue']);
const SCHEME_SEP = /^([\x00-\x20]*)(?:(https?:)([/\\]+)|((?:[a-z][a-z0-9+.-]{0,30}:)?[/\\]{2,}))/i;
const TEXT_SCHEME = /(?:h[\t\n\r]*t[\t\n\r]*t[\t\n\r]*p(?:[\t\n\r]*s)?[\t\n\r]*:[\t\n\r]*[/\\][/\\\t\n\r]*|[a-z][a-z0-9+.-]{0,30}:\/[\t\n\r]*\/[/\t\n\r]*)/i;
// Start a relative URL at a text or Ruby delimiter, never at the inner slashes of a path.
const RELATIVE_SCHEME = /(?:^|(?<=[\s"'`<({[=,:;!|])|(?<=%[qQwWiIrsx]?[^\w\s]))[/\\][\t\n\r]*[/\\][/\\\t\n\r]*/;
const TEXT_PREFIX = `(?:${TEXT_SCHEME.source}|${RELATIVE_SCHEME.source})`;
const TEXT_URL_HEAD = new RegExp(`^${TEXT_PREFIX}`, 'i');
const TEXT_URL = new RegExp(String.raw`${TEXT_PREFIX}(?:[^ "'` + '`' + String.raw`<>/?#\t\n\r]|[\t\n\r](?!${TEXT_PREFIX}))*`, 'gi');
const URL_SCHEMES = new RegExp(String.raw`([\t\n\r]?)(${TEXT_SCHEME.source})`, 'gi');

const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;
const OPERATOR = /(?:=>|\|\|=|&&=|\+=|=(?![=~])|:(?!:))/y;
// These characters cannot be Ruby literal delimiters or introduce an escape or interpolation.
const LITERAL_TEXT = /[A-Za-z0-9_ \t]+/y;
const OPEN_GROUP = new Set(['[', '(', '{']);
const CLOSE_GROUP = new Set([']', ')', '}']);
const REGEX_FLAG = /[imxoensu]/;
// A command regex can be followed by a separator, a closing delimiter or an operator.
const REGEX_FOLLOWER = /(?![\t\v\f\r ]+["'`])(?:[\t\v\f\r #;,.})\]+*%&|^<>?:-]|[!=][=~]|=>|\\?$)/y;
const REGEX_PREFIX_END = /[^/\\#[\]}]*[\[}]/y;
const PATH_SUFFIX = /(?:[./-][A-Za-z0-9_./-]+)?(?:\?[A-Za-z0-9_.~%&=+/-]+)?[ \t]*["'`]/y;
const FIRST_HASH_LABEL = /[ \t]*[A-Za-z_][A-Za-z0-9_]*:[ \t]*/y;
const HASH_DIVISION_END = /\/[imxoensu]*}[ \t]*}[ \t]*;/y;

// Read a Ruby percent literal's delimiter and mode, or return null for a modulo operator.
function percentLiteral(s, i) {
  const type = s[i + 1];
  const typed = type !== undefined && 'qQwWiIrsx'.includes(type);
  const start = i + (typed ? 2 : 1);
  const open = s[start];
  if (open === undefined || /[\sA-Za-z0-9_]/.test(open)) return null;
  if (!typed && i > 0 && /[A-Za-z0-9_)\]}"']/.test(s[i - 1])) return null;
  return {
    start,
    open: PAIRS[open] ? open : undefined,
    close: PAIRS[open] ?? open,
    depth: 1,
    interpolate: !typed || 'QWIxr'.includes(type),
    flags: type === 'r',
  };
}

function regexContext(s, i) {
  let p = i - 1;
  while (p >= 0 && (s[p] === ' ' || s[p] === '\t')) p--;
  if (p < 0) return 'literal';
  const prev = s[p];
  if ('([,{;=~!?:&|+-*<>^%/'.includes(prev)) return 'literal';
  if (/[A-Za-z0-9_?!]/.test(prev)) {
    if (p === i - 1) return false;
    let start = p;
    while (start > 0 && /[A-Za-z0-9_?!]/.test(s[start - 1])) start--;
    const word = s.slice(start, p + 1);
    if (/^\d/.test(word)) return false;
    if (REGEX_KEYWORDS.has(word)) return 'literal';
    if (i + 1 < s.length && s[i + 1] !== ' ' && s[i + 1] !== '\t') return 'command';
  }
  return false;
}

const charLiteral = (s, i) => (i === 0 || !/[A-Za-z0-9_?!)\]}"']/.test(s[i - 1])) && i + 1 < s.length && !/\s/.test(s[i + 1]);

// Scan Ruby and each interpolation with the same literal rules. Record each literal as one token in
// its parent expression so redaction can jump over it even when it contains an arbitrarily deep expression.
function scanRuby(s, scopes) {
  const root = { expression: true, depth: 1, tokens: scopes && [] };
  if (scopes) scopes.push(root.tokens);
  const stack = [root];
  const lastSlash = s.lastIndexOf('/');
  let regex = null;
  const retryBudget = Math.max(s.length * 2, 1024);
  let retrySteps = 0;
  let lastClassEnd;
  let comment = false;
  let rootGroup;
  let i = 0;
  const pushLiteral = (frame, start, kind, literal) => {
    literal.at = start;
    if (frame.tokens) {
      literal.token = { kind, start, end: s.length, bodyStart: (literal.start ?? start) + 1 };
      frame.tokens.push(literal.token);
    }
    stack.push(literal);
  };
  const checkpoint = (frame) => ({
    frame, depth: frame.depth, tokensLength: frame.tokens?.length,
    token: frame.token && { bodyEnd: undefined, interpolated: undefined, staticSpans: undefined, ...frame.token },
    spansLength: frame.token?.staticSpans?.length,
  });
  const retryAsDivision = () => {
    const { start, level, frames, scopesLength, limit } = regex;
    // Only one slash is speculative at a time. Charge the replay to the line's budget
    // and restore just the existing frames it reached.
    retrySteps += Math.min(i, limit) - start;
    stack.length = level - frames.length;
    for (let n = frames.length - 1; n >= 0; n--) {
      const { frame, depth, tokensLength, token, spansLength } = frames[n];
      frame.depth = depth;
      if (frame.tokens) frame.tokens.length = tokensLength;
      if (token) {
        if (token.staticSpans) token.staticSpans.length = spansLength;
        Object.assign(frame.token, token);
      }
      stack.push(frame);
    }
    if (scopes) {
      scopes.length = scopesLength;
      stack.at(-1).tokens.push({ kind: '/', start, end: start + 1 });
    }
    rootGroup = regex.rootGroup;
    // Resume after this slash. Later command slashes may still open regexes.
    i = start + 1;
    regex = null;
  };
  while (i < s.length || regex) {
    const c = s[i];
    // Reaching the root is provisional until the surrounding groups and any
    // trailing quotes in this statement also balance.
    if (regex && stack.length === 1 && !rootGroup && (c === ';' || c === '#' || c === undefined)) regex = null;
    if (regex && i >= regex.limit) {
      retryAsDivision();
      continue;
    }
    if (i === s.length) break;
    const frame = stack[stack.length - 1];
    const candidate = regex?.literal;
    let literal;
    let context;
    if (c === '\\') {
      const end = Math.min(i + 2, s.length);
      frame.tokens?.push({ kind: 'escape', start: i, end });
      i = end;
    } else if (frame.slash && c === '[') {
      frame.inClass = true;
      i++;
    } else if (frame.slash && c === ']') {
      frame.inClass = false;
      i++;
    } else if (c === frame.close && !frame.inClass && (!frame.open || --frame.depth === 0)) {
      stack.pop();
      if (frame.token) frame.token.bodyEnd = i;
      i++;
      const input = regex?.input ?? s;
      if (frame.flags) {
        const flag = frame === candidate ? REGEX_FLAG : /[a-z]/i;
        while (i < input.length && flag.test(input[i])) i++;
      }
      if (frame.token) frame.token.end = i;
      if (frame === candidate) {
        REGEX_FOLLOWER.lastIndex = i;
        if (!REGEX_FOLLOWER.test(s)) {
          retryAsDivision();
          continue;
        }
        // A URL or other path can look like regex flags followed by a method or
        // subtraction. When that suffix runs into the original quote, use division.
        PATH_SUFFIX.lastIndex = i;
        if (frame.afterBrace && /["'`]/.test(frame.stringClose) && PATH_SUFFIX.test(input)
            && s[PATH_SUFFIX.lastIndex - 1] === frame.stringClose) {
          retryAsDivision();
          continue;
        }
      }
      if (regex) {
        // A slash that crossed the interpolation brace may belong to outer literal text.
        // Keep its checkpoint until every enclosing frame has closed.
        if (frame === candidate && !frame.afterBrace) regex = null;
        else if (stack.length === regex.level - regex.frames.length) regex.frames.push(checkpoint(stack.at(-1)));
      }
      if (frame.expression && stack.at(-1).token) stack.at(-1).token.bodyStart = i;
    } else if (frame.interpolate && c === '#' && s[i + 1] === '{') {
      if (frame.token) {
        const token = frame.token;
        token.interpolated = true;
        if (token.bodyStart < i) (token.staticSpans ??= []).push([token.bodyStart, i]);
        token.bodyStart = undefined;
      }
      const tokens = scopes && [];
      if (scopes) scopes.push(tokens);
      stack.push({ open: '{', close: '}', depth: 1, expression: true, tokens, stringClose: frame.close });
      i += 2;
    } else if (!frame.expression) {
      if (c === frame.open) frame.depth++;
      if (frame.bracesLeft && !frame.inClass && c === '}') {
        frame.afterBrace = true;
        frame.bracesLeft--;
      }
      LITERAL_TEXT.lastIndex = i;
      i = LITERAL_TEXT.test(regex?.input ?? s) ? LITERAL_TEXT.lastIndex : i + 1;
    } else if (c === '"' || c === "'" || c === '`') {
      pushLiteral(frame, i++, c, { close: c, interpolate: c !== "'" });
    } else if (c === '%' && (literal = percentLiteral(s, i))) {
      pushLiteral(frame, i, '%', literal);
      i = literal.start + 1;
    } else if (c === '/' && (context = regexContext(s, i)) && (context === 'literal' || retrySteps < retryBudget && i < lastSlash)) {
      const speculative = context === 'command' && !regex;
      REGEX_PREFIX_END.lastIndex = i + 1;
      if (speculative && REGEX_PREFIX_END.test(s)) {
        const end = REGEX_PREFIX_END.lastIndex;
        // Reject an unclosable class or plain outer text followed by its delimiter.
        let division = s[end - 1] === '[' && end > (lastClassEnd ??= s.lastIndexOf(']'));
        const { stringClose } = frame;
        if (s[end - 1] === '}' && frame.depth === 1 && stringClose) {
          if (stringClose !== '}' && stringClose !== '/') {
            LITERAL_TEXT.lastIndex = end;
            const afterText = LITERAL_TEXT.test(s) ? LITERAL_TEXT.lastIndex : end;
            division = s[afterText] === stringClose;
          } else if (stringClose === '}' && stack.length === 3 && rootGroup?.close === '}') {
            // A regex here would spend both braces closing the interpolation and
            // percent literal, leaving the hash itself open at `;`.
            HASH_DIVISION_END.lastIndex = end;
            FIRST_HASH_LABEL.lastIndex = rootGroup.at + 1;
            division = HASH_DIVISION_END.test(s) && FIRST_HASH_LABEL.test(s) && FIRST_HASH_LABEL.lastIndex === stack[1].at;
          }
        }
        if (division) {
          frame.tokens?.push({ kind: '/', start: i, end: i + 1 });
          i++;
          continue;
        }
      }
      literal = { close: '/', interpolate: true, slash: true, flags: true };
      if (speculative) {
        const { depth, stringClose } = frame;
        const limit = Math.min(s.length, i + retryBudget - retrySteps);
        regex = { literal, start: i, level: stack.length, frames: [checkpoint(frame)], scopesLength: scopes?.length, rootGroup,
          limit, input: limit === s.length ? s : s.slice(0, limit) };
        if (stringClose) {
          literal.stringClose = stringClose;
          literal.bracesLeft = depth;
        }
      }
      pushLiteral(frame, i++, 'regex', literal);
    } else if (c === '?' && charLiteral(s, i)) {
      const end = Math.min(i + (s[i + 1] === '\\' ? 3 : 2), s.length);
      frame.tokens?.push({ kind: 'char', start: i, end });
      i = end;
    } else if (c === '#') {
      if (frame === root) {
        if (regex) {
          retryAsDivision();
          continue;
        }
        if (!scopes) return i;
        // Runtime comments can contain secret assignments too. Keep their tokens out of code groups.
        if (!comment) scopes.push((root.tokens = []));
        comment = true;
        i++;
      } else {
        if (!regex) break;
        retryAsDivision();
      }
    } else {
      if (c === frame.open) frame.depth++;
      if (lastSlash !== -1 && frame === root && !comment) {
        // Each checkpoint can restore the group stack even after several pops.
        if (OPEN_GROUP.has(c)) rootGroup = { at: i, close: PAIRS[c], parent: rootGroup };
        else if (c === rootGroup?.close) rootGroup = rootGroup.parent;
        else if (regex && CLOSE_GROUP.has(c)) {
          retryAsDivision();
          continue;
        }
      }
      if (!frame.tokens || c === ' ' || c === '\t') {
        i++;
        continue;
      }
      // Consume identifiers and operators as units. Keep ::, == and =~ from becoming labels or assignments.
      WORD.lastIndex = OPERATOR.lastIndex = i;
      const word = (i === 0 || !/[A-Za-z0-9_]/.test(s[i - 1])) && WORD.test(regex?.input ?? s);
      const op = !word && OPERATOR.exec(s)?.[0];
      const other = !word && !op && (c === ':' && s[i + 1] === ':' || c === '=' && /[=~]/.test(s[i + 1] ?? ''));
      const end = word ? WORD.lastIndex : i + (op?.length || (other ? 2 : 1));
      frame.tokens.push({ kind: word ? 'word' : op || (other ? 'other' : c), start: i, end });
      i = end;
    }
  }
  return stack[1]?.at ?? i;
}

// Normalize [\t\n\r] and URL separators before hiding authority userinfo up to the last @ (before [/?#]) as (hidden)@.
// Shared across addresses, pod notes, option values, and runtime text. Returns [text, tainted].
function scrubAuthority(s) {
  const flat0 = s.replace(/[\t\n\r]/g, '');
  let out = flat0;
  let tainted = flat0 !== s || /[\x00-\x1f\x7f]/.test(flat0);
  const m = SCHEME_SEP.exec(out);
  if (m) {
    const head = m[0];
    if ((m[3] && m[3] !== '//') || (m[4] && !/^(?:[a-z][a-z0-9+.-]{0,30}:)?\/\/$/i.test(m[4]))) tainted = true;
    const rest = out.slice(head.length);
    const end = rest.search(/[/?#]/);
    const at = (end === -1 ? rest : rest.slice(0, end)).lastIndexOf('@');
    if (at !== -1) {
      out = `${head}${HIDDEN}@${rest.slice(at + 1)}`;
      tainted = true;
    }
  }
  return [out, tainted];
}

function scrubUrl(s) {
  // Keep a control character between two URLs from joining their schemes and paths.
  let seen = false;
  const separated = s.replace(URL_SCHEMES, (match, gap, scheme) => {
    const before = seen;
    seen = true;
    return before && gap ? ` ${scheme}` : match;
  });
  const scrubbed = scrubUrlsInText(separated);
  const [out, tainted] = scrubAuthority(scrubbed);
  const hidden = hideText(out);
  return [hidden, tainted || separated !== s || scrubbed !== separated || hidden !== out];
}

function scrubUrlsInText(text) {
  if (!text.includes('@')) return text;
  return text.replace(TEXT_URL, (m) => {
    if (!m.includes('@')) return m;
    let end = m.length;
    while (end > 0 && '\t\n\r'.includes(m[end - 1])) end--;
    return scrubAuthority(m.slice(0, end))[0] + m.slice(end);
  });
}

const hideText = (s, opts) => hideSecrets(scrubUrlsInText(s), opts);

// Pair delimiters and cache the end of every chain of adjacent indexers. Looking up a secret key
// in an unassigned chain such as settings[:KEY][:KEY]... then takes constant time per key.
function pairGroups(tokens) {
  const groups = [];
  for (let i = 0; i < tokens.length; i++) {
    const { kind } = tokens[i];
    if (OPEN_GROUP.has(kind)) groups.push(i);
    else if (PAIRS[tokens[groups.at(-1)]?.kind] === kind) tokens[groups.pop()].close = i;
  }
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];
    if (token.kind === '[' && token.close !== undefined) token.chainEnd = tokens[token.close + 1]?.chainEnd ?? token.close;
  }
}

const quoted = (token) => token.kind === '"' || token.kind === "'";
const quotedValue = (token) => quoted(token) || token.kind === '`';
const mask = (quote) => `${quote}${HIDDEN}${quote}`;

// Keep array delimiters and commas. Mask the entire expression of each leaf element, including
// calls or nested hashes that could contain sensitive text in more than one token.
function maskArray(tokens, start, depth, edits) {
  let i = start;
  let element = i;
  const hideElement = () => {
    if (element === i) return;
    const first = tokens[element];
    const quote = element + 1 === i && quotedValue(first) ? first.kind : '"';
    edits.set(first.start, { end: tokens[i - 1].end, text: mask(quote) });
  };
  while (i < tokens.length) {
    const token = tokens[i];
    if (token.kind === '[' && i === element) {
      depth++;
      element = ++i;
    } else if (token.kind === ',' || token.kind === ']') {
      hideElement();
      element = ++i;
      if (token.kind === ']' && --depth === 0) break;
    } else {
      i = (token.close ?? i) + 1;
    }
  }
  hideElement();
  return { next: i, depth };
}

function secretValueAt(line, tokens, i) {
  const key = tokens[i];
  if (key.kind !== 'word' && (!quoted(key) || key.interpolated)) return null;
  let op = i + 1;
  if (tokens[op]?.kind === ']') {
    if (tokens[op + 1]?.kind === '[') op = (tokens[op + 1].chainEnd ?? op) + 1;
    else op++;
  }
  const operator = tokens[op];
  const value = tokens[op + 1];
  if (!operator || !value) return null;
  if (operator.kind === ':') {
    // A Ruby label has no gap before its colon. Quoted labels follow a call or hash delimiter.
    if (op !== i + 1 || operator.start !== key.end || (quoted(key) && !['{', '(', ','].includes(tokens[i - 1]?.kind))) return null;
  } else if (!['=', '=>', '||=', '&&=', '+='].includes(operator.kind)) return null;
  if (!quotedValue(value) && value.kind !== '%' && value.kind !== '[') return null;
  const name = quoted(key) ? line.slice(key.start + 1, key.end - 1) : line.slice(key.start, key.end);
  return SECRET.test(name) ? op + 1 : null;
}

function maskUrlSpan(line, start, end, edits) {
  if (start === undefined || start >= end) return;
  const inner = line.slice(start, end);
  if (inner.includes('@') && SCHEME_SEP.test(inner.replace(/[\t\n\r]/g, ''))) {
    edits.set(start, { end, text: scrubUrl(inner)[0] });
  }
}

// Find a URL whose authority reaches the end of a static span. A leading URL can
// contain spaces in userinfo, as in a literal without interpolation.
function trailingAuthority(text) {
  if (!text.includes('/') && !text.includes('\\')) return null;
  const compact = text.replace(/[\t\n\r]/g, '');
  const head = SCHEME_SEP.exec(compact)?.[0];
  if (head && !/[/?#]/.test(compact.slice(head.length))) {
    let start = 0;
    for (let n = 0; n < head.length; start++) if (!'\t\n\r'.includes(text[start])) n++;
    return { start, leading: true };
  }
  for (const match of text.matchAll(TEXT_URL)) {
    if (match.index + match[0].length === text.length) {
      return { start: match.index + TEXT_URL_HEAD.exec(match[0])[0].length, leading: false };
    }
  }
  return null;
}

// Cache the last @ reachable from each span before the authority ends. Even a literal
// with many false URL starts only scans its static text once per delimiter rule.
function authorityTails(line, spans, stop) {
  const tails = [];
  let tail;
  for (let i = spans.length - 1; i > 0; i--) {
    const [start, end] = spans[i];
    const text = line.slice(start, end);
    const boundary = text.search(stop);
    if (boundary >= 0) tail = undefined;
    if (!tail) {
      const at = (boundary < 0 ? text : text.slice(0, boundary)).lastIndexOf('@');
      if (at >= 0) tail = { span: i, at: start + at };
    }
    tails[i - 1] = tail;
  }
  return tails;
}

function maskLiteralUrls(line, token, edits, cuts) {
  const end = token.bodyEnd ?? token.end;
  const spans = token.staticSpans;
  if (!spans) {
    maskUrlSpan(line, token.bodyStart, end, edits);
    return;
  }
  if (token.bodyStart < end) spans.push([token.bodyStart, end]);
  let leadingTails;
  let embeddedTails;
  let start = spans[0]?.[0];
  for (let i = 0; i < spans.length; i++) {
    const spanEnd = spans[i][1];
    const authority = i + 1 < spans.length && trailingAuthority(line.slice(start, spanEnd));
    const tail = authority && (authority.leading
      ? (leadingTails ??= authorityTails(line, spans, /[/?#]/))[i]
      : (embeddedTails ??= authorityTails(line, spans, /[ "'`<>/?#]/))[i]);
    if (tail) {
      const { span: lastSpan, at } = tail;
      const userinfo = start + authority.start;
      maskUrlSpan(line, start, userinfo, edits);
      let replacement = HIDDEN;
      for (let j = i; j <= lastSpan; j++) {
        const [from, to] = spans[j];
        const first = j === i ? userinfo : from;
        const last = j === lastSpan ? at : to;
        if (first < last) {
          edits.set(first, { end: last, text: replacement });
          replacement = '';
        }
        // Keep the generic URL pass from treating the Ruby expression as userinfo.
        if (j < lastSpan) cuts.add(to);
        if (j > i) cuts.add(from);
      }
      // The rest of this span may lead into another interpolated authority.
      i = lastSpan - 1;
      start = at + 1;
      continue;
    }
    maskUrlSpan(line, start, spanEnd, edits);
    start = spans[i + 1]?.[0];
  }
}

const hideCodeText = (s) => hideText(s, { code: true });

// Match secret assignments in each Ruby expression, including interpolations, before generic redaction.
function quiet(line, state) {
  const scopes = [];
  scanRuby(line, scopes);
  const edits = new Map();
  const cuts = new Set();
  const hasUserinfo = line.includes('@');
  for (const tokens of scopes) {
    pairGroups(tokens);
    const root = tokens === scopes[0];
    let i = 0;
    if (root && state.depth) ({ next: i, depth: state.depth } = maskArray(tokens, i, state.depth, edits));
    while (i < tokens.length) {
      const at = secretValueAt(line, tokens, i);
      if (at === null) {
        const token = tokens[i];
        if (hasUserinfo && (quotedValue(token) || token.kind === '%')) maskLiteralUrls(line, token, edits, cuts);
        i++;
        continue;
      }
      const value = tokens[at];
      if (value.kind === '[') {
        const { next, depth } = maskArray(tokens, at + 1, 1, edits);
        if (root) state.depth = depth;
        i = next;
      } else {
        edits.set(value.start, { end: value.end, text: mask(quotedValue(value) ? value.kind : '"') });
        i = at + 1;
      }
    }
  }
  if (!edits.size && !cuts.size) return hideCodeText(line);
  let out = '';
  let chunk = '';
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const edit = edits.get(i);
    const cut = cuts.has(i);
    if (!edit && !cut) continue;
    chunk += line.slice(start, i);
    start = i;
    if (cut) {
      out += hideCodeText(chunk);
      chunk = '';
    }
    if (edit) {
      chunk += edit.text;
      start = edit.end;
      i = start - 1;
    }
  }
  return out + hideCodeText(chunk + line.slice(start));
}
const codeOf = (bare) => bare.slice(0, scanRuby(bare)).trimEnd();
// Where a trailing do (with optional |args|) starts on an already comment-stripped, right-trimmed line, else null.
function doIn(s) {
  if (!s) return null;
  let end = s.length;
  if (s.endsWith('|')) {
    const open = s.lastIndexOf('|', end - 2);
    if (open === -1) return null;
    end = s.slice(0, open).trimEnd().length;
  }
  const at = end - 3;
  return at >= 0 && s.startsWith('do', at + 1) && /\s/.test(s[at]) ? at : null;
}
const BLOCK_WORD = /^(?:if|unless|case|while|until|begin|def|class|module|for)\b/;
const doAt = (bare) => (bare.includes('do') ? doIn(codeOf(bare)) : null);
const opens = (bare) => BLOCK_WORD.test(bare) || doAt(bare) !== null;

const hideValue = (s) => (SCHEME_SEP.test(s.replace(/[\t\n\r]/g, '')) ? scrubUrl(s)[0] : hideText(s));
const shown = ([k, v]) => (SECRET.test(k) ? HIDDEN : hideValue(v.text));

// Scrub collection values before call() flattens them, while each scalar still has its own boundary.
function scrubCollectionTokens(tk) {
  const out = [];
  let hashes = 0;
  let arrays = 0;
  for (let i = 0; i < tk.length; i++) {
    const cur = tk[i];
    if (cur[0] === 'p') {
      if (cur[1] === '{') hashes++;
      else if (cur[1] === '}') hashes--;
      else if (cur[1] === '[') arrays++;
      else if (cur[1] === ']') arrays--;
    } else if (hashes > 0) {
      let key = null;
      let valAt = -1;
      if (cur[0] === 'k') {
        key = cur[1];
        valAt = i + 1;
      } else if ((cur[0] === 's' || cur[0] === 'y') && tk[i + 1]?.[0] === 'p' && tk[i + 1][1] === '=>') {
        key = cur[1];
        valAt = i + 2;
      }
      if (key !== null && valAt < tk.length && 'synw'.includes(tk[valAt][0])) {
        for (let j = i; j < valAt; j++) out.push(tk[j]);
        const val = tk[valAt];
        out.push([val[0], SECRET.test(key) ? HIDDEN : hideValue(val[1])]);
        i = valAt;
        continue;
      }
    }
    out.push(arrays > 0 && 'synw'.includes(cur[0]) ? [cur[0], hideValue(cur[1])] : cur);
  }
  return out;
}

// An address as inline nodes: a link when it is http(s), safe and holds no credentials or control chars; else text, credentials hidden.
function address(s) {
  const [out, tainted] = scrubUrl(s);
  const href = !tainted && /^https?:\/\//i.test(out) ? safeUrl(out) : null;
  return href ? [{ type: 'link', href, children: t(out) }] : t(out);
}

// Where a pod comes from, as inline nodes: git (with branch, tag or commit), a path or a podspec, never read.
function whence(opts) {
  const get = (k) => opts.find(([key]) => key === k)?.[1].text;
  const pin = ['branch', 'tag', 'commit'].filter(get).map((k) => `${k} ${hideValue(get(k))}`).join(', ');
  const more = pin ? t(` (${pin})`) : [];
  if (get('git')) return [...t('git '), ...address(get('git')), ...more];
  if (get('path')) return t(`path ${hideValue(get('path'))}`);
  if (get('podspec')) return [...t('podspec '), ...address(get('podspec'))];
  return more;
}

/**
 * A Podfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else "Podfile").
 * `limits` are the import's limits or its meter. Never throws, runs nothing, reads no file and fetches nothing.
 */
export function fromPodfile(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const facts = { Platform: [], Sources: [], Flags: [], Workspace: [], Project: [] };
  const root = { name: '', level: 1, settings: [], pods: [] };
  const targets = [root];
  const frames = [root];
  const hooks = [];
  const runtime = [];
  const notices = [];
  let note = [];
  let block = 0;
  let hook = null;
  let open = null;
  let stop = null;
  let runtimeAt = 0;
  let runtimeEnd = 0;
  const runtimeSecrets = { depth: 0 };
  const keep = (lines, line) => {
    if (line !== runtimeEnd + 1) runtimeSecrets.depth = 0;
    runtimeEnd = line + lines.length - 1;
    for (const l of lines) {
      if (!l.trim()) continue;
      runtimeAt ||= line;
      runtime.push(quiet(l, runtimeSecrets));
    }
    note = [];
  };
  // A setting: in the facts table at the top level, else under its target.
  const set = (key, value) => (frames.length > 1 ? frames.at(-1).settings.push(`${key === 'Flags' ? '' : `${key.toLowerCase()} `}${value}`) : facts[key].push(value));

  // A whole call read; one it cannot read is runtime code.
  function finish(o) {
    note = [];
    const tk = scrubCollectionTokens(o.tk);
    const got = o.word === 'pod' ? call(tk) : args(tk);
    const words = hideText(o.trail.join(' ') || o.note);
    const named = o.word === 'source' || o.word === 'workspace';
    if (!got || got.more.some((v) => v.kind !== 's' && v.kind !== 'y') || (named && (got.more.length !== 1 || got.opts.length))) return keep(o.lines, o.line);
    const opts = (list) => list.map((kv) => `${kv[0]}: ${shown(kv)}`).join('; ');
    const all = [...got.more.map((v) => hideValue(v.text)), opts(got.opts)].filter(Boolean).join(o.word === 'platform' ? ' ' : ', ');
    if (o.word === 'source') return void (frames.length > 1 ? frames.at(-1).settings.push(`source ${scrubUrl(got.more[0].text)[0]}`) : facts.Sources.push(got.more[0].text));
    if (o.word !== 'pod') return void set(o.word.endsWith('!') ? 'Flags' : o.word[0].toUpperCase() + o.word.slice(1), o.word.endsWith('!') ? flat(`${o.word} ${all}`) : all);
    if (got.more.some((v) => v.kind !== 's')) return keep(o.lines, o.line);
    const rest = got.opts.filter(([k]) => !SOURCE_KEYS.includes(k) && k !== 'subspecs');
    frames.at(-1).pods.push([
      code(got.name),
      t(got.more.map((v) => v.text).join(', ')),
      whence(got.opts),
      t(hideValue(got.opts.find(([k]) => k === 'subspecs')?.[1].text ?? '')),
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
    // Embedded CR stays horizontal whitespace, and still taints any address that contains it.
    const line = src.slice(at, end).replace(/\r$/, '').replaceAll('\r', '\t');
    at = end + 1;
    const bare = line.trim();
    if (hook) {
      hook.lines.push(quiet(line, hook.secrets));
      if (opens(bare)) hook.depth++;
      else if (/^end\b/.test(bare) && !--hook.depth) hook = null;
      continue;
    }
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
    const isComment = bare.startsWith('#');
    if (runtimeSecrets.depth && lineNo === runtimeEnd + 1 && (!bare || (isComment && !block))) runtimeEnd = lineNo;
    if (!bare) {
      note = [];
      continue;
    }
    if (block) {
      if (opens(bare)) block++;
      else if (/^end\b/.test(bare)) block--;
      keep([line], lineNo);
      continue;
    }
    if (isComment) {
      note.push(bare.replace(/^#+\s?/, '').trim());
      continue;
    }
    if (/^end\s*(?:#.*)?$/.test(bare) && frames.length > 1) {
      frames.pop(), (note = []);
      continue;
    }
    const word = /^([a-z_]+!?)(?=[\s"':]|$)/.exec(bare)?.[1];
    const doStart = doAt(bare);
    if (HOOKS.has(word) && doStart !== null) {
      const secrets = { depth: 0 };
      hooks.push((hook = { name: word, lines: [quiet(line, secrets)], depth: 1, secrets })), (note = []);
      continue;
    }
    const nest = (word === 'target' || word === 'abstract_target') && doStart !== null;
    const tk = (nest || WORDS.has(word) || word?.endsWith('!')) && tokens(bare.slice(word.length, nest ? doStart : bare.length));
    if (nest && tk) {
      const got = args(tk);
      if (got?.more.length === 1 && got.more[0].kind === 's' && !got.opts.length && meter.spend(CELL_WORK + got.more[0].text.length)) {
        const target = { name: `${word === 'target' ? 'Target' : 'Abstract target'} ${got.more[0].text}`, level: Math.min(6, frames.at(-1).level + 1), settings: [], pods: [] };
        targets.push(target), frames.push(target), (note = []);
        continue;
      }
      if (meter.over) {
        stop = lineNo;
        break;
      }
    }
    const opensBlock = doStart !== null || BLOCK_WORD.test(bare);
    if (!tk || nest || opensBlock) {
      if (opensBlock) block++;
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
  const rows = Object.entries(facts).filter(([, v]) => v.length);
  if (rows.length) {
    if (pay(CELL_WORK * 2 * (rows.length + 1) + rows.reduce((n, [, v]) => n + v.join().length, 0)))
      blocks.push({ type: 'table', head: [t('Field'), t('Value')], rows: rows.map(([k, v]) => [t(k), k === 'Sources' ? v.flatMap((s, i) => [...(i ? t(', ') : []), ...address(s)]) : t(v.join(', '))]) });
    else cut = true;
  }
  // A heading per target, then its settings and its pods table, charged row by row.
  const size = (cells) => cells.reduce((n, nodes) => n + nodes.reduce((m, x) => m + (x.value ?? x.children[0]?.value ?? '').length, 0), 0);
  for (const target of targets) {
    if (cut) break;
    if (target === root && !root.pods.length) continue;
    if (!pay(CELL_WORK * 2 + target.name.length + target.settings.join().length)) {
      cut = true;
      break;
    }
    blocks.push({ type: 'heading', level: Math.max(2, target.level), content: t(target.name || 'Pods for every target') });
    if (target.settings.length) blocks.push(para(`Settings: ${target.settings.join('; ')}`));
    const written = [];
    for (const row of target.pods) {
      if (!pay(CELL_WORK * HEAD.length + size(row))) {
        cut = true;
        break;
      }
      written.push(row);
    }
    if (written.length) blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows: written });
  }
  for (const { name, lines } of hooks) {
    if (cut || !pay(CELL_WORK * 2 + lines.reduce((n, l) => n + l.length + 1, 0))) {
      cut = true;
      break;
    }
    blocks.push({ type: 'heading', level: 2, content: t(`${name} hook`) }, para('Shown as written; CocoaPods would run it, this import did not.'), { type: 'code', lang: 'ruby', value: lines.join('\n') });
  }
  if (runtime.length && !cut) {
    if (!pay(CELL_WORK * runtime.length + runtime.reduce((n, l) => n + l.length, 0))) cut = true;
    else {
      blocks.push(
        { type: 'heading', level: 2, content: t('Evaluated at runtime') },
        para('These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.'),
        { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(l.trim()) })) },
      );
      notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Podfile words; listed under "Evaluated at runtime", never run` });
    }
  }
  if (stop !== null || cut) {
    blocks.push(para(CUT));
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, src.split('\n').length - from + 1));
  }
  return { doc: importMeta({ title: title || 'Podfile', blocks }), notices };
}
