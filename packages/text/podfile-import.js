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
const U_WS_CP = String.raw`(?:0{0,4}(?:1[0-9a-fA-F]|20)|0{0,5}[0-9a-fA-F])`;
const ESC_WS_BODY = String.raw`(?:[abefnrstv]|[04](?:[0-3][0-7]|40)|(?:[0-3][0-7]|40|[0-7])(?![0-7])|x(?:[01][0-9a-fA-F]|20|[0-9a-fA-F](?![0-9a-fA-F]))|u00(?:[01][0-9a-fA-F]|20)|u\{[ \t]*${U_WS_CP}(?:[ \t]+${U_WS_CP})*[ \t]*\}|(?:c|C-)(?:\\[\x20-\x7e]|[\x20-\x3e\x40-\x5b\x5d-\x7e]))`;
const ESC_WS = String.raw`(?:\\${ESC_WS_BODY})`;
const URL_WS = String.raw`(?:[\x00-\x1f]|${ESC_WS})`;
const SEP_WS = String.raw`(?:[\x00-\x20]|${ESC_WS})`;
const SEP_CHAR = String.raw`(?:\\(?!${ESC_WS_BODY})|/)`;
const SEP_TAIL = String.raw`(?:${URL_WS}|${SEP_CHAR})*`;
const SCHEME_SEP_TAIL = String.raw`(?:${SEP_WS}*${SEP_CHAR})*`;
const HTTP_SEP = String.raw`(?:(?:${SEP_WS}*${SEP_CHAR})+\\?|\\)`;
const TEXT_SEP_TAIL = SEP_TAIL;
const SCHEME_SEP = new RegExp(
  `^((?:[\\x00-\\x20]|${ESC_WS})*)(?:(h${URL_WS}*t${URL_WS}*t${URL_WS}*p(?:${URL_WS}*s)?${URL_WS}*:)(${HTTP_SEP})|((?:[a-z][a-z0-9+.-]{0,30}:${SEP_WS}*)?${SEP_CHAR}${SEP_WS}*${SEP_CHAR}${SCHEME_SEP_TAIL}))`,
  'i',
);
const TEXT_SCHEME = new RegExp(
  `(?:h${URL_WS}*t${URL_WS}*t${URL_WS}*p(?:${URL_WS}*s)?${URL_WS}*:${HTTP_SEP}|[a-z][a-z0-9+.-]{0,30}:${SEP_WS}*/${SEP_WS}*/(?:${SEP_WS}*/)*${URL_WS}*)`,
  'i',
);
// Start a relative URL at a text or Ruby delimiter, never at the inner slashes of a path.
const RELATIVE_SCHEME = new RegExp(
  `(?:^|(?<=[\\s\\x00-\\x1f"'\`<({[=,:;!|])|(?<=%[qQwWiIrsx]?[^\\w\\s])|(?<=${ESC_WS}))${SEP_CHAR}${URL_WS}*${SEP_CHAR}${TEXT_SEP_TAIL}`,
);
const TEXT_PREFIX = `(?:${TEXT_SCHEME.source}|${RELATIVE_SCHEME.source})`;
const TEXT_URL_HEAD = new RegExp(`^${TEXT_PREFIX}`, 'i');
const TEXT_URL = new RegExp(
  `${TEXT_PREFIX}(?:[^ "'` + '`' + String.raw`<>/?#\x00-\x1f\\]|\\(?:\\|["'` + '`' + String.raw`]|(?![\\"'` + '`' + String.raw`]|${ESC_WS_BODY}))|${URL_WS}(?!${TEXT_SCHEME.source}))*`,
  'gi',
);
const URL_SCHEMES = new RegExp(`(${URL_WS}?)(${TEXT_SCHEME.source})`, 'gi');

// These characters cannot be Ruby literal delimiters or introduce an escape or interpolation.
const LITERAL_TEXT = /[A-Za-z0-9_ \t]+/y;
const CLASS_TEXT = /[^\]\\#"'`({]+/y;
const ASSIGN_OPS = new Set(['=', '=>', '||=', '&&=', '+=']);
const isOpenGroup = (c) => c === '[' || c === '(' || c === '{';
const isCloseGroup = (c) => c === ']' || c === ')' || c === '}';
const isWordChar = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || (cc >= 48 && cc <= 57) || cc === 95;
const isWordStart = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || cc === 95;
const isRegexFlag = (c) => c === 'i' || c === 'm' || c === 'x' || c === 'o' || c === 'e' || c === 'n' || c === 's' || c === 'u';
const isAsciiAlpha = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122);
// A command regex can be followed by a separator, closing delimiter, operator or post-expression keyword.
const REGEX_OP_FOLLOWER = /(?:[#;,.})\]+*&|^<>?-]|%(?![0-9A-Fa-f]{2}|\d+[A-Za-z_])|[!=][=~]|=>|::(?=[A-Za-z_])|\\?$)/y;
const REGEX_KW_FOLLOWER = /(?:if|unless|while|until|and|or|do|end|then|else|elsif|when|rescue|ensure|in)\b/y;
const REGEX_PREFIX_END = /[^/\\#[\]}]*[\[}]/y;
const PATH_SUFFIX = /(?:[./:%+,@~-][A-Za-z0-9_./:%+,@~=-]+)?(?:\?[^"'`}\r\n]*|(?:#[A-Za-z0-9_.~%!$&'()*+,;=:@/?-]*)?[ \t]*)["'`]/y;

function scanAuthInterp(st, start) {
  const cache = (st.authInterpEnd ??= new Map());
  const cached = cache.get(start);
  if (cached !== undefined) return cached;
  const { s } = st;
  const len = s.length;
  const mode = [{ expr: true, depth: 1, literalEnd: undefined }];
  let p = start + 2;
  let scanned = 2;
  while (p < len && mode.length > 0) {
    const top = mode[mode.length - 1];
    const c = s[p];
    if (c === '\\') {
      const next = Math.min(p + 2, len);
      scanned += next - p;
      p = next;
    } else if (top.expr) {
      if (c === '{') {
        top.depth++;
        p++;
        scanned++;
      } else if (c === '}') {
        if (--top.depth === 0) mode.pop();
        p++;
        scanned++;
      } else if (c === '"' || c === "'" || c === '`') {
        mode.push({ expr: false, open: undefined, close: c, depth: 1, interpolate: c !== "'", slash: false, flags: false, inClass: false });
        p++;
        scanned++;
      } else if (c === '%') {
        const lit = percentLiteral(s, p);
        if (lit) {
          mode.push({ expr: false, open: lit.open, close: lit.close, depth: 1, interpolate: lit.interpolate, slash: false, flags: lit.flags, inClass: false });
          const next = lit.start + 1;
          scanned += next - p;
          p = next;
        } else {
          p++;
          scanned++;
        }
      } else if (c === '?' && charLiteral(s, p)) {
        const next = Math.min(p + (s[p + 1] === '\\' ? 3 : 2), len);
        top.literalEnd = next;
        scanned += next - p;
        p = next;
      } else if (c === '/' && regexContext(s, p, top.literalEnd) === 'literal') {
        mode.push({ expr: false, open: undefined, close: '/', depth: 1, interpolate: true, slash: true, flags: true, inClass: false });
        p++;
        scanned++;
      } else if (c === '#') {
        cache.set(start, -1);
        st.retrySteps += scanned;
        return -1;
      } else {
        p++;
        scanned++;
      }
    } else if (top.slash && c === '[') {
      top.inClass = true;
      p++;
      scanned++;
    } else if (top.slash && c === ']') {
      top.inClass = false;
      p++;
      scanned++;
    } else if (top.open && c === top.open && !top.inClass) {
      top.depth++;
      p++;
      scanned++;
    } else if (c === top.close && !top.inClass) {
      if (--top.depth === 0) {
        mode.pop();
        p++;
        scanned++;
        if (top.flags) {
          while (p < len && /[a-z]/i.test(s[p])) {
            p++;
            scanned++;
          }
        }
        if (mode.length > 0 && mode[mode.length - 1].expr) mode[mode.length - 1].literalEnd = p;
      } else {
        p++;
        scanned++;
      }
    } else if (top.interpolate && c === '#' && p + 1 < len && s[p + 1] === '{') {
      mode.push({ expr: true, depth: 1, literalEnd: undefined });
      p += 2;
      scanned += 2;
    } else {
      p++;
      scanned++;
    }
  }
  const res = mode.length === 0 ? p : -1;
  cache.set(start, res);
  st.retrySteps += scanned;
  return res;
}

function hasAuthorityAt(st, from, to, embedded) {
  const cache = (st.authorityAt ??= new Map());
  const key = from * 2 + (embedded ? 1 : 0);
  let at = cache.get(key);
  if (at === undefined) {
    const { s } = st;
    const len = s.length;
    at = -1;
    let scanned = 0;
    for (let p = from; p < len; ) {
      const c = s[p];
      if (c === '\\') {
        const next = s[p + 1];
        if (next === '#') break;
        const step = next === '\\' ? 2 : 1;
        p += step;
        scanned += step;
      } else if (c === '@') {
        at = p;
        break;
      } else if (c === '?' || c === '/') {
        break;
      } else if (c === '#') {
        if (p + 1 < len && s[p + 1] === '{') {
          const end = scanAuthInterp(st, p);
          if (end < 0) break;
          p = end;
        } else {
          break;
        }
      } else if (embedded && (c === ' ' || c === '"' || c === "'" || c === '`' || c === '<' || c === '>')) {
        break;
      } else {
        p++;
        scanned++;
      }
    }
    cache.set(key, at);
    if (scanned > 0) st.retrySteps += scanned;
  }
  return at !== -1 && at < to;
}

function pathSuffixEndAt(st, i) {
  const cache = (st.pathSuffixEnd ??= new Map());
  let end = cache.get(i);
  if (end !== undefined) return end;
  const { s } = st;
  PATH_SUFFIX.lastIndex = i;
  const ok = PATH_SUFFIX.test(s);
  end = ok ? PATH_SUFFIX.lastIndex : -1;
  cache.set(i, end);
  if (ok) st.retrySteps += end - i;
  return end;
}

function followsRegex(s, i, limit) {
  let j = i;
  while (j < limit && (s[j] === ' ' || s[j] === '\t' || s[j] === '\v' || s[j] === '\f' || s[j] === '\r')) j++;
  if (j === limit && limit < s.length) return -j;
  const ch = s[j];
  if (ch === undefined || ch === '}' || ch === ')' || ch === ']' || ch === ';' || ch === ',' || ch === '.' || ch === '#') return j;
  REGEX_OP_FOLLOWER.lastIndex = j;
  if (REGEX_OP_FOLLOWER.test(s)) return j;
  if (j === i) return -j;
  REGEX_KW_FOLLOWER.lastIndex = j;
  return REGEX_KW_FOLLOWER.test(s) ? j : -j;
}

// Read a Ruby percent literal's delimiter and mode, or return null for a modulo operator.
function percentLiteral(s, i) {
  const type = s[i + 1];
  const typed = type !== undefined && 'qQwWiIrsx'.includes(type);
  const start = i + (typed ? 2 : 1);
  if (start >= s.length) return null;
  const openCode = s.charCodeAt(start);
  if (openCode <= 32 || isWordChar(openCode)) return null;
  if (!typed && i > 0 && /[A-Za-z0-9_)\]}"']/.test(s[i - 1])) return null;
  const open = s[start];
  return makeLiteral(i, PAIRS[open] ? open : undefined, PAIRS[open] ?? open, !typed || 'QWIxr'.includes(type), type === 'r', false, undefined, start);
}

function regexContext(s, i, literalEnd) {
  let p = i - 1;
  while (p >= 0 && (s[p] === ' ' || s[p] === '\t')) p--;
  if (p < 0) return 'literal';
  if (literalEnd !== undefined && p + 1 === literalEnd) return false;
  const prev = s[p];
  if ('([,{;=~!?:&|+-*<>^%/'.includes(prev)) return 'literal';
  const prevCode = s.charCodeAt(p);
  if (isWordChar(prevCode) || prev === '?' || prev === '!') {
    if (p === i - 1) return false;
    let start = p;
    while (start > 0) {
      const cc = s.charCodeAt(start - 1);
      if (!isWordChar(cc) && cc !== 63 && cc !== 33) break;
      start--;
    }
    const firstCode = s.charCodeAt(start);
    if (firstCode >= 48 && firstCode <= 57) return false;
    if (REGEX_KEYWORDS.has(s.slice(start, p + 1))) return 'literal';
    if (i + 1 < s.length && s[i + 1] !== ' ' && s[i + 1] !== '\t') return 'command';
  }
  return false;
}

const charLiteral = (s, i) => (i === 0 || !/[A-Za-z0-9_?!)\]}"']/.test(s[i - 1])) && i + 1 < s.length && !/\s/.test(s[i + 1]);
const closeCode = (c) => (c === ')' ? 1 : c === ']' ? 2 : 3);
const openCode = (c) => (c === '(' ? 1 : c === '[' ? 2 : c === '{' ? 3 : c === '<' ? 4 : 0);
const FAIL_DROP = { fail: true };
const litKey = (frame) =>
  (openCode(frame.open) << 20)
  | (frame.close.charCodeAt(0) << 4)
  | (frame.flags ? 8 : 0)
  | (frame.interpolate ? 4 : 0)
  | (frame.slash ? 2 : 0)
  | (frame.inClass ? 1 : 0);

function pairId(st, a, b) {
  const k = a * 67108864 + b;
  let id = (st.pairIds ??= new Map()).get(k);
  if (id === undefined) st.pairIds.set(k, (id = st.nextPairId++));
  return id;
}

function frameCodeId(st, a, b) {
  const k = a * 67108864 + b;
  let id = (st.frameCodeIds ??= new Map()).get(k);
  if (id === undefined) st.frameCodeIds.set(k, (id = st.nextFrameId++));
  return id;
}

function liftPairId(st, a, b) {
  const k = a * 67108864 + b;
  let id = (st.liftPairIds ??= new Map()).get(k);
  if (id === undefined) st.liftPairIds.set(k, (id = st.nextFrameId++));
  return id;
}

function ensureFullSig(st, g) {
  if (!g) return 0;
  if (g.fullSig !== undefined) return g.fullSig;
  const chain = [];
  let cur = g;
  while (cur && cur.fullSig === undefined) {
    chain.push(cur);
    cur = cur.parent;
  }
  let sig = cur ? cur.fullSig : 0;
  for (let n = chain.length - 1; n >= 0; n--) {
    sig = pairId(st, chain[n].code, sig);
    chain[n].fullSig = sig;
  }
  return sig;
}

function hasQuoteSpec(specStack) {
  if (specStack.length === 1) return specStack[0].literal.hasQuote;
  for (let n = 0; n < specStack.length; n++) {
    if (specStack[n].literal.hasQuote) return true;
  }
  return false;
}

function hasRootQuoteSpec(specStack) {
  for (let n = 0; n < specStack.length; n++) {
    const sp = specStack[n];
    if (sp.literal.hasQuote && sp.level === 1) return true;
  }
  return false;
}

function hasHashSpec(specStack) {
  for (let n = 0; n < specStack.length; n++) {
    if (specStack[n].literal.hasHash) return true;
  }
  return false;
}

function specSwallowedGroup(specStack, close) {
  const bit = close === ')' ? 1 : close === ']' ? 2 : 4;
  for (let n = 0; n < specStack.length; n++) {
    const lit = specStack[n].literal;
    if ((lit.openGroups & bit) || lit.afterBrace) return true;
  }
  return false;
}

function isRootCommit(st, i = st.i) {
  const c = st.s[i];
  if (hasRootQuoteSpec(st.specStack)) {
    if (st.regex.probe) return false;
    return c === undefined || (c === '#' && st.lastQuote <= i && !hasHashSpec(st.specStack));
  }
  if (hasQuoteSpec(st.specStack) && st.regex.probe) return false;
  return c === undefined || c === ';' || c === ',' || c === '#';
}

const exprCtx = (frame, root, hasQuote = false) => (frame === root
  ? (frame.group ? 1 : (hasQuote ? 2 : 0))
  : ((frame.stringClose ? frame.stringClose.charCodeAt(0) : 0) << 3) | ((frame.inAuthority ?? 0) << 1) | (frame.depth === 1 ? 1 : 0));

function ensureFrameSig(st, idx, k) {
  const f = st.stack[idx];
  if (!f.fSig) {
    const code = f.expression
      ? frameCodeId(st, 0x800000 | exprCtx(f, st.root), ensureFullSig(st, f.group))
      : frameCodeId(st, litKey(f), f.depth ?? 1);
    f.fSig = [code];
  }
  if (f.fSig.length > k) return f.fSig[k];
  const left = ensureFrameSig(st, idx, k - 1);
  const right = ensureFrameSig(st, idx - (1 << (k - 1)), k - 1);
  return (f.fSig[k] = liftPairId(st, left, right));
}

function lookupFrameLift(st, idx, k, stateKey) {
  const sig = ensureFrameSig(st, idx, k);
  let map = st.frameDrop?.get(sig);
  let node = map?.get(stateKey);
  if (node !== undefined) return node;
  if (k === 0) return undefined;
  const first = lookupFrameLift(st, idx, k - 1, stateKey);
  if (!first || first.fail) return first;
  if (first.confirmed) return undefined;
  const midIdx = idx - (1 << (k - 1));
  const midState = first.endPos * 2 + (first.endAfterLit ? 1 : 0);
  const second = lookupFrameLift(st, midIdx, k - 1, midState);
  if (!second || second.confirmed) return undefined;
  const res = second.fail ? FAIL_DROP : second;
  const maps = (st.frameDrop ??= new Map());
  if (!map) maps.set(sig, (map = new Map()));
  map.set(stateKey, res);
  return res;
}

function ensureGroupLift(st, node, k) {
  if (node.depth < (1 << k)) return false;
  if (!node.up) {
    node.up = [node.parent];
    node.sig = [node.code];
  }
  if (node.sig.length > k) return true;
  ensureGroupLift(st, node, k - 1);
  const mid = node.up[k - 1];
  ensureGroupLift(st, mid, k - 1);
  node.up[k] = mid.up[k - 1];
  node.sig[k] = pairId(st, node.sig[k - 1], mid.sig[k - 1]);
  return true;
}

const dropNext = (map, node, k) => (node.up[k] ??= map.get(node.endPos[k] * 2));

function ensureDropLift(st, map, node, k) {
  if (node.fail) return false;
  if (!node.sig) {
    node.sig = [node.code];
    node.endPos = [node.nextPos];
    node.up = [];
  }
  if (k === 0) return true;
  if (node.confirmed) return false;
  if (node.sig.length > k) return true;
  if (!ensureDropLift(st, map, node, k - 1)) return false;
  const mid = dropNext(map, node, k - 1);
  if (!mid || mid.fail || mid.confirmed || !ensureDropLift(st, map, mid, k - 1)) return false;
  node.sig[k] = pairId(st, node.sig[k - 1], mid.sig[k - 1]);
  node.endPos[k] = mid.endPos[k - 1];
  node.up[k] = dropNext(map, mid, k - 1);
  return true;
}

function ensureLitLift(map, node, k) {
  if (node.fail) return false;
  if (k === 0) return true;
  if (node.confirmed) return false;
  if (node.endPos.length > k) return true;
  if (!ensureLitLift(map, node, k - 1)) return false;
  const mid = (node.up[k - 1] ??= map.get(node.endPos[k - 1]));
  if (!mid || mid.fail || mid.confirmed || !ensureLitLift(map, mid, k - 1)) return false;
  node.endPos[k] = mid.endPos[k - 1];
  node.up[k] = (mid.up[k - 1] ??= map.get(mid.endPos[k - 1]));
  return true;
}

function advanceBudget(st, span, hops) {
  const saved = span - hops;
  if (saved > 0) {
    st.regex.skipped += saved;
    st.regex.limit = Math.min(st.s.length, st.regex.limit + saved);
  }
}

function checkpointFrame(frame) {
  return {
    frame,
    depth: frame.depth,
    group: frame.group,
    literalEnd: frame.literalEnd,
    inClass: frame.inClass,
    spanStart: frame.spanStart,
    inAuthority: frame.inAuthority,
    noQuote: frame.noQuote,
  };
}

function saveFrame(st, frame, idx) {
  const { specStack } = st;
  if (specStack.length === 1) {
    const sp = specStack[0];
    if (idx >= sp.level || frame.saved0 === sp.id) return;
    frame.saved0 = sp.id;
    sp.mutated.push(checkpointFrame(frame));
    return;
  }
  for (let sIdx = 0; sIdx < specStack.length; sIdx++) {
    const sp = specStack[sIdx];
    if (idx >= sp.level) continue;
    if (sIdx === 0) {
      if (frame.saved0 === sp.id) continue;
      frame.saved0 = sp.id;
    } else if (sIdx === 1) {
      if (frame.saved1 === sp.id) continue;
      frame.saved1 = sp.id;
    } else {
      const set = (sp.saved ??= new Set());
      if (set.has(frame)) continue;
      set.add(frame);
    }
    sp.mutated.push(checkpointFrame(frame));
  }
}

function touchFrame(st, frame, idx) {
  frame.fSig = undefined;
  saveFrame(st, frame, idx);
}

function dirtyFrame(st, frame) {
  frame.fSig = undefined;
  if (st.regex) saveFrame(st, frame, st.stackTop - 1);
}

function updateNoQuote(st, frame, s, i, c) {
  const cc0 = s.charCodeAt(i);
  let nextNoQuote = false;
  if (cc0 >= 48 && cc0 <= 57) {
    nextNoQuote = i === 0 || !isWordChar(s.charCodeAt(i - 1)) ? true : Boolean(frame.noQuote);
  } else if (isWordStart(cc0)) {
    nextNoQuote = i > 0 && isWordChar(s.charCodeAt(i - 1)) ? Boolean(frame.noQuote) : false;
  } else if (c === '.' && frame.noQuote && i + 1 < s.length) {
    const nc = s.charCodeAt(i + 1);
    nextNoQuote = nc >= 48 && nc <= 57;
  }
  if (Boolean(frame.noQuote) !== nextNoQuote) {
    saveFrame(st, frame, st.stackTop - 1);
    frame.noQuote = nextNoQuote;
  }
}

function allocSpec0(st, literal, i, limit, enclosingLit, probe) {
  let sp = st.pool0;
  if (!sp) {
    sp = st.pool0 = {
      id: 0, literal, start: i, level: st.stackTop, mutated: [], slots: undefined,
      limit, skipped: 0, groupTrail: [], litTrail: [], frameTrail: [], slashTrail: [],
      confirmed: undefined, innerSpecs: 0, enclosingLit, rootGroupDepth: st.root.group?.depth ?? 0, probe,
    };
  } else {
    sp.literal = literal;
    sp.start = i;
    sp.level = st.stackTop;
    sp.mutated.length = 0;
    sp.slots?.clear();
    sp.limit = limit;
    sp.skipped = 0;
    sp.groupTrail.length = 0;
    sp.litTrail.length = 0;
    sp.frameTrail.length = 0;
    sp.slashTrail.length = 0;
    sp.confirmed = undefined;
    sp.innerSpecs = 0;
    sp.enclosingLit = enclosingLit;
    sp.rootGroupDepth = st.root.group?.depth ?? 0;
    sp.probe = probe;
  }
  sp.id = st.nextSpecId++;
  return sp;
}

function pushFrame(st, f) {
  const { stack } = st;
  let { stackTop } = st;
  if (st.regex && stackTop < stack.length) {
    const prev = stack[stackTop];
    const { specStack } = st;
    for (let sIdx = 0; sIdx < specStack.length; sIdx++) {
      const sp = specStack[sIdx];
      if (stackTop < sp.level) {
        const slots = (sp.slots ??= new Map());
        if (!slots.has(stackTop)) slots.set(stackTop, prev);
      }
    }
  }
  stack[stackTop++] = f;
  st.stackTop = stackTop;
  if (stackTop >= 8) st.deepFrames = true;
  if (!st.regex) stack.length = stackTop;
}

function restoreFrames(st, sp) {
  const { stack } = st;
  if (sp.slots) {
    for (const [idx, prev] of sp.slots) stack[idx] = prev;
  }
  const { mutated } = sp;
  for (let n = mutated.length - 1; n >= 0; n--) {
    const { frame, depth, group, literalEnd, inClass, spanStart, inAuthority, noQuote } = mutated[n];
    frame.depth = depth;
    frame.inAuthority = inAuthority;
    frame.fSig = undefined;
    if (frame.expression) {
      frame.group = group;
      frame.literalEnd = literalEnd;
      frame.noQuote = noQuote;
    } else {
      frame.inClass = inClass;
      frame.spanStart = spanStart;
    }
  }
  st.stackTop = sp.level;
  if (st.specStack.length === 0) stack.length = sp.level;
}

function collectConfirmed(item, set, seen) {
  const work = [item];
  while (work.length > 0) {
    const cur = work.pop();
    if (typeof cur === 'number') {
      set.add(cur);
    } else if (cur && !seen.has(cur)) {
      seen.add(cur);
      if (Array.isArray(cur)) {
        for (let n = 0; n < cur.length; n++) work.push(cur[n]);
      } else {
        if (cur.a) work.push(cur.a);
        if (cur.b) work.push(cur.b);
      }
    }
  }
}

function commitAllSpecs(st) {
  const { specStack } = st;
  const outer = specStack[0];
  if (st.scopes) {
    const set = (st.confirmedSlashes ??= new Set());
    set.clear();
    const seen = new WeakSet();
    for (let n = 0; n < specStack.length; n++) {
      const sp = specStack[n];
      set.add(sp.start);
      if (sp.confirmed) collectConfirmed(sp.confirmed, set, seen);
    }
    st.confirmedUntil = st.i;
    st.i = outer.start;
  }
  specStack.length = 0;
  st.regex = null;
  if (st.scopes) {
    restoreFrames(st, outer);
    return true;
  }
  st.stack.length = st.stackTop;
  return false;
}

function commitCurrentSpec(st) {
  if (st.specStack.length === 1) return commitAllSpecs(st);
  const sp = st.specStack.pop();
  const parent = st.specStack[st.specStack.length - 1];
  st.regex = parent;
  if (st.scopes) {
    const conf = (parent.confirmed ??= []);
    conf.push(sp.start);
    if (sp.confirmed && sp.confirmed.length > 0) conf.push(sp.confirmed);
  }
  if (sp.skipped > 0) {
    parent.skipped += sp.skipped;
    parent.limit = Math.min(st.s.length, parent.limit + sp.skipped);
  }
  return false;
}

function groupDropMap(st, ctx, create) {
  if (ctx === 0) return create ? (st.groupDrop0 ??= new Map()) : st.groupDrop0;
  if (ctx === 1) return create ? (st.groupDrop1 ??= new Map()) : st.groupDrop1;
  const maps = create ? (st.groupDrop ??= new Map()) : st.groupDrop;
  let map = maps?.get(ctx);
  if (!map && create) maps.set(ctx, (map = new Map()));
  return map;
}

function recordGroupDrops(st, level, depth, close, closePos, existing) {
  const { groupTrail, confirmed } = st.regex;
  let g = groupTrail.length;
  if (g === 0 || groupTrail[g - 3] !== level || groupTrail[g - 2] !== depth) return;
  const canCache = st.regex.limit >= st.s.length && !st.regex.probe;
  let acc = existing?.confirmed ?? null;
  let lastConf = confirmed?.length ?? 0;
  let node = canCache
    ? (existing ?? { close, code: closeCode(close), closePos, nextPos: closePos + 1, up: undefined, sig: undefined, endPos: undefined, confirmed: null })
    : null;
  let lastCtx = -1;
  let map;
  while (g > 0 && groupTrail[g - 3] === level && groupTrail[g - 2] === depth) {
    if (canCache) {
      const confLen = groupTrail[g - 1];
      if (confLen < lastConf) {
        const chunk = confirmed.slice(confLen, lastConf);
        acc = acc ? { a: chunk, b: acc } : chunk;
        lastConf = confLen;
        node = { close, code: closeCode(close), closePos, nextPos: closePos + 1, up: undefined, sig: undefined, endPos: undefined, confirmed: acc };
      }
      const ctx = groupTrail[g - 5];
      if (ctx !== lastCtx) {
        lastCtx = ctx;
        map = groupDropMap(st, ctx, true);
      }
      map.set(groupTrail[g - 4], node);
    }
    g -= 5;
  }
  groupTrail.length = g;
}

function recordLitDrops(st, level, depth, closePos, existing, minSpan = 0) {
  const { litTrail, confirmed } = st.regex;
  let l = litTrail.length;
  if (l === 0 || litTrail[l - 3] !== level || litTrail[l - 2] !== depth) return;
  const canCache = st.regex.limit >= st.s.length && !st.regex.probe;
  let acc = existing?.confirmed ?? null;
  let lastConf = confirmed?.length ?? 0;
  let node = null;
  let maps = null;
  while (l > 0 && litTrail[l - 3] === level && litTrail[l - 2] === depth) {
    if (canCache) {
      const entryPos = litTrail[l - 4];
      const confLen = litTrail[l - 1];
      if (confLen < lastConf) {
        const chunk = confirmed.slice(confLen, lastConf);
        acc = acc ? { a: chunk, b: acc } : chunk;
        lastConf = confLen;
        node = null;
      }
      if (closePos - entryPos >= minSpan) {
        node ??= (!acc && existing) ? existing : { closePos, nextPos: closePos + 1, endPos: [closePos + 1], up: [], confirmed: acc };
        maps ??= (st.literalDrop ??= new Map());
        const key = litTrail[l - 5];
        let map = maps.get(key);
        if (!map) maps.set(key, (map = new Map()));
        map.set(entryPos, node);
      }
    }
    l -= 5;
  }
  litTrail.length = l;
}

function recordFrameDrops(st, level, endPos, endAfterLit, existing) {
  const { frameTrail, confirmed } = st.regex;
  let f = frameTrail.length;
  if (f === 0 || frameTrail[f - 2] !== level) return;
  const canCache = st.regex.limit >= st.s.length && !st.regex.probe;
  let acc = existing?.confirmed ?? null;
  let lastConf = confirmed?.length ?? 0;
  let node = canCache ? (existing ?? { endPos, endAfterLit, confirmed: null }) : null;
  const maps = canCache ? (st.frameDrop ??= new Map()) : null;
  while (f > 0 && frameTrail[f - 2] === level) {
    if (canCache) {
      const confLen = frameTrail[f - 1];
      if (confLen < lastConf) {
        const chunk = confirmed.slice(confLen, lastConf);
        acc = acc ? { a: chunk, b: acc } : chunk;
        lastConf = confLen;
        node = { endPos, endAfterLit, confirmed: acc };
      }
      const sig = frameTrail[f - 4];
      let map = maps.get(sig);
      if (!map) maps.set(sig, (map = new Map()));
      map.set(frameTrail[f - 3], node);
    }
    f -= 4;
  }
  frameTrail.length = f;
}

function pruneTrailsAbove(st, targetTop) {
  const { groupTrail, litTrail, frameTrail, slashTrail } = st.regex;
  let g = groupTrail.length;
  while (g > 0 && groupTrail[g - 3] > targetTop) g -= 5;
  groupTrail.length = g;
  let l = litTrail.length;
  while (l > 0 && litTrail[l - 3] > targetTop) l -= 5;
  litTrail.length = l;
  let f = frameTrail.length;
  while (f > 0 && frameTrail[f - 2] > targetTop) f -= 4;
  frameTrail.length = f;
  let k = slashTrail.length;
  while (k > 0 && slashTrail[k - 3] > targetTop) k -= 5;
  slashTrail.length = k;
}

function pruneLitTrails(st, level, maxDepth) {
  const { litTrail, slashTrail } = st.regex;
  let l = litTrail.length;
  while (l > 0 && (litTrail[l - 3] > level || (litTrail[l - 3] === level && litTrail[l - 2] > maxDepth))) l -= 5;
  litTrail.length = l;
  let k = slashTrail.length;
  while (k > 0 && slashTrail[k - 1] < 0
      && (slashTrail[k - 3] > level || (slashTrail[k - 3] === level && slashTrail[k - 2] > maxDepth))) {
    k -= 5;
  }
  slashTrail.length = k;
}

function pruneGroupTrails(st, level, minDepth, inclusive = false) {
  const { groupTrail, slashTrail } = st.regex;
  let g = groupTrail.length;
  while (g > 0 && (groupTrail[g - 3] > level
      || (groupTrail[g - 3] === level && (inclusive ? groupTrail[g - 2] >= minDepth : groupTrail[g - 2] > minDepth)))) {
    g -= 5;
  }
  groupTrail.length = g;
  let k = slashTrail.length;
  while (k > 0 && (slashTrail[k - 3] > level
      || (slashTrail[k - 3] === level && slashTrail[k - 1] >= 0
        && (inclusive ? slashTrail[k - 1] >= minDepth : slashTrail[k - 1] > minDepth)))) {
    k -= 5;
  }
  slashTrail.length = k;
}

function retryAsDivision(st, memoize = false) {
  if (st.innerStack.length > 0) {
    const inner = st.innerStack.pop();
    while (st.specStack.length > inner.specDepth) {
      const nested = st.specStack.pop();
      restoreFrames(st, nested);
    }
    st.regex = st.specStack[st.specStack.length - 1];
    if (st.regex.confirmed && st.regex.confirmed.length > inner.confirmedLen) {
      st.regex.confirmed.length = inner.confirmedLen;
    }
    st.regex.innerSpecs = inner.innerSpecsAt;
    st.retrySteps += Math.max(1, Math.min(st.i, st.regex.limit) - inner.innerStart);
    pruneTrailsAbove(st, inner.innerLevel);
    st.stackTop = inner.innerLevel;
    st.i = inner.innerStart + 1;
    return;
  }
  const sp = st.specStack.pop();
  st.regex = st.specStack[st.specStack.length - 1] ?? null;
  const { start, limit, skipped, groupTrail, litTrail, frameTrail, slashTrail } = sp;
  if (memoize && !st.regex && limit >= st.s.length && !sp.probe) {
    if (groupTrail.length) {
      let lastCtx = -1;
      let map;
      for (let n = 0; n < groupTrail.length; n += 5) {
        const ctx = groupTrail[n];
        if (ctx !== lastCtx) {
          lastCtx = ctx;
          map = groupDropMap(st, ctx, true);
        }
        map.set(groupTrail[n + 1], FAIL_DROP);
      }
    }
    if (litTrail.length) {
      const maps = (st.literalDrop ??= new Map());
      for (let n = 0; n < litTrail.length; n += 5) {
        const key = litTrail[n];
        let map = maps.get(key);
        if (!map) maps.set(key, (map = new Map()));
        map.set(litTrail[n + 1], FAIL_DROP);
      }
    }
    if (frameTrail.length) {
      const maps = (st.frameDrop ??= new Map());
      for (let n = 0; n < frameTrail.length; n += 4) {
        const sig = frameTrail[n];
        let map = maps.get(sig);
        if (!map) maps.set(sig, (map = new Map()));
        map.set(frameTrail[n + 1], FAIL_DROP);
      }
    }
    for (let n = 0; n < slashTrail.length; n += 5) {
      const key = slashTrail[n + 1];
      const packed = slashTrail[n + 4] >= 0 ? -((slashTrail[n + 3] + 1) * 8388608 + key) : key;
      (st.failedSlash ??= new Map()).set(slashTrail[n], packed);
    }
  }
  st.retrySteps += Math.max(1, Math.min(st.i, limit) - start - skipped);
  restoreFrames(st, sp);
  if (!st.regex) {
    if (sp === st.pool0) {
      sp.mutated.length = 0;
      sp.groupTrail.length = 0;
      sp.litTrail.length = 0;
      sp.frameTrail.length = 0;
      sp.slashTrail.length = 0;
      sp.slots?.clear();
      sp.confirmed = undefined;
    }
    st.stack[st.stackTop - 1].tokens?.push({ kind: '/', start, end: start + 1 });
  }
  // Resume after this slash. Later command slashes may still open regexes.
  st.i = start + 1;
}

function checkLiteralMemo(st, lit) {
  if (!st.regex || st.comment || lit.expression || lit.isCandidate || lit.slashMemo) return false;
  const key = litKey(lit);
  const depth = lit.depth ?? 1;
  const map = st.literalDrop?.get(key);
  let node = map?.get(st.i);
  if (!node) {
    st.regex.litTrail.push(key, st.i, st.stackTop, depth, st.regex.confirmed?.length ?? 0);
    return false;
  }
  if (node.fail) {
    retryAsDivision(st, st.specStack.length === 1);
    return true;
  }
  recordLitDrops(st, st.stackTop, depth, node.closePos, node);
  const startPos = st.i;
  let hops = 0;
  if (lit.open) {
    while (node && !node.fail && lit.depth > 1) {
      let k = 0;
      while ((1 << (k + 1)) <= lit.depth - 1 && ensureLitLift(map, node, k + 1)) k++;
      if (st.scopes && node.confirmed) (st.regex.confirmed ??= []).push(node.confirmed);
      touchFrame(st, lit, st.stackTop - 1);
      lit.depth -= 1 << k;
      st.i = node.endPos[k];
      hops++;
      pruneLitTrails(st, st.stackTop, lit.depth);
      node = (node.up[k] ??= map.get(st.i));
    }
    if (node?.fail) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      retryAsDivision(st, st.specStack.length === 1);
      return true;
    }
  }
  if (node && !node.fail && (!lit.open || lit.depth === 1)) {
    if (st.scopes && node.confirmed) (st.regex.confirmed ??= []).push(node.confirmed);
    if (lit.slash && lit.inClass) {
      touchFrame(st, lit, st.stackTop - 1);
      lit.inClass = false;
    }
    if (node.closePos > startPos) advanceBudget(st, node.closePos - startPos, hops + 1);
    st.i = node.closePos;
    return true;
  }
  if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
  st.regex.litTrail.push(key, st.i, st.stackTop, lit.depth ?? 1, st.regex.confirmed?.length ?? 0);
  return true;
}

function checkGroupMemo(st, frame, afterLit) {
  if (!st.regex || st.comment) return false;
  if (frame === st.root && !frame.group && isRootCommit(st)) return false;
  const hasQuote = hasRootQuoteSpec(st.specStack);
  let ctx = exprCtx(frame, st.root, hasQuote);
  const gDepth = frame.group?.depth ?? 0;
  const nextCh = st.s[st.i];
  const litAdj = afterLit && (nextCh === '/' || nextCh === ' ' || nextCh === '\t');
  const key = st.i * 2 + (litAdj ? 1 : 0);
  let map = groupDropMap(st, ctx, false);
  let cur = map?.get(key);
  if (!cur) {
    const { groupTrail } = st.regex;
    const len = groupTrail.length;
    if (groupTrail[len - 5] !== ctx || groupTrail[len - 4] !== key || groupTrail[len - 3] !== st.stackTop) {
      groupTrail.push(ctx, key, st.stackTop, gDepth, st.regex.confirmed?.length ?? 0);
    }
    return false;
  }
  if (cur.fail) {
    retryAsDivision(st, st.specStack.length === 1);
    return true;
  }
  recordGroupDrops(st, st.stackTop, gDepth, cur.close, cur.closePos, cur);
  const startPos = st.i;
  let hops = 0;
  while (cur) {
    if (cur.fail) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      retryAsDivision(st, st.specStack.length === 1);
      return true;
    }
    if (!frame.group) {
      if (frame !== st.root && cur.close === '}' && frame.depth === 1) {
        if (st.scopes && cur.confirmed) (st.regex.confirmed ??= []).push(cur.confirmed);
        if (cur.closePos > startPos) advanceBudget(st, cur.closePos - startPos, hops + 1);
        st.i = cur.closePos;
        return true;
      }
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      pruneGroupTrails(st, st.stackTop, 0, true);
      retryAsDivision(st, st.specStack.length === 1);
      return true;
    }
    if (cur.code !== frame.group.code) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      pruneGroupTrails(st, st.stackTop, frame.group.depth, true);
      retryAsDivision(st, st.specStack.length === 1);
      return true;
    }
    let k = 0;
    while (
      ensureDropLift(st, map, cur, k + 1)
      && ensureGroupLift(st, frame.group, k + 1)
      && cur.sig[k + 1] === frame.group.sig[k + 1]
      && (frame === st.root || frame.depth === 1 || frame.depth - (frame.group.braces - (frame.group.up[k + 1]?.braces ?? 0)) > 1)
    ) {
      k++;
    }
    ensureDropLift(st, map, cur, 0);
    ensureGroupLift(st, frame.group, 0);
    if (st.scopes && cur.confirmed) (st.regex.confirmed ??= []).push(cur.confirmed);
    const oldBraces = frame.group.braces;
    const nextGroup = frame.group.up[k];
    touchFrame(st, frame, st.stackTop - 1);
    if (frame !== st.root) frame.depth -= oldBraces - (nextGroup?.braces ?? 0);
    frame.group = nextGroup;
    frame.noQuote = false;
    st.i = cur.endPos[k];
    hops++;
    pruneGroupTrails(st, st.stackTop, frame.group?.depth ?? 0, false);
    const nextCtx = exprCtx(frame, st.root, hasQuote);
    if (nextCtx !== ctx) {
      if (frame === st.root && !frame.group && isRootCommit(st)) {
        if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
        return true;
      }
      ctx = nextCtx;
      map = groupDropMap(st, ctx, false);
      cur = map?.get(st.i * 2);
    } else {
      cur = dropNext(map, cur, k);
    }
  }
  if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
  if (!(frame === st.root && !frame.group && isRootCommit(st))) {
    st.regex.groupTrail.push(ctx, st.i * 2, st.stackTop, frame.group?.depth ?? 0, st.regex.confirmed?.length ?? 0);
  }
  return true;
}

function checkFrameMemo(st, afterLit) {
  if (!st.deepFrames || !st.regex || st.comment || st.stackTop <= 1) return false;
  let floor = 1;
  if (st.innerStack.length > 0) floor = st.innerStack[st.innerStack.length - 1].innerLevel + 1;
  const { specStack, stack } = st;
  for (let sIdx = 0; sIdx < specStack.length; sIdx++) {
    const sp = specStack[sIdx];
    if (st.stackTop > sp.level && stack[sp.level] === sp.literal && sp.level + 1 > floor) floor = sp.level + 1;
  }
  if (st.stackTop <= floor) return false;
  const top = stack[st.stackTop - 1];
  if (top.isCandidate || top.slashMemo) return false;
  const sig0 = ensureFrameSig(st, st.stackTop - 1, 0);
  let curAfterLit = Boolean(top.expression && afterLit);
  let stateKey = st.i * 2 + (curAfterLit ? 1 : 0);
  let node = st.frameDrop?.get(sig0)?.get(stateKey);
  if (!node) {
    const { frameTrail } = st.regex;
    if (frameTrail[frameTrail.length - 4] !== sig0
        || frameTrail[frameTrail.length - 3] !== stateKey
        || frameTrail[frameTrail.length - 2] !== st.stackTop) {
      frameTrail.push(sig0, stateKey, st.stackTop, st.regex.confirmed?.length ?? 0);
    }
    return false;
  }
  if (node.fail) {
    retryAsDivision(st, specStack.length === 1);
    return true;
  }
  recordFrameDrops(st, st.stackTop, node.endPos, node.endAfterLit, node);
  const startPos = st.i;
  let hops = 0;
  while (st.stackTop > floor) {
    const idx = st.stackTop - 1;
    const f = stack[idx];
    if (f.isCandidate || f.slashMemo) break;
    const fSig0 = ensureFrameSig(st, idx, 0);
    stateKey = st.i * 2 + (f.expression && curAfterLit ? 1 : 0);
    node = st.frameDrop?.get(fSig0)?.get(stateKey);
    if (!node) {
      st.regex.frameTrail.push(fSig0, stateKey, st.stackTop, st.regex.confirmed?.length ?? 0);
      break;
    }
    if (node.fail) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      retryAsDivision(st, specStack.length === 1);
      return true;
    }
    let k = 0;
    while (!node.confirmed && st.stackTop - (1 << (k + 1)) >= floor) {
      const lifted = lookupFrameLift(st, idx, k + 1, stateKey);
      if (!lifted) break;
      if (lifted.fail) {
        if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
        retryAsDivision(st, specStack.length === 1);
        return true;
      }
      node = lifted;
      k++;
    }
    if (st.scopes && node.confirmed) (st.regex.confirmed ??= []).push(node.confirmed);
    st.stackTop -= 1 << k;
    pruneTrailsAbove(st, st.stackTop);
    st.i = node.endPos;
    curAfterLit = node.endAfterLit;
    const parent = stack[st.stackTop - 1];
    saveFrame(st, parent, st.stackTop - 1);
    if (curAfterLit) {
      parent.literalEnd = st.i;
      parent.noQuote = false;
    } else {
      parent.spanStart = st.i;
    }
    hops++;
  }
  if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
  const landed = stack[st.stackTop - 1];
  if (landed.expression) checkGroupMemo(st, landed, curAfterLit);
  else checkLiteralMemo(st, landed);
  return true;
}

function makeLiteral(at, open, close, interpolate, flags, slash, token, start = at) {
  return {
    at,
    start,
    open,
    close,
    depth: 1,
    expression: false,
    interpolate,
    flags,
    slash,
    command: false,
    isCandidate: false,
    slashMemo: false,
    inClass: false,
    token,
    bodyOrigin: 0,
    spanStart: undefined,
    inAuthority: 0,
    fSig: undefined,
    saved0: 0,
    saved1: 0,
  };
}

function flushPrevDelim(frame) {
  if (frame.prevDelim) {
    frame.tokens.push({ kind: frame.prevDelim, start: frame.prevDelimAt, end: frame.prevDelimAt + 1 });
    frame.prevDelim = '';
  }
}

function makeExprFrame(open, close, tokens, stringClose, inAuthority) {
  return {
    open,
    close,
    depth: 1,
    expression: true,
    tokens,
    stringClose,
    group: undefined,
    literalEnd: undefined,
    noQuote: false,
    hasVal: false,
    prevDelim: '',
    prevDelimAt: 0,
    inAuthority,
    fSig: undefined,
    saved0: 0,
    saved1: 0,
  };
}

function closeFrame(st, frame, candidate, hasAt) {
  const { s, stack, root, specStack, innerStack, scopes } = st;
  let i = st.i;
  const c = s[i];
  if (st.regex && frame.expression && frame.group) {
    if (!st.comment) recordGroupDrops(st, st.stackTop, frame.group.depth, c, i);
    pruneGroupTrails(st, st.stackTop, frame.group.depth, true);
    retryAsDivision(st, specStack.length === 1);
    return;
  }
  const poppedLevel = st.stackTop;
  const bodyEnd = i;
  if (st.regex && !st.comment) {
    if (frame.expression) recordGroupDrops(st, poppedLevel, 0, c, i);
    else if (!frame.isCandidate) recordLitDrops(st, poppedLevel, 1, i, undefined, frame.at > st.regex.start ? 32 : 0);
  }
  st.stackTop--;
  if (!st.regex) stack.length = st.stackTop;
  if (st.regex) {
    const { groupTrail, litTrail, slashTrail } = st.regex;
    let g = groupTrail.length;
    while (g > 0 && groupTrail[g - 3] > st.stackTop) g -= 5;
    groupTrail.length = g;
    let l = litTrail.length;
    while (l > 0 && litTrail[l - 3] > st.stackTop) l -= 5;
    litTrail.length = l;
    let k = slashTrail.length;
    while (k > 0 && slashTrail[k - 3] > st.stackTop) k -= 5;
    if (k < slashTrail.length) {
      let keep = k;
      const parentFrame = stack[st.stackTop - 1];
      if (!frame.expression) {
        const pDepth = parentFrame.group?.depth ?? 0;
        const pCtx = exprCtx(parentFrame, root, hasRootQuoteSpec(specStack));
        for (let n = k; n < slashTrail.length; n += 5) {
          if (slashTrail[n + 4] < 0 && slashTrail[n + 2] === st.stackTop + 1 && slashTrail[n + 3] === 1) {
            slashTrail[keep] = slashTrail[n];
            slashTrail[keep + 1] = slashTrail[n + 1];
            slashTrail[keep + 2] = st.stackTop;
            slashTrail[keep + 3] = pCtx;
            slashTrail[keep + 4] = pDepth;
            keep += 5;
          }
        }
      }
      slashTrail.length = keep;
    }
    if (frame.slashMemo && frame.afterBrace && !frame.isCandidate) {
      slashTrail.push(frame.slashPos, frame.slashKey, frame.slashLevel, frame.slashDepth, -1);
    }
  }
  if (!st.regex && frame.token) frame.token.bodyEnd = i;
  i++;
  const limit = st.regex ? st.regex.limit : s.length;
  if (frame.flags) {
    if (frame.command) {
      while (i < limit && isRegexFlag(s[i])) i++;
    } else {
      while (i < limit && isAsciiAlpha(s.charCodeAt(i))) i++;
    }
  }
  st.i = i;
  if (!st.regex && frame.token) frame.token.end = i;
  if (frame === candidate) {
    const followerEnd = followsRegex(s, i, st.regex.limit);
    if (followerEnd < 0) {
      st.i = -followerEnd;
      retryAsDivision(st);
      return;
    }
    if (frame.afterBrace) {
      if (st.regex.probe) {
        retryAsDivision(st);
        return;
      }
      const fc = s[followerEnd];
      if (fc === '+' || fc === '-' || fc === '*' || fc === '%' || fc === '^' || fc === '<' || fc === '>'
          || (fc === '&' && s[followerEnd + 1] !== '&') || (fc === '|' && s[followerEnd + 1] !== '|')) {
        retryAsDivision(st);
        return;
      }
      if (frame.inAuthority && frame.closeBracePos !== undefined
          && hasAuthorityAt(st, frame.closeBracePos + 1, bodyEnd, frame.inAuthority === 2)) {
        retryAsDivision(st);
        return;
      }
      // A URL or other path can look like regex flags followed by a method or
      // subtraction. When that suffix runs into the original quote, use division.
      const sc = frame.stringClose;
      if (sc === '"' || sc === "'" || sc === '`') {
        const suffixEnd = pathSuffixEndAt(st, i);
        if (suffixEnd !== -1 && suffixEnd <= st.regex.limit && s[suffixEnd - 1] === sc) {
          retryAsDivision(st);
          return;
        }
      }
    }
  }
  if (st.regex && st.deepFrames && !st.comment && !frame.isCandidate && !frame.slashMemo) {
    recordFrameDrops(st, poppedLevel, i, !frame.expression);
  }
  if (st.regex) {
    if (st.deepFrames) {
      const { frameTrail } = st.regex;
      let f = frameTrail.length;
      while (f > 0 && frameTrail[f - 2] > st.stackTop) f -= 4;
      frameTrail.length = f;
    }
    // A slash that crossed the interpolation brace may belong to outer literal text.
    // Keep its checkpoint until every enclosing frame has closed.
    if (frame === candidate) {
      if (innerStack.length > 0) {
        const enclosingLit = frame.enclosingLit;
        const samePairedParent = Boolean(
          frame.afterBrace && enclosingLit && enclosingLit === st.regex.enclosingLit && enclosingLit.open && enclosingLit.depth > 1,
        );
        if (frame.afterBrace || frame.hasQuote) {
          if (innerStack.length === 1 && !st.regex.probe && specStack.length < 2 && st.regex.innerSpecs < 2
              && !samePairedParent && (!frame.afterBrace || (root.group?.depth ?? 0) <= st.regex.rootGroupDepth)) {
            innerStack.pop();
            let transferred;
            if (scopes && st.regex.confirmed && st.regex.confirmed.length > frame.confirmedLen) {
              transferred = st.regex.confirmed.slice(frame.confirmedLen);
              st.regex.confirmed.length = frame.confirmedLen;
            }
            st.regex.innerSpecs++;
            const sp = {
              id: st.nextSpecId++,
              literal: frame,
              start: frame.innerStart,
              level: frame.innerLevel,
              mutated: [],
              slots: undefined,
              limit: st.regex.limit,
              skipped: 0,
              groupTrail: [],
              litTrail: [],
              frameTrail: [],
              slashTrail: [],
              confirmed: transferred,
              innerSpecs: 0,
              enclosingLit,
              rootGroupDepth: root.group?.depth ?? 0,
              probe: false,
            };
            specStack.push(sp);
            st.regex = sp;
          } else {
            retryAsDivision(st);
            return;
          }
        } else {
          innerStack.pop();
          if (scopes) (st.regex.confirmed ??= []).push(frame.innerStart);
        }
      } else if (!frame.afterBrace && !frame.hasQuote) {
        if (commitCurrentSpec(st)) return;
      }
    }
    while (st.regex && frame.expression && st.stackTop < st.regex.level && !st.regex.literal.afterBrace && !innerStack.length) {
      if (commitCurrentSpec(st)) return;
      if (st.regex) pruneTrailsAbove(st, st.stackTop);
    }
  }
  const parent = stack[st.stackTop - 1];
  if (frame.expression) {
    if (!st.regex) {
      if (frame.hasVal && frame.tokens) scopes.push(frame.tokens);
      if (parent.token) parent.token.bodyStart = i;
    }
    if (hasAt) {
      if (st.regex) saveFrame(st, parent, st.stackTop - 1);
      parent.spanStart = i;
    }
    if (st.regex && (checkFrameMemo(st, false) || checkLiteralMemo(st, parent))) return;
  } else {
    if (st.regex) saveFrame(st, parent, st.stackTop - 1);
    parent.literalEnd = i;
    parent.noQuote = Boolean(frame.slash);
    if (st.regex && (checkFrameMemo(st, true) || checkGroupMemo(st, parent, true))) return;
  }
}

function openSlash(st, frame, context, lastSlash) {
  const { s, stack, root, specStack, innerStack } = st;
  const i = st.i;
  if (context === 'command') {
    if (i < st.confirmedUntil) {
      if (!st.confirmedSlashes?.has(i)) {
        if (!st.regex) frame.tokens?.push({ kind: '/', start: i, end: i + 1 });
        st.i = i + 1;
        return;
      }
    } else if (i >= lastSlash) {
      if (!st.regex) frame.tokens?.push({ kind: '/', start: i, end: i + 1 });
      st.i = i + 1;
      return;
    }
  }
  const speculative = context === 'command' && i >= st.confirmedUntil;
  if (speculative && st.failedSlash && frame !== root && frame.depth === 1 && !frame.group && !frame.inAuthority) {
    const memo = st.failedSlash.get(i);
    const parent = memo !== undefined && stack[st.stackTop - 2];
    if (parent && !parent.expression) {
      const key = litKey(parent);
      const grand = stack[st.stackTop - 3];
      if (memo === key || (memo < 0 && (parent.depth ?? 1) === 1 && grand && memo === -((exprCtx(grand, root, hasRootQuoteSpec(specStack)) + 1) * 8388608 + key))) {
        if (!st.regex) frame.tokens?.push({ kind: '/', start: i, end: i + 1 });
        st.i = i + 1;
        return;
      }
    }
  }
  if (speculative && (st.hasOpenBracket || (frame.depth === 1 && frame.stringClose && frame.stringClose !== '}' && frame.stringClose !== '/'))) {
    REGEX_PREFIX_END.lastIndex = i + 1;
    if (REGEX_PREFIX_END.test(s)) {
      const end = REGEX_PREFIX_END.lastIndex;
      // Reject an unclosable class or plain outer text followed by its delimiter.
      let division = s[end - 1] === '[' && end > (st.lastClassEnd ??= s.lastIndexOf(']'));
      const { stringClose } = frame;
      if (s[end - 1] === '}' && frame.depth === 1 && stringClose && stringClose !== '}' && stringClose !== '/') {
        LITERAL_TEXT.lastIndex = end;
        const afterText = LITERAL_TEXT.test(s) ? LITERAL_TEXT.lastIndex : end;
        division = s[afterText] === stringClose;
      }
      if (division) {
        if (!st.regex) frame.tokens?.push({ kind: '/', start: i, end: i + 1 });
        st.i = i + 1;
        return;
      }
    }
  }
  let literal;
  if (speculative) {
    const { depth, stringClose, inAuthority } = frame;
    const parent = st.stackTop > 1 ? stack[st.stackTop - 2] : undefined;
    const enclosingLit = parent && !parent.expression ? parent : undefined;
    const slashMemo = Boolean(
      st.regex && !st.comment && frame !== root && frame.depth === 1 && !frame.group && !inAuthority && enclosingLit && !enclosingLit.isCandidate,
    );
    literal = {
      at: i,
      open: undefined,
      close: '/',
      depth: 1,
      expression: false,
      interpolate: true,
      flags: true,
      slash: true,
      command: true,
      isCandidate: true,
      stringClose,
      bracesLeft: stringClose ? depth : 0,
      inAuthority: stringClose ? inAuthority : 0,
      innerStart: i,
      innerLevel: st.stackTop,
      enclosingLit,
      slashMemo,
      slashPos: slashMemo ? i : 0,
      slashKey: slashMemo ? litKey(enclosingLit) : 0,
      slashLevel: slashMemo ? st.stackTop - 1 : 0,
      slashDepth: slashMemo ? (enclosingLit.depth ?? 1) : 0,
      specDepth: 0,
      confirmedLen: 0,
      innerSpecsAt: 0,
      afterBrace: false,
      closeBracePos: undefined,
      hasQuote: false,
      hasHash: false,
      openGroups: 0,
      inClass: false,
      token: undefined,
      fSig: undefined,
      saved0: 0,
      saved1: 0,
    };
    if (!st.regex) {
      const probe = st.retrySteps >= st.retryBudget;
      const limit = probe
        ? Math.min(s.length, i + 64)
        : Math.min(s.length, i + st.retryBudget - st.retrySteps);
      const sp = allocSpec0(st, literal, i, limit, enclosingLit, probe);
      specStack.push(sp);
      st.regex = sp;
    } else {
      literal.specDepth = specStack.length;
      literal.confirmedLen = st.regex.confirmed?.length ?? 0;
      literal.innerSpecsAt = st.regex.innerSpecs;
      innerStack.push(literal);
    }
  } else {
    const token = !st.regex && frame.tokens ? { kind: 'regex', start: i, end: s.length, bodyStart: i + 1 } : undefined;
    if (token) frame.tokens.push(token);
    literal = makeLiteral(i, undefined, '/', true, true, true, token);
    if (context === 'command') literal.command = true;
  }
  pushFrame(st, literal);
  st.i = i + 1;
}

// Scan Ruby and each interpolation with the same literal rules. Record each literal as one token in
// its parent expression so redaction can jump over it even when it contains an arbitrarily deep expression.
function scanRuby(s, scopes) {
  const root = makeExprFrame(undefined, undefined, scopes && [], undefined, 0);
  if (scopes) scopes.push(root.tokens);
  const lastSlash = s.lastIndexOf('/');
  const lastQuote = Math.max(s.lastIndexOf('"'), s.lastIndexOf("'"), s.lastIndexOf('`'));
  const hasAt = s.includes('@');
  const hasOpenBracket = s.includes('[');
  const st = {
    s,
    scopes,
    root,
    stack: [root],
    stackTop: 1,
    deepFrames: false,
    specStack: [],
    innerStack: [],
    regex: null,
    nextSpecId: 1,
    retryBudget: Math.max(s.length * 8, 8192),
    retrySteps: 0,
    lastClassEnd: undefined,
    lastQuote,
    hasOpenBracket,
    comment: false,
    groupDrop: undefined,
    groupDrop0: undefined,
    groupDrop1: undefined,
    literalDrop: undefined,
    frameDrop: undefined,
    failedSlash: undefined,
    authorityAt: undefined,
    authInterpEnd: undefined,
    pathSuffixEnd: undefined,
    pool0: undefined,
    nextPairId: 4,
    pairIds: undefined,
    nextFrameId: 1,
    frameCodeIds: undefined,
    liftPairIds: undefined,
    confirmedUntil: 0,
    confirmedSlashes: undefined,
    i: 0,
  };
  const { stack, specStack, innerStack } = st;
  while (st.i < s.length || st.regex) {
    const i = st.i;
    const c = s[i];
    // Reaching the root is provisional until the surrounding groups and any
    // trailing quotes in this statement also balance.
    if (st.regex && st.stackTop === 1 && !root.group && isRootCommit(st, i)) {
      if (commitAllSpecs(st)) continue;
    }
    if (st.regex && i >= st.regex.limit) {
      retryAsDivision(st, i === s.length && specStack.length === 1);
      continue;
    }
    if (i === s.length) break;
    const frame = stack[st.stackTop - 1];
    const candidate = innerStack.length > 0 ? innerStack[innerStack.length - 1] : st.regex?.literal;
    let literal;
    let context;
    if (c === '\\') {
      const end = Math.min(i + 2, s.length);
      if (!st.regex) frame.tokens?.push({ kind: 'escape', start: i, end });
      st.i = end;
    } else if (frame.slash && c === '[') {
      if (frame.isCandidate) frame.openGroups |= 2;
      if (!frame.inClass) {
        dirtyFrame(st, frame);
        frame.inClass = true;
      }
      st.i = i + 1;
    } else if (frame.slash && c === ']') {
      if (frame.inClass) {
        dirtyFrame(st, frame);
        frame.inClass = false;
      }
      st.i = i + 1;
    } else if (c === frame.close && !frame.inClass && (!frame.open || frame.depth === 1)) {
      closeFrame(st, frame, candidate, hasAt);
    } else if (frame.interpolate && c === '#' && s[i + 1] === '{') {
      if (!st.regex && frame.token) {
        const token = frame.token;
        token.interpolated = true;
        if (token.bodyStart < i) (token.staticSpans ??= []).push([token.bodyStart, i]);
        token.bodyStart = undefined;
      }
      let auth = 0;
      if (hasAt && frame.spanStart !== undefined && !frame.slash) {
        auth = frame.inAuthority ?? 0;
        if (frame.spanStart < i) {
          const span = s.slice(frame.spanStart, i);
          if (auth === 1 && /[/?#]/.test(span)) auth = 0;
          else if (auth === 2 && /[ "'`<>/?#]/.test(span)) auth = 0;
          if (!auth && (span.includes('/') || span.includes('\\'))) {
            const ta = trailingAuthority(span, frame.spanStart === frame.bodyOrigin);
            if (ta) auth = ta.leading ? 1 : 2;
          }
          if (st.regex) saveFrame(st, frame, st.stackTop - 1);
          frame.inAuthority = auth;
        }
      }
      const exprTokens = !st.regex && scopes ? [] : undefined;
      const exprFrame = makeExprFrame('{', '}', exprTokens, frame.close, auth);
      pushFrame(st, exprFrame);
      st.i = i + 2;
      if (st.regex && isOpenGroup(s[i + 2])) checkGroupMemo(st, exprFrame, false);
    } else if (!frame.expression) {
      if (c === frame.open) {
        dirtyFrame(st, frame);
        frame.depth++;
        st.i = i + 1;
      } else if (c === frame.close && !frame.inClass && frame.open) {
        if (st.regex && !st.comment && !frame.isCandidate) recordLitDrops(st, st.stackTop, frame.depth, i);
        dirtyFrame(st, frame);
        frame.depth--;
        st.i = i + 1;
        if (st.regex) {
          pruneLitTrails(st, st.stackTop, frame.depth);
          if (checkFrameMemo(st, false) || checkLiteralMemo(st, frame)) continue;
        }
      } else {
        if (frame.bracesLeft && !frame.inClass && c === '}') {
          frame.afterBrace = true;
          if (--frame.bracesLeft === 0) frame.closeBracePos = i;
        }
        if (frame.isCandidate) {
          if (c === '"' || c === "'" || c === '`') frame.hasQuote = true;
          else if (c === '#') frame.hasHash = true;
          else if (c === '(') frame.openGroups |= 1;
          else if (c === '[') frame.openGroups |= 2;
          else if (c === '{') frame.openGroups |= 4;
        }
        const textRe = frame.slash && frame.inClass ? CLASS_TEXT : LITERAL_TEXT;
        textRe.lastIndex = i;
        st.i = textRe.test(s) ? Math.min(textRe.lastIndex, st.regex ? st.regex.limit : s.length) : i + 1;
      }
    } else if (c === '"' || c === "'" || c === '`') {
      if (st.regex && frame.noQuote) {
        retryAsDivision(st, specStack.length === 1);
        continue;
      }
      const token = !st.regex && frame.tokens ? { kind: c, start: i, end: s.length, bodyStart: i + 1 } : undefined;
      if (token) {
        if (!frame.hasVal && frame !== root) flushPrevDelim(frame);
        frame.hasVal = true;
        frame.tokens.push(token);
      }
      const lit = makeLiteral(i, undefined, c, c !== "'", false, false, token);
      if (hasAt) { lit.bodyOrigin = i + 1; lit.spanStart = i + 1; lit.inAuthority = 0; }
      pushFrame(st, lit);
      st.i = i + 1;
    } else if (c === '%' && (literal = percentLiteral(s, i))) {
      const bodyOrigin = literal.start + 1;
      const token = !st.regex && frame.tokens ? { kind: '%', start: i, end: s.length, bodyStart: bodyOrigin } : undefined;
      if (token) {
        if (!frame.hasVal && frame !== root) flushPrevDelim(frame);
        frame.hasVal = true;
        frame.tokens.push(token);
      }
      literal.at = i;
      literal.token = token;
      if (hasAt) { literal.bodyOrigin = bodyOrigin; literal.spanStart = bodyOrigin; literal.inAuthority = 0; }
      pushFrame(st, literal);
      st.i = bodyOrigin;
    } else if (c === '/' && (context = regexContext(s, i, frame.literalEnd))) {
      openSlash(st, frame, context, lastSlash);
    } else if (c === '?' && charLiteral(s, i)) {
      const end = Math.min(i + (s[i + 1] === '\\' ? 3 : 2), s.length);
      if (!st.regex) frame.tokens?.push({ kind: 'char', start: i, end });
      if (st.regex) saveFrame(st, frame, st.stackTop - 1);
      frame.literalEnd = end;
      st.i = end;
    } else if (c === '#') {
      if (frame === root) {
        if (st.regex) {
          retryAsDivision(st, specStack.length === 1);
          continue;
        }
        if (!scopes) return i;
        // Runtime comments can contain secret assignments too. Keep their tokens out of code groups.
        if (!st.comment) scopes.push((root.tokens = []));
        st.comment = true;
        st.i = i + 1;
      } else {
        if (!st.regex) break;
        retryAsDivision(st, specStack.length === 1);
      }
    } else {
      const needGroup = (st.regex || i < lastSlash) && !st.comment;
      if (c === frame.open) {
        if (st.regex) {
          frame.fSig = undefined;
          if (st.stackTop - 1 < st.regex.level || specStack.length > 1) saveFrame(st, frame, st.stackTop - 1);
        } else if (frame.fSig !== undefined) {
          frame.fSig = undefined;
        }
        frame.depth++;
      } else if (c === frame.close) {
        if (st.regex) {
          frame.fSig = undefined;
          if (st.stackTop - 1 < st.regex.level || specStack.length > 1) saveFrame(st, frame, st.stackTop - 1);
        } else if (frame.fSig !== undefined) {
          frame.fSig = undefined;
        }
        frame.depth--;
      }
      if (needGroup) {
        // Each checkpoint can restore the group stack even after several pops.
        if (isOpenGroup(c)) {
          const close = PAIRS[c];
          const parent = frame.group;
          const code = closeCode(close);
          if (st.regex) {
            if (c !== frame.open) {
              frame.fSig = undefined;
              if (st.stackTop - 1 < st.regex.level || specStack.length > 1) saveFrame(st, frame, st.stackTop - 1);
            }
            frame.group = {
              at: i, close, code,
              depth: (parent?.depth ?? 0) + 1,
              braces: (parent?.braces ?? 0) + (close === '}' ? 1 : 0),
              fullSig: undefined,
              parent, up: undefined, sig: undefined,
            };
            frame.noQuote = false;
            st.i = i + 1;
            continue;
          }
          if (frame.fSig !== undefined) frame.fSig = undefined;
          frame.group = {
            at: i, close, code,
            depth: (parent?.depth ?? 0) + 1,
            braces: (parent?.braces ?? 0) + (close === '}' ? 1 : 0),
            fullSig: undefined,
            parent, up: undefined, sig: undefined,
          };
        } else if (c === frame.group?.close) {
          const closedAt = frame.group.at;
          const oldDepth = frame.group.depth;
          if (c !== frame.close) {
            if (st.regex) {
              frame.fSig = undefined;
              if (st.stackTop - 1 < st.regex.level || specStack.length > 1) saveFrame(st, frame, st.stackTop - 1);
            } else if (frame.fSig !== undefined) {
              frame.fSig = undefined;
            }
          }
          frame.group = frame.group.parent;
          frame.noQuote = c !== ')';
          if (st.regex) {
            if (closedAt <= st.regex.start || !frame.group) {
              recordGroupDrops(st, st.stackTop, oldDepth, c, i);
              pruneGroupTrails(st, st.stackTop, frame.group?.depth ?? 0, false);
              st.i = i + 1;
              if (!checkFrameMemo(st, false)) checkGroupMemo(st, frame, false);
              continue;
            }
            const { groupTrail, slashTrail } = st.regex;
            if ((groupTrail.length > 0 && (groupTrail[groupTrail.length - 3] > st.stackTop
                || (groupTrail[groupTrail.length - 3] === st.stackTop && groupTrail[groupTrail.length - 2] > frame.group.depth)))
                || slashTrail.length > 0) {
              pruneGroupTrails(st, st.stackTop, frame.group.depth, false);
            }
            st.i = i + 1;
            continue;
          }
        } else if (st.regex && isCloseGroup(c)) {
          if (frame === root && !frame.group && !specSwallowedGroup(specStack, c)) {
            st.i = i + 1;
            continue;
          }
          const gDepth = frame.group?.depth ?? 0;
          recordGroupDrops(st, st.stackTop, gDepth, c, i);
          pruneGroupTrails(st, st.stackTop, gDepth, true);
          retryAsDivision(st, specStack.length === 1);
          continue;
        }
      }
      if (st.regex && c !== ' ' && c !== '\t') updateNoQuote(st, frame, s, i, c);
      if (st.regex && (c === ';' || c === ',') && (checkFrameMemo(st, false) || checkGroupMemo(st, frame, false))) continue;
      if (st.regex) {
        let end = i + 1;
        const lim = st.regex.limit;
        if (c === ' ' || c === '\t') {
          while (end < lim && (s[end] === ' ' || s[end] === '\t')) end++;
        } else if (isWordChar(s.charCodeAt(i))) {
          while (end < lim && isWordChar(s.charCodeAt(end))) end++;
        }
        st.i = end;
        continue;
      }
      if (!frame.tokens || c === ' ' || c === '\t') {
        st.i = i + 1;
        continue;
      }
      // Consume identifiers and operators as units. Keep ::, == and =~ from becoming labels or assignments.
      const cc = s.charCodeAt(i);
      let kind = c;
      let end = i + 1;
      if (isWordStart(cc) && (i === 0 || !isWordChar(s.charCodeAt(i - 1)))) {
        while (end < s.length && isWordChar(s.charCodeAt(end))) end++;
        kind = 'word';
        if (!frame.hasVal && frame !== root) flushPrevDelim(frame);
        frame.hasVal = true;
      } else if (frame !== root && !frame.hasVal) {
        frame.prevDelim = (c === '{' || c === '(' || c === ',') ? c : '';
        frame.prevDelimAt = i;
        st.i = end;
        continue;
      } else if (c === '=') {
        const next = s[i + 1];
        if (next === '>') { kind = '=>'; end = i + 2; }
        else if (next === '=' || next === '~') { kind = 'other'; end = i + 2; }
      } else if (c === ':') {
        if (s[i + 1] === ':') { kind = 'other'; end = i + 2; }
      } else if (c === '+' && s[i + 1] === '=') {
        kind = '+=';
        end = i + 2;
      } else if ((c === '|' || c === '&') && s[i + 1] === c && s[i + 2] === '=') {
        kind = c === '|' ? '||=' : '&&=';
        end = i + 3;
      }
      frame.tokens.push({ kind, start: i, end });
      st.i = end;
    }
  }
  for (let sIdx = 1; sIdx < st.stackTop; sIdx++) {
    const f = stack[sIdx];
    if (f.expression && f.hasVal && f.tokens) scopes.push(f.tokens);
  }
  return st.stackTop > 1 ? stack[1].at : st.i;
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
    if (m[1].includes('\\') || m[2]?.includes('\\') || (m[3] && m[3] !== '//') || (m[4] && !/^(?:[a-z][a-z0-9+.-]{0,30}:)?\/\/$/i.test(m[4]))) tainted = true;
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
  let hasBracket = false;
  for (let i = 0; i < tokens.length; i++) {
    const { kind } = tokens[i];
    if (isOpenGroup(kind)) {
      if (kind === '[') hasBracket = true;
      groups.push(i);
    } else if (groups.length && PAIRS[tokens[groups[groups.length - 1]].kind] === kind) {
      tokens[groups.pop()].close = i;
    }
  }
  if (!hasBracket) return;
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
    const prevKind = tokens[i - 1]?.kind;
    if (op !== i + 1 || operator.start !== key.end || (quoted(key) && prevKind !== '{' && prevKind !== '(' && prevKind !== ',')) return null;
  } else if (!ASSIGN_OPS.has(operator.kind)) return null;
  if (!quotedValue(value) && value.kind !== '%' && value.kind !== '[') return null;
  const keyStart = quoted(key) ? key.start + 1 : key.start;
  const keyEnd = quoted(key) ? key.end - 1 : key.end;
  if (keyEnd - keyStart < 3) return null;
  return SECRET.test(line.slice(keyStart, keyEnd)) ? op + 1 : null;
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
function trailingAuthority(text, allowLeading = true) {
  if (!text.includes('/') && !text.includes('\\')) return null;
  if (allowLeading) {
    const compact = text.replace(/[\t\n\r]/g, '');
    const head = SCHEME_SEP.exec(compact)?.[0];
    if (head && !/[/?#]/.test(compact.slice(head.length))) {
      let start = 0;
      for (let n = 0; n < head.length; start++) if (!'\t\n\r'.includes(text[start])) n++;
      return { start, leading: true };
    }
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
  const points = cuts.size ? [...new Set([...edits.keys(), ...cuts])].sort((a, b) => a - b) : [...edits.keys()].sort((a, b) => a - b);
  for (const i of points) {
    if (i < start || i >= line.length) continue;
    const edit = edits.get(i);
    const cut = cuts.has(i);
    chunk += line.slice(start, i);
    start = i;
    if (cut) {
      out += hideCodeText(chunk);
      chunk = '';
    }
    if (edit) {
      chunk += edit.text;
      start = edit.end;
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
