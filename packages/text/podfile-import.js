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
// source, subspecs, note). A user or password in an address, and a value whose name is a secret's (secret-floor.js),
// show as (hidden). Every line is charged to the import's work meter (import-work.js) before it
// is read, every target before it is opened and every table before it is written.

import { call, scanRubyEscape, tokens } from './brewfile-import.js';
import { hideSecrets } from './composer-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { maskDoc } from './masked-doc.js';
import { ruleFor } from './secret-floor.js';
import { maskedImport } from './url-secret.js';
import { safeUrl } from './util.js';

const { secretName } = ruleFor('podfile');

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'podfile_runtime';
const CUT = "The rest of this Podfile was not read: the import's work budget ran out.";
const HIDDEN = '(hidden)';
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
// Control-escape targets that evaluate to C0 (0x00-0x1f), disjoint for strictly linear matching.
const CTRL_ESC_TARGET = String.raw`(?:\\(?:x(?:[0-7][0-9a-fA-F]|[0-9a-fA-F](?![0-9a-fA-F]))|[0145][0-7]{2}|(?:[0-7]{2}|[0-7])(?![0-7])|[\x00-\x2f\x38-\x4c\x4e-\x77\x79-\x7e]|M(?!-))|[\x00-\x3e\x40-\x5b\x5d-\x7e])`;
const ESC_WS_BODY = String.raw`(?:[abefnrstv]|[04](?:[0-3][0-7]|40)|(?:[0-3][0-7]|40|[0-7])(?![0-7])|x(?:[01][0-9a-fA-F]|20|[0-9a-fA-F](?![0-9a-fA-F]))|u00(?:[01][0-9a-fA-F]|20)|u\{[ \t]*${U_WS_CP}(?:[ \t]+${U_WS_CP})*[ \t]*\}|(?:c|C-)${CTRL_ESC_TARGET})`;
const ESC_WS = String.raw`(?:\\${ESC_WS_BODY})`;
const URL_WS = String.raw`(?:[\x00-\x1f]|${ESC_WS})`;
const SEP_WS = String.raw`(?:[\x00-\x20]|${ESC_WS})`;
const SEP_CHAR = String.raw`(?:\\(?!${ESC_WS_BODY})|/)`;
const SEP_TAIL = String.raw`(?:${URL_WS}|${SEP_CHAR})*`;
const SCHEME_SEP_TAIL = String.raw`(?:${SEP_WS}*${SEP_CHAR})*`;
const HTTP_SEP = String.raw`(?:(?:${SEP_WS}*${SEP_CHAR})+\\?|\\)`;
const TEXT_SEP_TAIL = SEP_TAIL;
// WHATWG special schemes that accept authority userinfo and single slash/backslash separators.
const SPECIAL_SCHEME = String.raw`(?:[hH]${URL_WS}*[tT]${URL_WS}*[tT]${URL_WS}*[pP](?:${URL_WS}*[sS])?|[fF]${URL_WS}*[tT]${URL_WS}*[pP]|[wW]${URL_WS}*[sS](?:${URL_WS}*[sS])?)`;
const SCHEME_SEP = new RegExp(
  `^((?:[\\x00-\\x20]|${ESC_WS})*)(?:(${SPECIAL_SCHEME}${URL_WS}*:)(${HTTP_SEP})|((?:[a-zA-Z][a-zA-Z0-9+.-]{0,30}:${SEP_WS}*)?${SEP_CHAR}${SEP_WS}*${SEP_CHAR}${SCHEME_SEP_TAIL}))`,
);
const TEXT_SCHEME = new RegExp(
  `(?:${SPECIAL_SCHEME}${URL_WS}*:${HTTP_SEP}|[a-zA-Z][a-zA-Z0-9+.-]{0,30}:${SEP_WS}*/${SEP_WS}*/(?:${SEP_WS}*/)*${URL_WS}*)`,
);
// Start a relative URL at a text or Ruby delimiter, never at the inner slashes of a path.
const RELATIVE_SCHEME = new RegExp(
  `(?:^|(?<=[\\s\\x00-\\x1f"'\`<({[=,:;!|])|(?<=%[qQwWiIrsx]?[^\\w\\s])|(?<=${ESC_WS}))${SEP_CHAR}${URL_WS}*${SEP_CHAR}${TEXT_SEP_TAIL}`,
);
const TEXT_PREFIX = `(?:${TEXT_SCHEME.source}|${RELATIVE_SCHEME.source})`;
const TEXT_URL_HEAD = new RegExp(`^${TEXT_PREFIX}`);
const META_QUOTE_ESC = String.raw`M-(?:\\(?:C-|c))?["'` + '`' + String.raw`]`;
const TEXT_URL = new RegExp(
  `${TEXT_PREFIX}(?:[^ "'` + '`' + String.raw`<>/?#\x00-\x1f\\]|\\(?:\\|["'` + '`' + String.raw`]|${META_QUOTE_ESC}|(?![\\"'` + '`' + String.raw`]|${META_QUOTE_ESC}|${ESC_WS_BODY}))|${URL_WS}(?!${TEXT_SCHEME.source}))*`,
  'g',
);
const URL_SCHEMES = new RegExp(`(${URL_WS}?)(${TEXT_SCHEME.source})`, 'g');
// Strip raw [\t\n\r] outside Ruby \c<TAB> / \C-<TAB> escapes so scheme detection stays aligned.
const URL_CTL_STRIP = /(?:\\\\)+|\\(?:c|C-)[\t\n\r]|[\t\n\r]/g;
const stripUrlCtl = (s) => s.replace(URL_CTL_STRIP, (m) => (m[0] === '\\' ? m : ''));

const ASSIGN_OPS = new Set(['=', '=>', '||=', '&&=', '+=']);
const RUBY_PUNCT_GLOBAL = '"\'`$./+&~\\,;:!@?*=<>';
const isOpenGroup = (c) => c === '[' || c === '(' || c === '{';
const isCloseGroup = (c) => c === ']' || c === ')' || c === '}';
const isWordChar = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || (cc >= 48 && cc <= 57) || cc === 95;
const isWordStart = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || cc === 95;
const isRegexFlag = (c) => c === 'i' || c === 'm' || c === 'x' || c === 'o' || c === 'e' || c === 'n' || c === 's' || c === 'u';
const isAsciiAlpha = (cc) => (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122);
// A command regex can be followed by a separator, closing delimiter, operator or post-expression keyword.
const REGEX_OP_FOLLOWER = /(?:[#;,.})\]+*&|^<>?-]|%(?![0-9A-Fa-f]{2}|\d+[A-Za-z_])|[!=][=~]|=>|::(?=[A-Za-z_])|\\?$)/y;
const REGEX_KW_FOLLOWER = /(?:if|unless|while|until|and|or|do|end|then|else|elsif|when|rescue|ensure|in)\b/y;
const PATH_SUFFIX = /(?:[./:%+,@~-][A-Za-z0-9_./:%+,@~=-]+)?(?:\?[^"'`}\r\n]*|(?:#[A-Za-z0-9_.~%!$&'()*+,;=:@/?-]*)?[ \t]*)["'`]/y;

function rubyGlobalEnd(s, i, limit) {
  if (i + 1 >= limit) return 0;
  const c1 = s[i + 1];
  if (RUBY_PUNCT_GLOBAL.includes(c1)) return i + 2;
  if (c1 === '-') return i + 2 < limit && isWordChar(s.charCodeAt(i + 2)) ? i + 3 : 0;
  const cc1 = s.charCodeAt(i + 1);
  if (cc1 >= 48 && cc1 <= 57) {
    let end = i + 2;
    while (end < limit) {
      const cc = s.charCodeAt(end);
      if (cc < 48 || cc > 57) break;
      end++;
    }
    return end;
  }
  if (c1 === '_' && (i + 2 >= limit || !isWordChar(s.charCodeAt(i + 2)))) return i + 2;
  return 0;
}

function isAfterBraceFollower(s, followerEnd) {
  const fc = s[followerEnd];
  return fc === undefined || fc === '}' || fc === ')' || fc === ']' || fc === ';' || fc === ',' || fc === '.'
    || (fc === '=' && s[followerEnd + 1] === '>')
    || (fc === ':' && s[followerEnd + 1] === ':');
}

function spanHasAuthorityAt(s, from, to) {
  for (let p = from; p < to; ) {
    const c = s[p];
    if (c === '\\') {
      if (s[p + 1] === '#') return false;
      p = scanRubyEscape(s, p, to);
    } else if (c === '@') {
      return true;
    } else if (c === '?' || c === '/' || c === '#') {
      return false;
    } else {
      p++;
    }
  }
  return false;
}

function clampSpecLimits(st) {
  const { specStack } = st;
  if (specStack.length === 0) return;
  const outer = specStack[0];
  if (outer.probe) {
    const cap = Math.min(st.s.length, st.i + Math.max(0, outer.probeBudget));
    for (let n = 0; n < specStack.length; n++) {
      if (specStack[n].limit > cap) specStack[n].limit = cap;
    }
    return;
  }
  const rem = Math.max(0, st.retryBudget - st.retrySteps);
  for (let n = 0; n < specStack.length; n++) {
    const sp = specStack[n];
    const cap = Math.min(st.s.length, sp.start + rem + sp.skipped);
    if (sp.limit > cap) sp.limit = cap;
  }
}

function scanAuthInterp(st, start) {
  const cache = (st.authInterpEnd ??= new Map());
  const cached = cache.get(start);
  if (cached !== undefined) return cached;
  const { s } = st;
  const len = s.length;
  const mode = [{ expr: true, depth: 1, literalEnd: undefined }];
  let p = start + 2;
  let scanned = 2;
  let cmdSpec = null;

  const saveAuthFrame = (idx, f) => {
    if (!cmdSpec || idx >= cmdSpec.level) return;
    if (cmdSpec.saved.has(idx)) return;
    cmdSpec.saved.set(idx, { depth: f.depth, literalEnd: f.literalEnd, inClass: f.inClass });
  };
  const rollbackAuthCmd = () => {
    const spec = cmdSpec;
    cmdSpec = null;
    mode.length = spec.level;
    for (const [idx, frame] of spec.popped) mode[idx] = frame;
    for (const [idx, snap] of spec.saved) {
      const f = mode[idx];
      f.depth = snap.depth;
      f.literalEnd = snap.literalEnd;
      f.inClass = snap.inClass;
    }
    const spent = Math.max(1, scanned - spec.startScanned);
    st.retrySteps += spent;
    if (st.regex) clampSpecLimits(st);
    if (p < spec.limit || spec.limit >= len) (st.authFailedSlash ??= new Set()).add(spec.start);
    p = spec.start + 1;
  };

  while ((p < len && mode.length > 0) || cmdSpec) {
    if (mode.length === 0) {
      cmdSpec = null;
      break;
    }
    if (cmdSpec && p >= cmdSpec.limit) {
      rollbackAuthCmd();
      continue;
    }
    if (p >= len) break;
    const lim = cmdSpec ? cmdSpec.limit : len;
    const topIdx = mode.length - 1;
    const top = mode[topIdx];
    const c = s[p];
    if (!top.expr && top.close === '\\' && c === '\\' && !top.inClass) {
      if (top.depth === 1) {
        if (cmdSpec && topIdx < cmdSpec.level && !cmdSpec.popped.has(topIdx)) cmdSpec.popped.set(topIdx, top);
        mode.pop();
        p++;
        scanned++;
        if (top.flags) {
          while (p < lim && isAsciiAlpha(s.charCodeAt(p))) {
            p++;
            scanned++;
          }
        }
        if (mode.length > 0 && mode[mode.length - 1].expr) {
          saveAuthFrame(mode.length - 1, mode[mode.length - 1]);
          mode[mode.length - 1].literalEnd = p;
        }
      } else {
        saveAuthFrame(topIdx, top);
        top.depth--;
        p++;
        scanned++;
      }
    } else if (c === '\\') {
      const next = !top.expr && top.interpolate ? scanRubyEscape(s, p, lim) : Math.min(p + 2, lim);
      scanned += next - p;
      p = next;
    } else if (top.expr) {
      if (c === '{') {
        saveAuthFrame(topIdx, top);
        top.depth++;
        p++;
        scanned++;
      } else if (c === '}') {
        if (top.depth === 1) {
          if (cmdSpec && topIdx < cmdSpec.level && !cmdSpec.popped.has(topIdx)) cmdSpec.popped.set(topIdx, top);
          mode.pop();
        } else {
          saveAuthFrame(topIdx, top);
          top.depth--;
        }
        p++;
        scanned++;
      } else if (c === '$') {
        const gEnd = rubyGlobalEnd(s, p, lim);
        if (gEnd) {
          saveAuthFrame(topIdx, top);
          top.literalEnd = gEnd;
          scanned += gEnd - p;
          p = gEnd;
        } else {
          p++;
          scanned++;
        }
      } else if (c === '"' || c === "'" || c === '`') {
        mode.push({ expr: false, open: undefined, close: c, depth: 1, interpolate: c !== "'", slash: false, flags: false, inClass: false, command: false });
        p++;
        scanned++;
      } else if (c === '%') {
        const lit = percentLiteral(s, p, top.literalEnd);
        if (lit) {
          mode.push({ expr: false, open: lit.open, close: lit.close, depth: 1, interpolate: lit.interpolate, slash: false, flags: lit.flags, inClass: false, command: false });
          const next = Math.min(lit.start + 1, lim);
          scanned += next - p;
          p = next;
        } else {
          p++;
          scanned++;
        }
      } else if (c === '?' && charLiteral(s, p, top.literalEnd)) {
        const next = s[p + 1] === '\\' ? scanRubyEscape(s, p + 1, lim) : Math.min(p + 2, lim);
        saveAuthFrame(topIdx, top);
        top.literalEnd = next;
        scanned += next - p;
        p = next;
      } else if (c === '/') {
        const ctx = regexContext(s, p, top.literalEnd);
        if (ctx === 'literal') {
          mode.push({ expr: false, open: undefined, close: '/', depth: 1, interpolate: true, slash: true, flags: true, inClass: false, command: false });
          p++;
          scanned++;
        } else if (ctx === 'command' && !cmdSpec && p < st.lastSlash && !st.authFailedSlash?.has(p)) {
          const specLimit = Math.min(len, p + Math.max(64, st.retryBudget - st.retrySteps));
          const cand = {
            expr: false, open: undefined, close: '/', depth: 1, interpolate: true, slash: true, flags: true,
            inClass: false, command: true, bracesLeft: top.depth, afterBrace: false, closeBracePos: undefined,
          };
          cmdSpec = {
            start: p,
            level: mode.length,
            limit: specLimit,
            startScanned: scanned,
            cand,
            saved: new Map(),
            popped: new Map(),
          };
          mode.push(cand);
          p++;
          scanned++;
        } else {
          p++;
          scanned++;
        }
      } else if (c === '#') {
        if (cmdSpec) {
          rollbackAuthCmd();
          continue;
        }
        cache.set(start, -1);
        st.retrySteps += scanned;
        if (st.regex) clampSpecLimits(st);
        return -1;
      } else {
        p++;
        scanned++;
      }
    } else if (top.slash && c === '[') {
      if (!top.inClass) {
        saveAuthFrame(topIdx, top);
        top.inClass = true;
      }
      p++;
      scanned++;
    } else if (top.slash && c === ']') {
      if (top.inClass) {
        saveAuthFrame(topIdx, top);
        top.inClass = false;
      }
      p++;
      scanned++;
    } else if (top.open && c === top.open && !top.inClass) {
      saveAuthFrame(topIdx, top);
      top.depth++;
      p++;
      scanned++;
    } else if (c === top.close && !top.inClass) {
      if (top.depth === 1) {
        const bodyEnd = p;
        if (cmdSpec && topIdx < cmdSpec.level && !cmdSpec.popped.has(topIdx)) cmdSpec.popped.set(topIdx, top);
        mode.pop();
        p++;
        scanned++;
        if (top.flags) {
          if (top.command) {
            while (p < lim && isRegexFlag(s[p])) {
              p++;
              scanned++;
            }
          } else {
            while (p < lim && isAsciiAlpha(s.charCodeAt(p))) {
              p++;
              scanned++;
            }
          }
        }
        if (cmdSpec && top === cmdSpec.cand) {
          const followerEnd = followsRegex(s, p, cmdSpec.limit);
          if (followerEnd < 0) {
            rollbackAuthCmd();
            continue;
          }
          if (top.afterBrace) {
            if (!isAfterBraceFollower(s, followerEnd)) {
              rollbackAuthCmd();
              continue;
            }
            if (top.closeBracePos !== undefined && spanHasAuthorityAt(s, top.closeBracePos + 1, bodyEnd)) {
              rollbackAuthCmd();
              continue;
            }
          } else {
            cmdSpec = null;
          }
        }
        if (mode.length > 0 && mode[mode.length - 1].expr) {
          saveAuthFrame(mode.length - 1, mode[mode.length - 1]);
          mode[mode.length - 1].literalEnd = p;
        }
      } else {
        saveAuthFrame(topIdx, top);
        top.depth--;
        p++;
        scanned++;
      }
    } else if (top.interpolate && c === '#' && p + 1 < lim && s[p + 1] === '{') {
      mode.push({ expr: true, depth: 1, literalEnd: undefined });
      p += 2;
      scanned += 2;
    } else {
      if (top.command && top.bracesLeft && !top.inClass && c === '}') {
        top.afterBrace = true;
        if (--top.bracesLeft === 0) top.closeBracePos = p;
      }
      p++;
      scanned++;
    }
  }
  const res = mode.length === 0 ? p : -1;
  cache.set(start, res);
  st.retrySteps += scanned;
  if (st.regex) clampSpecLimits(st);
  return res;
}

function findAuthorityBoundary(s, start, end, embedded, bsClose) {
  for (let p = start; p < end; ) {
    const c = s[p];
    if (c === '\\') {
      if (bsClose) return p;
      if (p + 1 < end && s[p + 1] === '#') return p;
      p = scanRubyEscape(s, p, end);
    } else if (c === '/' || c === '?' || c === '#') {
      return p;
    } else if (embedded && (c === ' ' || c === '"' || c === "'" || c === '`' || c === '<' || c === '>')) {
      return p;
    } else {
      p++;
    }
  }
  return -1;
}

function hasAuthorityAt(st, from, to, embedded, stringClose) {
  const cache = (st.authorityAt ??= new Map());
  const bsClose = stringClose === '\\' ? 1 : 0;
  const key = from * 4 + (embedded ? 2 : 0) + bsClose;
  let at = cache.get(key);
  if (at === undefined) {
    const { s } = st;
    const len = s.length;
    at = -1;
    let scanned = 0;
    for (let p = from; p < len; ) {
      const c = s[p];
      if (c === '\\') {
        if (bsClose) break;
        if (s[p + 1] === '#') break;
        const nextP = scanRubyEscape(s, p, len);
        scanned += nextP - p;
        p = nextP;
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
    if (scanned > 0) {
      st.retrySteps += scanned;
      if (st.regex) clampSpecLimits(st);
    }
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
  if (ok) {
    st.retrySteps += end - i;
    if (st.regex) clampSpecLimits(st);
  }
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
function percentLiteral(s, i, literalEnd) {
  const type = s[i + 1];
  const typed = type !== undefined && 'qQwWiIrsx'.includes(type);
  const start = i + (typed ? 2 : 1);
  if (start >= s.length) return null;
  const openCode = s.charCodeAt(start);
  if (openCode <= 32 || isWordChar(openCode)) return null;
  if (!typed && (literalEnd === i || (i > 0 && /[A-Za-z0-9_)\]}"'`]/.test(s[i - 1])))) return null;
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

const charLiteral = (s, i, literalEnd) =>
  literalEnd !== i && (i === 0 || !/[A-Za-z0-9_?!)\]}"'`]/.test(s[i - 1])) && i + 1 < s.length && !/\s/.test(s[i + 1]);
const closeCode = (c) => (c === ')' ? 1 : c === ']' ? 2 : 3);
const openCode = (c) => (c === '(' ? 1 : c === '[' ? 2 : c === '{' ? 3 : c === '<' ? 4 : 0);
const FAIL_DROP = { fail: true };
const litKey = (frame) =>
  (openCode(frame.open) << 22)
  | (frame.close.charCodeAt(0) << 6)
  | ((frame.inAuthority ?? 0) << 4)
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

function rootQuoteMask(specStack) {
  let mask = 0;
  for (let n = 0; n < specStack.length; n++) {
    const sp = specStack[n];
    if (sp.level === 1) mask |= sp.literal.quoteMask;
  }
  return mask;
}

function rootSpecFlags(specStack) {
  let qMask = 0;
  let sMask = 0;
  for (let n = 0; n < specStack.length; n++) {
    const sp = specStack[n];
    const lit = sp.literal;
    if (sp.level === 1) qMask |= lit.quoteMask;
    sMask |= lit.afterBrace ? 7 : lit.openGroups;
  }
  return (qMask << 3) | sMask;
}

function specSwallowedGroup(specStack, close) {
  const bit = close === ')' ? 1 : close === ']' ? 2 : 4;
  for (let n = 0; n < specStack.length; n++) {
    const lit = specStack[n].literal;
    if ((lit.openGroups & bit) || lit.afterBrace) return true;
  }
  return false;
}

// Lazily compute, in one reverse O(N) pass, which quote types have an unmatched plausible closing
// quote after each position so root commit accepts trailing comments (e.g. `# don't`) while still
// rejecting speculative regexes that swallowed the opening quote of a string ending after `#`.
function ensureTailQuoteMask(st) {
  if (st.tailQuoteMask) return st.tailQuoteMask;
  const { s } = st;
  const len = s.length;
  const out = new Uint8Array(len + 1);
  let parity = 0;
  let validClose = 0;
  for (let p = len - 1; p >= 0; p--) {
    const c = s[p];
    let bit = 0;
    if (c === '"') bit = 1;
    else if (c === "'") bit = 2;
    else if (c === '`') bit = 4;
    if (bit) {
      let bs = 0;
      for (let b = p - 1; b >= 0 && s[b] === '\\'; b--) bs++;
      if ((bs & 1) === 0) {
        const isApostrophe = bit === 2 && p > 0 && p + 1 < len
          && isWordChar(s.charCodeAt(p - 1)) && isWordChar(s.charCodeAt(p + 1));
        if (!isApostrophe) {
          parity ^= bit;
          if (followsRegex(s, p + 1, len) >= 0) validClose |= bit;
        }
      }
    }
    out[p] = parity & validClose;
  }
  return (st.tailQuoteMask = out);
}

function isRootCommit(st, i = st.i) {
  const c = st.s[i];
  const qMask = rootQuoteMask(st.specStack);
  if (qMask) {
    if (st.regex.probe) return false;
    if (c === undefined) return true;
    if (c === '#') return (qMask & ensureTailQuoteMask(st)[i]) === 0;
    return false;
  }
  if (hasQuoteSpec(st.specStack) && st.regex.probe) return false;
  return c === undefined || c === ';' || c === ',' || c === '#';
}

// Bit 0 always encodes frame.noQuote for both root and interpolation frames.
const exprCtx = (frame, root, rFlags = 0) => (frame === root
  ? (frame.group ? (128 | (frame.noQuote ? 1 : 0)) : ((rFlags << 1) | (frame.noQuote ? 1 : 0)))
  : ((frame.stringClose ? frame.stringClose.charCodeAt(0) : 0) << 4)
    | ((frame.inAuthority ?? 0) << 2)
    | ((frame.depth === 1 ? 1 : 0) << 1)
    | (frame.noQuote ? 1 : 0));

function ensureFrameSig(st, idx, k) {
  const f = st.stack[idx];
  if (!f.fSig) {
    const code = f.expression
      ? frameCodeId(st, 0x2000000 | exprCtx(f, st.root), ensureFullSig(st, f.group))
      : frameCodeId(st, litKey(f), f.depth ?? 1);
    f.fSig = [code];
  }
  if (f.fSig.length > k) return f.fSig[k];
  const left = ensureFrameSig(st, idx, k - 1);
  const right = ensureFrameSig(st, idx - (1 << (k - 1)), k - 1);
  return (f.fSig[k] = liftPairId(st, left, right));
}

function frameDropMap(st, sig, create, fc) {
  const maps = fc
    ? (create ? (st.fcFrameDrop ??= new Map()) : st.fcFrameDrop)
    : (create ? (st.frameDrop ??= new Map()) : st.frameDrop);
  let map = maps?.get(sig);
  if (!map && create) maps.set(sig, (map = new Map()));
  return map;
}

function lookupFrameLift(st, idx, k, stateKey, fc) {
  const sig = ensureFrameSig(st, idx, k);
  let map = frameDropMap(st, sig, false, fc);
  let node = map?.get(stateKey);
  if (node !== undefined) return node;
  if (k === 0) return undefined;
  const first = lookupFrameLift(st, idx, k - 1, stateKey, fc);
  if (!first || first.fail) return first;
  if (first.confirmed || first.endNoQuote) return undefined;
  const midIdx = idx - (1 << (k - 1));
  const midState = first.endPos * 2 + (first.endAfterLit ? 1 : 0);
  const second = lookupFrameLift(st, midIdx, k - 1, midState, fc);
  if (!second || second.confirmed) return undefined;
  const res = second.fail ? FAIL_DROP : second;
  map = frameDropMap(st, sig, true, fc);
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

const dropNext = (st, ctx, node, k, tier = 0) => {
  if (node.up[k] !== undefined) return node.up[k];
  const nextCtx = (ctx & ~1) | (node.endNoQuote[k] ? 1 : 0);
  const next = groupDropMap(st, nextCtx, false, tier)?.get(node.endPos[k] * 2);
  if (next !== undefined) node.up[k] = next;
  return next;
};

function ensureDropLift(st, ctx, node, k, tier = 0) {
  if (node.fail) return false;
  if (!node.sig) {
    node.sig = [node.code];
    node.endPos = [node.nextPos];
    node.endNoQuote = [node.close !== ')'];
    node.up = [];
  }
  if (k === 0) return true;
  if (node.confirmed) return false;
  if (node.sig.length > k) return true;
  if (!ensureDropLift(st, ctx, node, k - 1, tier)) return false;
  const mid = dropNext(st, ctx, node, k - 1, tier);
  if (!mid || mid.fail || mid.confirmed) return false;
  const midCtx = (ctx & ~1) | (node.endNoQuote[k - 1] ? 1 : 0);
  if (!ensureDropLift(st, midCtx, mid, k - 1, tier)) return false;
  node.sig[k] = pairId(st, node.sig[k - 1], mid.sig[k - 1]);
  node.endPos[k] = mid.endPos[k - 1];
  node.endNoQuote[k] = mid.endNoQuote[k - 1];
  node.up[k] = dropNext(st, midCtx, mid, k - 1, tier);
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
    frame.fSig = undefined;
    saveFrame(st, frame, st.stackTop - 1);
    frame.noQuote = nextNoQuote;
  }
}

function allocSpec0(st, literal, i, limit, enclosingLit, probe) {
  let sp = st.pool0;
  if (!sp) {
    sp = st.pool0 = {
      id: 0, literal, start: i, level: st.stackTop, mutated: [], slots: undefined,
      limit, skipped: 0, groupTrail: [], litTrail: [], frameTrail: [],
      confirmed: undefined, failedInner: undefined, dirtyPos: -1, rootFailPos: -1, rootFailMinDepth: 0x3fffffff, probeBudget: 64,
      innerSpecs: 0, enclosingLit, rootGroupDepth: st.root.group?.depth ?? 0, probe,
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
    sp.confirmed = undefined;
    sp.failedInner?.clear();
    sp.dirtyPos = -1;
    sp.rootFailPos = -1;
    sp.rootFailMinDepth = 0x3fffffff;
    sp.probeBudget = 64;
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

function nextUnvisited(jump, x, limit) {
  let r = x;
  while (r < limit && jump[r] !== 0) r = jump[r];
  while (x < r) {
    const nx = jump[x];
    jump[x] = r;
    x = nx;
  }
  return r;
}

function collectConfirmed(item, set, seen, visited) {
  const work = [item];
  while (work.length > 0) {
    const cur = work.pop();
    if (typeof cur === 'number') {
      set.add(cur);
    } else if (cur && !seen.has(cur)) {
      seen.add(cur);
      if (Array.isArray(cur) || cur.arr) {
        const arr = Array.isArray(cur) ? cur : cur.arr;
        const from = Array.isArray(cur) ? 0 : cur.from;
        const to = Math.min(Array.isArray(cur) ? cur.length : cur.to, arr.length);
        if (from < to) {
          let jump = visited.get(arr);
          if (!jump) visited.set(arr, (jump = new Int32Array(arr.length)));
          let k = nextUnvisited(jump, from, to);
          while (k < to) {
            work.push(arr[k]);
            jump[k] = to;
            k = nextUnvisited(jump, k + 1, to);
          }
        }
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
    const visited = new Map();
    for (let n = 0; n < specStack.length; n++) {
      const sp = specStack[n];
      set.add(sp.start);
      if (sp.confirmed) collectConfirmed(sp.confirmed, set, seen, visited);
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

const isFailClosed = (st) => st.specStack.length >= 2 || st.regex.innerSpecs >= 2;

function groupDropMap(st, ctx, create, tier = 0) {
  if (!tier) {
    if (ctx === 0) return create ? (st.groupDrop0 ??= new Map()) : st.groupDrop0;
    if (ctx === 128) return create ? (st.groupDrop1 ??= new Map()) : st.groupDrop1;
    const maps = create ? (st.groupDrop ??= new Map()) : st.groupDrop;
    let map = maps?.get(ctx);
    if (!map && create) maps.set(ctx, (map = new Map()));
    return map;
  }
  const maps = tier === 2
    ? (create ? (st.rgGroupDrop ??= new Map()) : st.rgGroupDrop)
    : (create ? (st.fcGroupDrop ??= new Map()) : st.fcGroupDrop);
  let map = maps?.get(ctx);
  if (!map && create) maps.set(ctx, (map = new Map()));
  return map;
}

function literalDropMap(st, key, create, fc = false) {
  const maps = fc
    ? (create ? (st.fcLiteralDrop ??= new Map()) : st.fcLiteralDrop)
    : (create ? (st.literalDrop ??= new Map()) : st.literalDrop);
  let map = maps?.get(key);
  if (!map && create) maps.set(key, (map = new Map()));
  return map;
}

function prependConfirmed(confirmed, confLen, lastConf, acc) {
  if (acc && acc.arr === confirmed && acc.from === lastConf) {
    return { arr: confirmed, from: confLen, to: acc.to };
  }
  const chunk = { arr: confirmed, from: confLen, to: lastConf };
  return acc ? { a: chunk, b: acc } : chunk;
}

function recordGroupDrops(st, level, depth, close, closePos, existing, existingTier = 0) {
  const { groupTrail, confirmed } = st.regex;
  let g = groupTrail.length;
  if (g === 0 || groupTrail[g - 3] !== level || groupTrail[g - 2] !== depth) return;
  const baseCanCache = st.regex.limit >= st.s.length && !st.regex.probe && st.innerStack.length === 0;
  const spec2 = st.specStack.length >= 2;
  const { dirtyPos, rootFailPos, rootFailMinDepth } = st.regex;
  const allowFc = spec2 || st.regex.innerSpecs >= 2;
  let acc = existing?.confirmed ?? null;
  let lastConf = confirmed?.length ?? 0;
  let node = null;
  let lastCtx = -1;
  let lastBaseCtx = -1;
  let lastTier = -1;
  let map;
  while (g > 0 && groupTrail[g - 3] === level && groupTrail[g - 2] === depth) {
    if (baseCanCache) {
      const confLen = groupTrail[g - 1];
      if (confLen < lastConf) {
        acc = prependConfirmed(confirmed, confLen, lastConf, acc);
        lastConf = confLen;
        node = null;
      }
      const key = groupTrail[g - 4];
      const entryPos = Math.floor(key / 2);
      let tier = -1;
      if (spec2) tier = 1;
      else if (entryPos > dirtyPos) {
        if (entryPos > rootFailPos) tier = 0;
        else if (level === 1 && depth < rootFailMinDepth) tier = 2;
        else if (allowFc) tier = 1;
      } else if (allowFc) tier = 1;
      if (tier !== -1) {
        const ctx = groupTrail[g - 5];
        const baseCtx = ctx & ~1;
        if (ctx !== lastCtx || tier !== lastTier) {
          if (baseCtx !== lastBaseCtx || tier !== lastTier) {
            node = null;
            lastBaseCtx = baseCtx;
            lastTier = tier;
          }
          lastCtx = ctx;
          map = groupDropMap(st, ctx, true, tier);
        }
        node ??= (existing && existingTier === tier && acc === (existing.confirmed ?? null))
          ? existing
          : { close, code: closeCode(close), closePos, nextPos: closePos + 1, up: undefined, sig: undefined, endPos: undefined, endNoQuote: undefined, confirmed: acc };
        map.set(key, node);
      }
    }
    g -= 5;
  }
  groupTrail.length = g;
}

function recordLitDrops(st, level, depth, closePos, existing, minSpan = 0, existingFc = false, samePairedLit = false) {
  const { litTrail, confirmed } = st.regex;
  let l = litTrail.length;
  if (l === 0 || litTrail[l - 3] !== level || litTrail[l - 2] !== depth) return;
  const baseCanCache = st.regex.limit >= st.s.length && !st.regex.probe && st.innerStack.length === 0;
  const spec2 = st.specStack.length >= 2;
  const dirtyLim = Math.max(st.regex.dirtyPos, st.regex.rootFailPos);
  const allowFc = spec2 || st.regex.innerSpecs >= 2 || samePairedLit;
  let acc = existing?.confirmed ?? null;
  let lastConf = confirmed?.length ?? 0;
  let cleanNode = null;
  let fcNode = null;
  while (l > 0 && litTrail[l - 3] === level && litTrail[l - 2] === depth) {
    if (baseCanCache) {
      const entryPos = litTrail[l - 4];
      const confLen = litTrail[l - 1];
      if (confLen < lastConf) {
        acc = prependConfirmed(confirmed, confLen, lastConf, acc);
        lastConf = confLen;
        cleanNode = null;
        fcNode = null;
      }
      if (closePos - entryPos >= minSpan) {
        let targetFc = -1;
        if (spec2) targetFc = 1;
        else if (entryPos > dirtyLim) targetFc = 0;
        else if (allowFc) targetFc = 1;
        if (targetFc !== -1) {
          const fc = targetFc === 1;
          let node = fc ? fcNode : cleanNode;
          if (!node) {
            node = (existing && existingFc === fc && acc === (existing.confirmed ?? null))
              ? existing
              : { closePos, nextPos: closePos + 1, endPos: [closePos + 1], up: [], confirmed: acc };
            if (fc) fcNode = node;
            else cleanNode = node;
          }
          literalDropMap(st, litTrail[l - 5], true, fc).set(entryPos, node);
        }
      }
    }
    l -= 5;
  }
  litTrail.length = l;
}

function recordFrameDrops(st, level, endPos, endAfterLit, endNoQuote, existing, existingFc = false) {
  const { frameTrail, confirmed } = st.regex;
  let f = frameTrail.length;
  if (f === 0 || frameTrail[f - 2] !== level) return;
  const baseCanCache = st.regex.limit >= st.s.length && !st.regex.probe && st.innerStack.length === 0;
  const spec2 = st.specStack.length >= 2;
  const dirtyLim = Math.max(st.regex.dirtyPos, st.regex.rootFailPos);
  const allowFc = spec2 || st.regex.innerSpecs >= 2;
  let acc = existing?.confirmed ?? null;
  let lastConf = confirmed?.length ?? 0;
  let cleanNode = null;
  let fcNode = null;
  while (f > 0 && frameTrail[f - 2] === level) {
    if (baseCanCache) {
      const confLen = frameTrail[f - 1];
      if (confLen < lastConf) {
        acc = prependConfirmed(confirmed, confLen, lastConf, acc);
        lastConf = confLen;
        cleanNode = null;
        fcNode = null;
      }
      const stateKey = frameTrail[f - 3];
      const entryPos = Math.floor(stateKey / 2);
      let targetFc = -1;
      if (spec2) targetFc = 1;
      else if (entryPos > dirtyLim) targetFc = 0;
      else if (allowFc) targetFc = 1;
      if (targetFc !== -1) {
        const fc = targetFc === 1;
        let node = fc ? fcNode : cleanNode;
        if (!node) {
          node = (existing && existingFc === fc && acc === (existing.confirmed ?? null))
            ? existing
            : { endPos, endAfterLit, endNoQuote, confirmed: acc };
          if (fc) fcNode = node;
          else cleanNode = node;
        }
        frameDropMap(st, frameTrail[f - 4], true, fc).set(stateKey, node);
      }
    }
    f -= 4;
  }
  frameTrail.length = f;
}

function pruneTrailsAbove(st, targetTop) {
  const { groupTrail, litTrail, frameTrail } = st.regex;
  let g = groupTrail.length;
  while (g > 0 && groupTrail[g - 3] > targetTop) g -= 5;
  groupTrail.length = g;
  let l = litTrail.length;
  while (l > 0 && litTrail[l - 3] > targetTop) l -= 5;
  litTrail.length = l;
  let f = frameTrail.length;
  while (f > 0 && frameTrail[f - 2] > targetTop) f -= 4;
  frameTrail.length = f;
}

function pruneLitTrails(st, level, maxDepth) {
  const { litTrail } = st.regex;
  let l = litTrail.length;
  while (l > 0 && (litTrail[l - 3] > level || (litTrail[l - 3] === level && litTrail[l - 2] > maxDepth))) l -= 5;
  litTrail.length = l;
}

function pruneGroupTrails(st, level, minDepth, inclusive = false) {
  const { groupTrail } = st.regex;
  let g = groupTrail.length;
  while (g > 0 && (groupTrail[g - 3] > level
      || (groupTrail[g - 3] === level && (inclusive ? groupTrail[g - 2] >= minDepth : groupTrail[g - 2] > minDepth)))) {
    g -= 5;
  }
  groupTrail.length = g;
}

function memoFailDrops(st, sp, fcOnly) {
  const { groupTrail, litTrail, frameTrail, dirtyPos, rootFailPos, rootFailMinDepth, innerSpecs, enclosingLit } = sp;
  const dirtyLim = Math.max(dirtyPos, rootFailPos);
  const allowFc = fcOnly || innerSpecs >= 2;
  const pairedLitKey = enclosingLit && enclosingLit.open ? litKey(enclosingLit) : -1;
  if (groupTrail.length) {
    for (let n = 0; n < groupTrail.length; n += 5) {
      const key = groupTrail[n + 1];
      const entryPos = Math.floor(key / 2);
      if (fcOnly) groupDropMap(st, groupTrail[n], true, 1).set(key, FAIL_DROP);
      else if (entryPos > dirtyPos) {
        if (entryPos > rootFailPos) groupDropMap(st, groupTrail[n], true, 0).set(key, FAIL_DROP);
        else if (groupTrail[n + 2] === 1 && groupTrail[n + 3] < rootFailMinDepth) groupDropMap(st, groupTrail[n], true, 2).set(key, FAIL_DROP);
        else if (allowFc) groupDropMap(st, groupTrail[n], true, 1).set(key, FAIL_DROP);
      } else if (allowFc) groupDropMap(st, groupTrail[n], true, 1).set(key, FAIL_DROP);
    }
  }
  if (litTrail.length) {
    for (let n = 0; n < litTrail.length; n += 5) {
      const key = litTrail[n];
      const entryPos = litTrail[n + 1];
      if (fcOnly) literalDropMap(st, key, true, true).set(entryPos, FAIL_DROP);
      else if (entryPos > dirtyLim) literalDropMap(st, key, true, false).set(entryPos, FAIL_DROP);
      else if (allowFc || key === pairedLitKey) literalDropMap(st, key, true, true).set(entryPos, FAIL_DROP);
    }
  }
  if (frameTrail.length) {
    for (let n = 0; n < frameTrail.length; n += 4) {
      const stateKey = frameTrail[n + 1];
      const entryPos = Math.floor(stateKey / 2);
      if (fcOnly) frameDropMap(st, frameTrail[n], true, true).set(stateKey, FAIL_DROP);
      else if (entryPos > dirtyLim) frameDropMap(st, frameTrail[n], true, false).set(stateKey, FAIL_DROP);
      else if (allowFc) frameDropMap(st, frameTrail[n], true, true).set(stateKey, FAIL_DROP);
    }
  }
}

function recordCandBodyFail(st, cand) {
  const trail = cand?.bodyTrail;
  if (!trail || !st.regex || st.regex.limit < st.s.length || st.regex.probe) return;
  if (st.innerStack.length === 0 && st.specStack.length === 1) {
    if (st.regex.innerSpecs === 0) {
      const set = (st.candBodyFail ??= new Set());
      for (let n = 0; n < trail.length; n++) set.add(trail[n]);
    }
  } else {
    const set = (st.fcCandFail ??= new Set());
    for (let n = 0; n < trail.length; n++) set.add(trail[n]);
  }
}

function retryAsDivision(st, memoize = false, tainted = false) {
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
    const hadTaint = tainted || st.regex.dirtyPos > inner.dirtyPosAt || st.regex.rootFailPos > inner.rootFailPosAt;
    st.regex.innerSpecs = inner.innerSpecsAt;
    st.regex.dirtyPos = hadTaint ? Math.max(inner.dirtyPosAt, inner.innerStart) : inner.dirtyPosAt;
    st.regex.rootFailPos = inner.rootFailPosAt;
    st.regex.rootFailMinDepth = inner.rootFailMinDepthAt;
    const worked = Math.max(1, Math.min(st.i, st.regex.limit) - inner.innerStart);
    if (st.specStack[0].probe) st.specStack[0].probeBudget -= worked;
    st.retrySteps += worked;
    if (st.i < st.regex.limit || st.regex.limit >= st.s.length) {
      (st.regex.failedInner ??= new Set()).add(inner.innerFailKey);
    }
    pruneTrailsAbove(st, inner.innerLevel);
    st.stackTop = inner.innerLevel;
    st.i = inner.innerStart + 1;
    clampSpecLimits(st);
    return;
  }
  const sp = st.specStack.pop();
  st.regex = st.specStack[st.specStack.length - 1] ?? null;
  const { start, limit, skipped } = sp;
  if (memoize && limit >= st.s.length && !sp.probe) {
    memoFailDrops(st, sp, Boolean(st.regex));
  }
  const worked = Math.max(1, Math.min(st.i, limit) - start - skipped);
  if (st.specStack.length > 0 && st.specStack[0].probe) st.specStack[0].probeBudget -= worked;
  st.retrySteps += worked;
  restoreFrames(st, sp);
  if (st.regex) {
    if (sp.dirtyPos !== -1 || sp.rootFailPos !== -1 || sp.limit < st.s.length || sp.level > 1) {
      if (start > st.regex.dirtyPos) st.regex.dirtyPos = start;
    }
  } else {
    if (sp === st.pool0) {
      sp.mutated.length = 0;
      sp.groupTrail.length = 0;
      sp.litTrail.length = 0;
      sp.frameTrail.length = 0;
      sp.slots?.clear();
      sp.confirmed = undefined;
      sp.failedInner?.clear();
    }
    st.stack[st.stackTop - 1].tokens?.push({ kind: '/', start, end: start + 1 });
  }
  // Resume after this slash. Later command slashes may still open regexes.
  st.i = start + 1;
  if (st.regex) clampSpecLimits(st);
}

function checkLiteralMemo(st, lit) {
  if (!st.regex || st.comment || lit.expression || lit.isCandidate) return false;
  const key = litKey(lit);
  const depth = lit.depth ?? 1;
  const samePairedLit = Boolean(lit === st.regex.enclosingLit && lit.open);
  let useFc = false;
  let map = literalDropMap(st, key, false, false);
  let node = map?.get(st.i);
  if (!node && (isFailClosed(st) || samePairedLit)) {
    map = literalDropMap(st, key, false, true);
    node = map?.get(st.i);
    if (node) useFc = true;
  }
  if (!node) {
    st.regex.litTrail.push(key, st.i, st.stackTop, depth, st.regex.confirmed?.length ?? 0);
    return false;
  }
  const startPos = st.i;
  if (useFc && startPos > st.regex.dirtyPos) st.regex.dirtyPos = startPos;
  if (node.fail) {
    retryAsDivision(st, true);
    return true;
  }
  recordLitDrops(st, st.stackTop, depth, node.closePos, node, 0, useFc, samePairedLit);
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
      retryAsDivision(st, true);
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
  const rFlags = frame === st.root ? rootSpecFlags(st.specStack) : 0;
  let ctx = exprCtx(frame, st.root, rFlags);
  const gDepth = frame.group?.depth ?? 0;
  const nextCh = st.s[st.i];
  const litAdj = afterLit && (nextCh === '/' || nextCh === ' ' || nextCh === '\t');
  const key = st.i * 2 + (litAdj ? 1 : 0);
  let tier = 0;
  let map = groupDropMap(st, ctx, false, 0);
  let cur = map?.get(key);
  if (!cur && frame === st.root && gDepth >= st.regex.rootGroupDepth && !isFailClosed(st)) {
    map = groupDropMap(st, ctx, false, 2);
    cur = map?.get(key);
    if (cur) tier = 2;
  }
  if (!cur && isFailClosed(st)) {
    map = groupDropMap(st, ctx, false, 1);
    cur = map?.get(key);
    if (cur) tier = 1;
  }
  if (!cur) {
    const { groupTrail } = st.regex;
    const len = groupTrail.length;
    if (groupTrail[len - 5] !== ctx || groupTrail[len - 4] !== key || groupTrail[len - 3] !== st.stackTop) {
      groupTrail.push(ctx, key, st.stackTop, gDepth, st.regex.confirmed?.length ?? 0);
    }
    return false;
  }
  const startPos = st.i;
  if (tier === 1) {
    if (startPos > st.regex.dirtyPos) st.regex.dirtyPos = startPos;
  } else if (tier === 2) {
    if (startPos > st.regex.rootFailPos) st.regex.rootFailPos = startPos;
    if (gDepth + 1 < st.regex.rootFailMinDepth) st.regex.rootFailMinDepth = gDepth + 1;
  }
  if (cur.fail) {
    retryAsDivision(st, true);
    return true;
  }
  recordGroupDrops(st, st.stackTop, gDepth, cur.close, cur.closePos, cur, tier);
  let hops = 0;
  while (cur) {
    if (cur.fail) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      retryAsDivision(st, true);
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
      retryAsDivision(st, true);
      return true;
    }
    if (cur.code !== frame.group.code) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      pruneGroupTrails(st, st.stackTop, frame.group.depth, true);
      retryAsDivision(st, true);
      return true;
    }
    let k = 0;
    while (
      ensureDropLift(st, ctx, cur, k + 1, tier)
      && ensureGroupLift(st, frame.group, k + 1)
      && cur.sig[k + 1] === frame.group.sig[k + 1]
      && (tier !== 2 || frame.group.depth - (1 << (k + 1)) + 1 >= st.regex.rootGroupDepth)
      && (frame === st.root || frame.depth === 1 || frame.depth - (frame.group.braces - (frame.group.up[k + 1]?.braces ?? 0)) > 1)
    ) {
      k++;
    }
    ensureDropLift(st, ctx, cur, 0, tier);
    ensureGroupLift(st, frame.group, 0);
    if (tier === 2) {
      const minD = frame.group.depth - (1 << k) + 2;
      if (minD < st.regex.rootFailMinDepth) st.regex.rootFailMinDepth = minD;
    }
    if (st.scopes && cur.confirmed) (st.regex.confirmed ??= []).push(cur.confirmed);
    const oldBraces = frame.group.braces;
    const nextGroup = frame.group.up[k];
    touchFrame(st, frame, st.stackTop - 1);
    if (frame !== st.root) frame.depth -= oldBraces - (nextGroup?.braces ?? 0);
    frame.group = nextGroup;
    frame.noQuote = cur.endNoQuote[k];
    st.i = cur.endPos[k];
    hops++;
    pruneGroupTrails(st, st.stackTop, frame.group?.depth ?? 0, false);
    if (tier === 2 && (frame.group?.depth ?? 0) < st.regex.rootGroupDepth) {
      ctx = exprCtx(frame, st.root, rFlags);
      break;
    }
    const nextCtx = exprCtx(frame, st.root, rFlags);
    if (nextCtx !== ctx) {
      if (frame === st.root && !frame.group && isRootCommit(st)) {
        if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
        return true;
      }
      const sameBase = (nextCtx & ~1) === (ctx & ~1);
      const prevCur = cur;
      ctx = nextCtx;
      map = groupDropMap(st, ctx, false, tier);
      cur = sameBase ? dropNext(st, ctx, prevCur, k, tier) : map?.get(st.i * 2);
    } else {
      cur = dropNext(st, ctx, cur, k, tier);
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
  if (top.isCandidate) return false;
  const sig0 = ensureFrameSig(st, st.stackTop - 1, 0);
  let curAfterLit = Boolean(top.expression && afterLit);
  let stateKey = st.i * 2 + (curAfterLit ? 1 : 0);
  let useFc = false;
  let node = frameDropMap(st, sig0, false, false)?.get(stateKey);
  if (!node && isFailClosed(st)) {
    node = frameDropMap(st, sig0, false, true)?.get(stateKey);
    if (node) useFc = true;
  }
  if (!node) {
    const { frameTrail } = st.regex;
    if (frameTrail[frameTrail.length - 4] !== sig0
        || frameTrail[frameTrail.length - 3] !== stateKey
        || frameTrail[frameTrail.length - 2] !== st.stackTop) {
      frameTrail.push(sig0, stateKey, st.stackTop, st.regex.confirmed?.length ?? 0);
    }
    return false;
  }
  const startPos = st.i;
  if (useFc && startPos > st.regex.dirtyPos) st.regex.dirtyPos = startPos;
  if (node.fail) {
    retryAsDivision(st, true);
    return true;
  }
  recordFrameDrops(st, st.stackTop, node.endPos, node.endAfterLit, node.endNoQuote, node, useFc);
  let hops = 0;
  while (st.stackTop > floor) {
    const idx = st.stackTop - 1;
    const f = stack[idx];
    if (f.isCandidate) break;
    const fSig0 = ensureFrameSig(st, idx, 0);
    stateKey = st.i * 2 + (f.expression && curAfterLit ? 1 : 0);
    node = frameDropMap(st, fSig0, false, useFc)?.get(stateKey);
    if (!node) {
      st.regex.frameTrail.push(fSig0, stateKey, st.stackTop, st.regex.confirmed?.length ?? 0);
      break;
    }
    if (node.fail) {
      if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
      retryAsDivision(st, true);
      return true;
    }
    let k = 0;
    while (!node.confirmed && !node.endNoQuote && st.stackTop - (1 << (k + 1)) >= floor) {
      const lifted = lookupFrameLift(st, idx, k + 1, stateKey, useFc);
      if (!lifted) break;
      if (lifted.fail) {
        if (st.i > startPos) advanceBudget(st, st.i - startPos, hops);
        retryAsDivision(st, true);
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
      parent.noQuote = node.endNoQuote;
      parent.fSig = undefined;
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

function canPromoteInner(st, frame, afterBrace) {
  if (st.innerStack.length !== 1 || st.regex.probe || st.specStack.length >= 2 || st.regex.innerSpecs >= 2) return false;
  if (afterBrace) {
    const { enclosingLit } = frame;
    if (enclosingLit && enclosingLit === st.regex.enclosingLit && enclosingLit.open && enclosingLit.depth > 1) return false;
    if ((st.root.group?.depth ?? 0) > st.regex.rootGroupDepth) return false;
  }
  return true;
}

function retryFailClosedInner(st, frame, afterBrace) {
  const rootOnly = Boolean(
    afterBrace
    && st.innerStack.length === 1
    && !st.regex.probe
    && st.specStack.length < 2
    && st.regex.innerSpecs < 2
    && !(frame.enclosingLit && frame.enclosingLit === st.regex.enclosingLit && frame.enclosingLit.open && frame.enclosingLit.depth > 1)
    && (st.root.group?.depth ?? 0) > st.regex.rootGroupDepth
    && st.regex.dirtyPos <= frame.dirtyPosAt,
  );
  const start = frame.innerStart;
  const rd = st.root.group?.depth ?? 0;
  retryAsDivision(st);
  if (rootOnly) {
    if (start > st.regex.rootFailPos) st.regex.rootFailPos = start;
    if (rd < st.regex.rootFailMinDepth) st.regex.rootFailMinDepth = rd;
  } else if (start > st.regex.dirtyPos) {
    st.regex.dirtyPos = start;
  }
}

function quickRejectSlash(st, frame, i, canPromote) {
  const { s } = st;
  const lim = st.regex ? st.regex.limit : s.length;
  const fullBudget = st.regex
    ? (!st.regex.probe && st.regex.limit >= s.length)
    : (st.candBodyFail !== undefined && st.retrySteps < st.retryBudget && i + st.retryBudget - st.retrySteps >= s.length);
  const bracesLeft = st.regex && frame.stringClose ? frame.depth : 0;
  const rootDeeper = st.regex && (st.root.group?.depth ?? 0) > st.regex.rootGroupDepth;
  const checkFc = Boolean(st.regex && fullBudget && st.fcCandFail);
  const checkFcFailFast = Boolean(st.regex && canPromote === 0 && !st.regex.probe);
  if (!st.hasOpenBracket && !fullBudget && !checkFcFailFast) return false;
  let sawRootBrace = false;
  for (let p = i + 1; p < lim; p++) {
    const c = s[p];
    if (c === '/' || c === '\\') return false;
    if (c === '[') {
      return st.hasOpenBracket && p + 1 > (st.lastClassEnd ??= (st.lastSlash > 0 ? s.lastIndexOf(']', st.lastSlash - 1) : -1));
    }
    if (c === '#') {
      if (p + 1 < lim && s[p + 1] === '{') {
        if (!st.regex) {
          if (fullBudget && st.candBodyFail.has(p)) return true;
        } else if (checkFc && !sawRootBrace && st.fcCandFail.has(p)) {
          if (i > st.regex.dirtyPos) st.regex.dirtyPos = i;
          st.retrySteps += Math.max(1, p - i);
          clampSpecLimits(st);
          return true;
        }
      }
      return false;
    }
    if (checkFcFailFast && ((c === '}' && bracesLeft > 0) || c === '"' || c === "'" || c === '`')) {
      if (i > st.regex.dirtyPos) st.regex.dirtyPos = i;
      st.retrySteps += Math.max(1, p - i);
      clampSpecLimits(st);
      return true;
    }
    if (c === '}' && bracesLeft > 0 && rootDeeper) sawRootBrace = true;
  }
  return false;
}

function closeFrame(st, frame, candidate, hasAt) {
  const { s, stack, root, specStack, innerStack, scopes } = st;
  let i = st.i;
  const c = s[i];
  if (st.regex && frame.expression && frame.group) {
    if (!st.comment) recordGroupDrops(st, st.stackTop, frame.group.depth, c, i);
    pruneGroupTrails(st, st.stackTop, frame.group.depth, true);
    retryAsDivision(st, true);
    return;
  }
  const poppedLevel = st.stackTop;
  const bodyEnd = i;
  if (st.regex && !st.comment) {
    if (frame.expression) recordGroupDrops(st, poppedLevel, 0, c, i);
    else if (!frame.isCandidate) {
      recordLitDrops(st, poppedLevel, 1, i, undefined, frame.at > st.regex.start ? 32 : 0, false, Boolean(frame === st.regex.enclosingLit && frame.open));
    }
  }
  st.stackTop--;
  if (!st.regex) stack.length = st.stackTop;
  if (st.regex) {
    const { groupTrail, litTrail } = st.regex;
    let g = groupTrail.length;
    while (g > 0 && groupTrail[g - 3] > st.stackTop) g -= 5;
    groupTrail.length = g;
    let l = litTrail.length;
    while (l > 0 && litTrail[l - 3] > st.stackTop) l -= 5;
    litTrail.length = l;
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
      recordCandBodyFail(st, frame);
      st.i = -followerEnd;
      retryAsDivision(st);
      return;
    }
    if (frame.afterBrace) {
      if (st.regex.probe) {
        retryAsDivision(st);
        return;
      }
      if (!isAfterBraceFollower(s, followerEnd)) {
        retryAsDivision(st);
        return;
      }
      if (frame.inAuthority && frame.closeBracePos !== undefined
          && hasAuthorityAt(st, frame.closeBracePos + 1, bodyEnd, frame.inAuthority === 2, frame.stringClose)) {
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
  if (st.regex && st.deepFrames && !st.comment && !frame.isCandidate) {
    recordFrameDrops(st, poppedLevel, i, !frame.expression, Boolean(!frame.expression && frame.slash));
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
        if (frame.afterBrace || frame.hasQuote) {
          if (canPromoteInner(st, frame, frame.afterBrace)) {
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
              confirmed: transferred,
              failedInner: undefined,
              dirtyPos: -1,
              rootFailPos: -1,
              rootFailMinDepth: 0x3fffffff,
              probeBudget: 0,
              innerSpecs: 0,
              enclosingLit: frame.enclosingLit,
              rootGroupDepth: root.group?.depth ?? 0,
              probe: false,
            };
            specStack.push(sp);
            st.regex = sp;
          } else {
            retryFailClosedInner(st, frame, frame.afterBrace);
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
    if (st.regex) {
      if (parent.isCandidate && !parent.inClass && !st.regex.probe && st.regex.limit >= s.length) {
        if (innerStack.length === 0 && specStack.length === 1 && st.regex.innerSpecs === 0) {
          if (st.candBodyFail?.has(i)) {
            recordCandBodyFail(st, parent);
            retryAsDivision(st);
            return;
          }
          (parent.bodyTrail ??= []).push(i);
        } else if (innerStack.length > 0 || isFailClosed(st)) {
          if (st.fcCandFail?.has(i)) {
            recordCandBodyFail(st, parent);
            if (innerStack.length === 0 && i > st.regex.dirtyPos) st.regex.dirtyPos = i;
            retryAsDivision(st, false, true);
            return;
          }
          (parent.bodyTrail ??= []).push(i);
        }
      }
      if (checkFrameMemo(st, false) || checkLiteralMemo(st, parent)) return;
    }
  } else {
    if (st.regex) saveFrame(st, parent, st.stackTop - 1);
    parent.literalEnd = i;
    parent.noQuote = Boolean(frame.slash);
    parent.fSig = undefined;
    if (st.regex && (checkFrameMemo(st, true) || checkGroupMemo(st, parent, true))) return;
  }
}

function openSlash(st, frame, context, lastSlash) {
  const { s, stack, specStack, innerStack } = st;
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
  let innerFailKey = 0;
  let canPromote = 0;
  if (speculative && st.regex) {
    canPromote = innerStack.length === 0 && !st.regex.probe && specStack.length < 2 && st.regex.innerSpecs < 2 ? 1 : 0;
    const baseKey = i * 1048576
      + (((frame.stringClose ? frame.stringClose.charCodeAt(0) : 0) << 4)
        | ((frame.inAuthority ?? 0) << 2)
        | (frame.depth === 1 ? 2 : 0));
    innerFailKey = baseKey + canPromote;
    if (st.regex.failedInner && (st.regex.failedInner.has(innerFailKey) || (canPromote === 0 && st.regex.failedInner.has(baseKey + 1)))) {
      st.i = i + 1;
      return;
    }
  }
  if (speculative && quickRejectSlash(st, frame, i, canPromote)) {
    if (!st.regex) frame.tokens?.push({ kind: '/', start: i, end: i + 1 });
    st.i = i + 1;
    return;
  }
  let literal;
  if (speculative) {
    const { depth, stringClose, inAuthority } = frame;
    const parent = st.stackTop > 1 ? stack[st.stackTop - 2] : undefined;
    const enclosingLit = parent && !parent.expression ? parent : undefined;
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
      innerFailKey,
      enclosingLit,
      specDepth: 0,
      confirmedLen: 0,
      innerSpecsAt: 0,
      dirtyPosAt: -1,
      rootFailPosAt: -1,
      rootFailMinDepthAt: 0x3fffffff,
      bodyTrail: undefined,
      afterBrace: false,
      closeBracePos: undefined,
      hasQuote: false,
      quoteMask: 0,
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
      literal.dirtyPosAt = st.regex.dirtyPos;
      literal.rootFailPosAt = st.regex.rootFailPos;
      literal.rootFailMinDepthAt = st.regex.rootFailMinDepth;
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
function scanRuby(s, scopes, diag) {
  const root = makeExprFrame(undefined, undefined, scopes && [], undefined, 0);
  if (scopes) scopes.push(root.tokens);
  const lastSlash = s.lastIndexOf('/');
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
    lastSlash,
    lastClassEnd: undefined,
    tailQuoteMask: undefined,
    hasOpenBracket,
    comment: false,
    groupDrop: undefined,
    groupDrop0: undefined,
    groupDrop1: undefined,
    literalDrop: undefined,
    frameDrop: undefined,
    fcGroupDrop: undefined,
    rgGroupDrop: undefined,
    fcLiteralDrop: undefined,
    fcFrameDrop: undefined,
    candBodyFail: undefined,
    fcCandFail: undefined,
    authorityAt: undefined,
    authInterpEnd: undefined,
    authFailedSlash: undefined,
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
    if (st.regex && st.stackTop === 1 && !root.group) {
      if (specStack.length >= 2 && i > st.regex.dirtyPos) st.regex.dirtyPos = i;
      if (isRootCommit(st, i)) {
        if (commitAllSpecs(st)) continue;
      }
    }
    if (st.regex && i >= st.regex.limit) {
      if (i === s.length) {
        const openCand = innerStack.length > 0
          ? innerStack[innerStack.length - 1]
          : (st.stackTop > st.regex.level && stack[st.regex.level] === st.regex.literal ? st.regex.literal : null);
        if (openCand) recordCandBodyFail(st, openCand);
      }
      retryAsDivision(st, i === s.length);
      continue;
    }
    if (i === s.length) break;
    const frame = stack[st.stackTop - 1];
    const candidate = innerStack.length > 0 ? innerStack[innerStack.length - 1] : st.regex?.literal;
    let literal;
    let context;
    let gEnd;
    if (!frame.expression && c === frame.close && frame.close === '\\' && !frame.inClass && (!frame.open || frame.depth === 1)) {
      closeFrame(st, frame, candidate, hasAt);
    } else if (c === '\\') {
      const lim = st.regex ? st.regex.limit : s.length;
      const end = !frame.expression && frame.interpolate ? scanRubyEscape(s, i, lim) : Math.min(i + 2, lim);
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
      if (st.regex && frame === candidate && !frame.inClass && !st.regex.probe && st.regex.limit >= s.length) {
        if (innerStack.length === 0 && specStack.length === 1 && st.regex.innerSpecs === 0) {
          if (st.candBodyFail?.has(i)) {
            recordCandBodyFail(st, frame);
            retryAsDivision(st);
            continue;
          }
          (frame.bodyTrail ??= []).push(i);
        } else if (innerStack.length > 0 || isFailClosed(st)) {
          if (st.fcCandFail?.has(i)) {
            recordCandBodyFail(st, frame);
            if (innerStack.length === 0 && i > st.regex.dirtyPos) st.regex.dirtyPos = i;
            retryAsDivision(st, false, true);
            continue;
          }
          (frame.bodyTrail ??= []).push(i);
        }
      }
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
          if (auth && findAuthorityBoundary(s, frame.spanStart, i, auth === 2, frame.close === '\\') >= 0) auth = 0;
          if (!auth) {
            const span = s.slice(frame.spanStart, i);
            if (span.includes('/') || span.includes('\\')) {
              const ta = trailingAuthority(span, frame.spanStart === frame.bodyOrigin);
              if (ta) auth = ta.leading ? 1 : 2;
            }
          }
          if (frame.inAuthority !== auth) {
            dirtyFrame(st, frame);
            frame.inAuthority = auth;
          }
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
        if (st.regex && !st.comment && !frame.isCandidate) {
          recordLitDrops(st, st.stackTop, frame.depth, i, undefined, 0, false, Boolean(frame === st.regex.enclosingLit && frame.open));
        }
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
          if (frame === candidate && innerStack.length > 0 && !canPromoteInner(st, frame, true)) {
            retryFailClosedInner(st, frame, true);
            continue;
          }
        }
        if (frame.isCandidate) {
          let qBit = 0;
          if (c === '"') qBit = 1;
          else if (c === "'") qBit = 2;
          else if (c === '`') qBit = 4;
          if (qBit) {
            frame.hasQuote = true;
            frame.quoteMask |= qBit;
            if (frame === candidate && innerStack.length > 0 && !canPromoteInner(st, frame, frame.afterBrace)) {
              retryFailClosedInner(st, frame, frame.afterBrace);
              continue;
            }
          } else if (c === '(') frame.openGroups |= 1;
          else if (c === '[') frame.openGroups |= 2;
          else if (c === '{') frame.openGroups |= 4;
        }
        const lim = st.regex ? st.regex.limit : s.length;
        let end = i + 1;
        if (frame.slash && frame.inClass) {
          while (end < lim) {
            const cc = s.charCodeAt(end);
            if (cc === 93 || cc === 92 || cc === 35 || cc === 34 || cc === 39 || cc === 96 || cc === 40 || cc === 123) break;
            end++;
          }
        } else {
          while (end < lim) {
            const cc = s.charCodeAt(end);
            if (!isWordChar(cc) && cc !== 32 && cc !== 9) break;
            end++;
          }
        }
        st.i = end;
      }
    } else if (c === '$' && (gEnd = rubyGlobalEnd(s, i, st.regex ? st.regex.limit : s.length))) {
      if (!st.regex) {
        if (!frame.hasVal && frame !== root) flushPrevDelim(frame);
        frame.hasVal = true;
        frame.tokens?.push({ kind: 'global', start: i, end: gEnd });
      }
      if (st.regex) saveFrame(st, frame, st.stackTop - 1);
      frame.literalEnd = gEnd;
      if (frame.noQuote) {
        frame.noQuote = false;
        frame.fSig = undefined;
      }
      st.i = gEnd;
    } else if (c === '"' || c === "'" || c === '`') {
      if (st.regex && frame.noQuote) {
        retryAsDivision(st, true);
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
    } else if (c === '%' && (literal = percentLiteral(s, i, frame.literalEnd))) {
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
    } else if (c === '?' && charLiteral(s, i, frame.literalEnd)) {
      const lim = st.regex ? st.regex.limit : s.length;
      const end = s[i + 1] === '\\' ? scanRubyEscape(s, i + 1, lim) : Math.min(i + 2, lim);
      if (!st.regex) frame.tokens?.push({ kind: 'char', start: i, end });
      if (st.regex) saveFrame(st, frame, st.stackTop - 1);
      frame.literalEnd = end;
      st.i = end;
    } else if (c === '#') {
      if (frame === root) {
        if (st.regex) {
          retryAsDivision(st, true);
          continue;
        }
        if (!scopes) return i;
        // Runtime comments can contain secret assignments too. Keep their tokens out of code groups.
        if (!st.comment) scopes.push((root.tokens = []));
        st.comment = true;
        st.i = i + 1;
      } else {
        if (!st.regex) break;
        retryAsDivision(st, true);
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
            const { groupTrail } = st.regex;
            if (groupTrail.length > 0 && (groupTrail[groupTrail.length - 3] > st.stackTop
                || (groupTrail[groupTrail.length - 3] === st.stackTop && groupTrail[groupTrail.length - 2] > frame.group.depth))) {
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
          retryAsDivision(st, true);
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
  if (diag && (st.retrySteps >= st.retryBudget || st.stackTop > 1)) diag.degraded = true;
  for (let sIdx = 1; sIdx < st.stackTop; sIdx++) {
    const f = stack[sIdx];
    if (f.expression && f.hasVal && f.tokens) scopes.push(f.tokens);
  }
  return st.stackTop > 1 ? stack[1].at : st.i;
}

// Normalize [\t\n\r] and URL separators before hiding authority userinfo up to the last @ (before [/?#]) as (hidden)@.
// Shared across addresses, pod notes, option values, and runtime text. Returns [text, tainted].
function scrubAuthority(s) {
  const flat0 = stripUrlCtl(s);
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
  if (!operator) return null;
  if (operator.kind === ':') {
    // A Ruby label has no gap before its colon. Quoted labels follow a call or hash delimiter.
    const prevKind = tokens[i - 1]?.kind;
    if (op !== i + 1 || operator.start !== key.end || (quoted(key) && prevKind !== '{' && prevKind !== '(' && prevKind !== ',')) return null;
  } else if (!ASSIGN_OPS.has(operator.kind)) return null;
  // A value on the next line still belongs to this assignment; quiet() carries it over.
  if (value && !quotedValue(value) && value.kind !== '%' && value.kind !== '[') return null;
  const keyStart = quoted(key) ? key.start + 1 : key.start;
  const keyEnd = quoted(key) ? key.end - 1 : key.end;
  if (keyEnd - keyStart < 3) return null;
  // Judged with its value when that is one text and nothing follows it.
  const whole = value && quoted(value) && !value.interpolated && /^\s*(?:$|[,)}\]#])/.test(line.slice(value.end)) ? line.slice(value.start + 1, value.end - 1) : undefined;
  return secretName(line.slice(keyStart, keyEnd), whole || undefined) ? op + 1 : null;
}

function maskUrlSpan(line, start, end, edits) {
  if (start === undefined || start >= end) return;
  const inner = line.slice(start, end);
  if (inner.includes('@') && SCHEME_SEP.test(stripUrlCtl(inner))) {
    edits.set(start, { end, text: scrubUrl(inner)[0] });
  }
}

// Find a URL whose authority reaches the end of a static span. A leading URL can
// contain spaces in userinfo, as in a literal without interpolation.
function trailingAuthority(text, allowLeading = true) {
  if (!text.includes('/') && !text.includes('\\')) return null;
  if (allowLeading) {
    const compact = stripUrlCtl(text);
    const head = SCHEME_SEP.exec(compact)?.[0];
    if (head && !/[/?#]/.test(compact.slice(head.length))) {
      let start = 0;
      if (compact === text) {
        start = head.length;
      } else {
        for (let n = 0; n < head.length && start < text.length; ) {
          if (text[start] === '\\') {
            if (text[start + 1] === '\\') { start += 2; n += 2; continue; }
            if (text[start + 1] === 'c' && '\t\n\r'.includes(text[start + 2])) { start += 3; n += 3; continue; }
            if (text[start + 1] === 'C' && text[start + 2] === '-' && '\t\n\r'.includes(text[start + 3])) { start += 4; n += 4; continue; }
          }
          if ('\t\n\r'.includes(text[start])) { start++; continue; }
          start++;
          n++;
        }
      }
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
function authorityTails(line, spans, embedded) {
  const tails = [];
  let tail;
  for (let i = spans.length - 1; i > 0; i--) {
    const [start, end] = spans[i];
    const boundary = findAuthorityBoundary(line, start, end, embedded, false);
    if (boundary >= 0) tail = undefined;
    if (!tail) {
      const lim = boundary < 0 ? end : boundary;
      if (lim > start) {
        // Scan only this span, so each character is read once across all spans.
        for (let at = lim - 1; at >= start; at--) {
          if (line.charCodeAt(at) === 64) {
            tail = { span: i, at };
            break;
          }
        }
      }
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
      ? (leadingTails ??= authorityTails(line, spans, false))[i]
      : (embeddedTails ??= authorityTails(line, spans, true))[i]);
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

// Strictly O(N) fail-closed defense-in-depth pass run only when scanRuby hits a retry cap or
// ends with an unclosed literal/interpolation, so secret assignments and URL credentials never leak.
function fallbackQuiet(s) {
  let out = '';
  let last = 0;
  const len = s.length;
  for (let i = 0; i < len; ) {
    const c = s[i];
    const cc = s.charCodeAt(i);
    let keyStart = -1;
    let keyEnd = -1;
    let afterKey = i;
    let isQuotedKey = false;
    if (isWordStart(cc) && (i === 0 || !isWordChar(s.charCodeAt(i - 1)))) {
      let end = i + 1;
      while (end < len && isWordChar(s.charCodeAt(end))) end++;
      keyStart = i;
      keyEnd = end;
      afterKey = end;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      const maxEnd = Math.min(len, i + 128);
      while (j < maxEnd && s[j] !== c && s[j] !== ';' && s[j] !== '=' && s[j] !== '\n') {
        if (s[j] === '\\') j = c === '"' ? scanRubyEscape(s, j, maxEnd) : Math.min(j + 2, maxEnd);
        else j++;
      }
      if (j < maxEnd && s[j] === c) {
        keyStart = i + 1;
        keyEnd = j;
        afterKey = j + 1;
        isQuotedKey = true;
      }
    }
    if (keyStart !== -1 && keyEnd - keyStart >= 3 && secretName(s.slice(keyStart, keyEnd))) {
      let p = afterKey;
      if (s[p] === ']') {
        p++;
        const maxIdxEnd = Math.min(len, p + 256);
        while (p < maxIdxEnd && s[p] === '[') {
          let depth = 1;
          let q = p + 1;
          while (q < maxIdxEnd && depth > 0) {
            if (s[q] === '\\') q += 2;
            else if (s[q] === '[') { depth++; q++; }
            else if (s[q] === ']') { depth--; q++; }
            else q++;
          }
          if (depth !== 0) break;
          p = q;
        }
      }
      let opEnd = -1;
      if (p === afterKey && s[p] === ':' && s[p + 1] !== ':') {
        const prev = i > 0 ? s[i - 1] : '';
        if (!isQuotedKey || prev === '' || ' \t{(,'.includes(prev)) opEnd = p + 1;
      } else {
        let q = p;
        while (q < len && (s[q] === ' ' || s[q] === '\t')) q++;
        if (s[q] === '=' && s[q + 1] === '>') opEnd = q + 2;
        else if (s[q] === '=' && s[q + 1] !== '=' && s[q + 1] !== '~') opEnd = q + 1;
        else if (s[q] === '+' && s[q + 1] === '=') opEnd = q + 2;
        else if ((s[q] === '|' || s[q] === '&') && s[q + 1] === s[q] && s[q + 2] === '=') opEnd = q + 3;
      }
      if (opEnd !== -1) {
        let v = opEnd;
        while (v < len && (s[v] === ' ' || s[v] === '\t')) v++;
        const vc = s[v];
        if (vc === '"' || vc === "'" || vc === '`') {
          let ve = v + 1;
          while (ve < len && s[ve] !== vc) {
            if (s[ve] === '\\') ve = vc !== "'" ? scanRubyEscape(s, ve, len) : Math.min(ve + 2, len);
            else ve++;
          }
          const valEnd = ve < len ? ve + 1 : len;
          if (s.slice(v + 1, ve) !== HIDDEN) {
            out += s.slice(last, v) + mask(vc);
            last = valEnd;
          }
          i = valEnd;
          continue;
        }
        if (vc === '%') {
          const lit = percentLiteral(s, v);
          if (lit) {
            let ve = lit.start + 1;
            let depth = 1;
            while (ve < len && depth > 0) {
              if (s[ve] === lit.close && (!lit.open || depth === 1)) { depth = 0; ve++; break; }
              if (s[ve] === '\\' && lit.close !== '\\') ve = lit.interpolate ? scanRubyEscape(s, ve, len) : Math.min(ve + 2, len);
              else if (lit.open && s[ve] === lit.open) { depth++; ve++; }
              else if (lit.open && s[ve] === lit.close) { depth--; ve++; }
              else ve++;
            }
            out += s.slice(last, v) + mask('"');
            last = ve;
            i = ve;
            continue;
          }
        }
      }
    }
    i = isQuotedKey ? i + 1 : Math.max(i + 1, afterKey);
  }
  const masked = last ? out + s.slice(last) : s;
  if (!masked.includes('@')) return masked;
  const scrubbed = scrubUrlsInText(masked);
  if (!scrubbed.includes('@')) return scrubbed;
  // Single-pass scan over quoted/percent spans for leading-authority URLs (including spaces in userinfo).
  let urlOut = '';
  let urlLast = 0;
  for (let p = 0; p < scrubbed.length; ) {
    const ch = scrubbed[p];
    let bodyStart = -1;
    let close = '';
    let open;
    let interp = false;
    if (ch === '"' || ch === "'" || ch === '`') {
      bodyStart = p + 1;
      close = ch;
      interp = ch !== "'";
    } else if (ch === '%') {
      const lit = percentLiteral(scrubbed, p);
      if (lit) {
        bodyStart = lit.start + 1;
        open = lit.open;
        close = lit.close;
        interp = lit.interpolate;
      }
    }
    if (bodyStart === -1) {
      p++;
      continue;
    }
    let q = bodyStart;
    let depth = 1;
    let sawAt = false;
    while (q < scrubbed.length && depth > 0) {
      const qc = scrubbed[q];
      if (qc === close && (!open || depth === 1)) { depth = 0; break; }
      if (qc === '\\' && close !== '\\') q = interp ? scanRubyEscape(scrubbed, q, scrubbed.length) : Math.min(q + 2, scrubbed.length);
      else if (open && qc === open) { depth++; q++; }
      else if (open && qc === close) { depth--; q++; }
      else {
        if (qc === '@') sawAt = true;
        q++;
      }
    }
    if (sawAt) {
      const chunk = scrubbed.slice(bodyStart, q);
      if (SCHEME_SEP.test(stripUrlCtl(chunk))) {
        const rep = scrubUrl(chunk)[0];
        if (rep !== chunk) {
          urlOut += scrubbed.slice(urlLast, bodyStart) + rep;
          urlLast = q;
        }
      }
    }
    p = q < scrubbed.length ? q + 1 : scrubbed.length;
  }
  return urlLast ? urlOut + scrubbed.slice(urlLast) : scrubbed;
}

// Match secret assignments in each Ruby expression, including interpolations, before generic redaction.
function quiet(line, state) {
  const scopes = [];
  const diag = { degraded: false };
  scanRuby(line, scopes, diag);
  const edits = new Map();
  const cuts = new Set();
  const hasUserinfo = line.includes('@');
  for (const tokens of scopes) {
    pairGroups(tokens);
    const root = tokens === scopes[0];
    let i = 0;
    if (root && state.pending && tokens.length) {
      // A secret assignment ended the previous line; this line starts with its value.
      state.pending = false;
      const value = tokens[0];
      if (value.kind === '[') {
        ({ next: i, depth: state.depth } = maskArray(tokens, 1, 1, edits));
      } else if (quotedValue(value) || value.kind === '%') {
        edits.set(value.start, { end: value.end, text: mask(quotedValue(value) ? value.kind : '"') });
        i = 1;
      }
    }
    if (root && state.depth) ({ next: i, depth: state.depth } = maskArray(tokens, i, state.depth, edits));
    while (i < tokens.length) {
      const at = secretValueAt(line, tokens, i);
      if (at === tokens.length) {
        if (root) state.pending = true;
        break;
      }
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
  let res;
  if (!edits.size && !cuts.size) {
    res = hideCodeText(line);
  } else {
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
    res = out + hideCodeText(chunk + line.slice(start));
  }
  return diag.degraded ? fallbackQuiet(res) : res;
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

const hideValue = (s) => (SCHEME_SEP.test(stripUrlCtl(s)) ? scrubUrl(s)[0] : hideText(s));
const shown = ([k, v]) => (secretName(k, v.text) ? HIDDEN : hideValue(v.text));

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
        out.push([val[0], secretName(key, val[1]) ? HIDDEN : hideValue(val[1])]);
        i = valAt;
        continue;
      }
    }
    out.push(arrays > 0 && 'synw'.includes(cur[0]) ? [cur[0], hideValue(cur[1])] : cur);
  }
  return out;
}

// An address as inline nodes: a link when it is http(s), safe and holds no credentials or control chars; else text,
// credentials hidden.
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
 * `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish is a usage failure,
 * decision 0022), runs nothing, reads no file and fetches nothing. The finished doc goes through maskDoc.
 */
export function fromPodfile(source, limits, options) {
  return maskedImport((text, budget, given) => maskDoc(read(text, budget, given)), source, limits, options);
}

function read(source, limits, { title } = {}) {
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
    if (line !== runtimeEnd + 1) Object.assign(runtimeSecrets, { depth: 0, pending: false });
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
    if ((runtimeSecrets.depth || runtimeSecrets.pending) && lineNo === runtimeEnd + 1 && (!bare || (isComment && !block))) runtimeEnd = lineNo;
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
