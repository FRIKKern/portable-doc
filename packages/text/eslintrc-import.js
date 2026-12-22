// SPDX-License-Identifier: Apache-2.0
// fromEslintrc: a legacy ESLint config (.eslintrc, .eslintrc.json: JSON with comments and trailing commas
// allowed) as a lint rules doc, read as text only: ESLint never runs and no extended config or plugin is loaded.
// Written: the file name as the title; root and parser as facts; Extends and Plugins as lists; Rules as a
// table sorted by rule (the rule as code, a core rule linked to its page, its level as off, warn or error and
// its options as code); each of the Overrides a heading of its files (and a line of its excludedFiles) with
// its own rules table; Environments as a list; Globals as a table of name and readonly or writable; Ignored as
// a list. A config that is code (.eslintrc.js, .cjs) or YAML is refused with a notice, nothing read. All the
// work is drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in
// a last paragraph and the budget notice. Nothing is fetched and no other file is read.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { stringOf } from './number-text.js';
import { safeUrl } from './util.js';

/** The notice for a config this import does not read (code or YAML). */
export const REFUSED = 'eslintrc_refused';
const ROOT_BYTES = 16_384;
const CUT = "The rest of this config was not read: the import's work budget ran out.";
// How deep an option's value is written; deeper parts show as an ellipsis.
const SHOWN_RINGS = 8;
const SEVERITIES = { 0: 'off', 1: 'warn', 2: 'error', off: 'off', warn: 'warn', error: 'error' };
const GLOBALS = { readonly: 'readonly', readable: 'readonly', false: 'readonly', writable: 'writable', writeable: 'writable', true: 'writable', off: 'off' };

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const heading = (level, value) => ({ type: 'heading', level, content: t(value) });
const str = (v) => (typeof v === 'string' ? v : '');
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const strings = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

// JSON with comments and trailing commas as plain JSON, in two linear passes that keep strings and syntax errors as they are.
const uncomment = (src) =>
  src.replace(/("(?:[^"\\\r\n]|\\.)*"?)|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (all, s) =>
    s ?? (all.startsWith('/*') && (all.length < 4 || !all.endsWith('*/')) ? all : ' '),
  );
const dropTrailingCommas = (src) => {
  let prev = '';
  return src.replace(/("(?:[^"\\\r\n]|\\.)*"?)|(,)(?=\s*[}\]])|([^\s",]+|,)/g, (all, s, comma, run) => {
    if (s) {
      prev = '"';
      return s;
    }
    if (comma) {
      const drop = prev !== '' && !'{[,:'.includes(prev);
      prev = ',';
      return drop ? '' : comma;
    }
    prev = run[run.length - 1];
    return run;
  });
};
const decodeKey = (raw) => {
  if (!raw.includes('\\')) return raw;
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return '';
  }
};
const YAML_SIMPLE_ESCAPES = new Set(['0', 'a', 'b', 't', 'n', 'v', 'f', 'r', 'e', ' ', '"', '/', '\\', 'N', '_', 'L', 'P']);
const MAX_IMPLICIT_KEY_CHARS = 1024;
const isSpace = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\n';
const isHex = (c) => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
const isAtLineStart = (src, pos) => pos === 0 || src[pos - 1] === '\n' || src[pos - 1] === '\r';
const isYamlPrintable = (c) =>
  c === 0x09 || c === 0x0a || c === 0x0d || (c >= 0x20 && c <= 0x7e) || c === 0x85 || (c >= 0xa0 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || (c >= 0x10000 && c <= 0x10ffff);
const allYamlPrintable = (src) => {
  for (let i = 0; i < src.length; ) {
    const cp = src.codePointAt(i);
    if (!isYamlPrintable(cp)) return false;
    i += cp > 0xffff ? 2 : 1;
  }
  return true;
};
const validImplicitKey = (src, start, end) => {
  let count = 0;
  for (let k = start; k < end; ) {
    const ch = src[k];
    if (ch === '\n' || ch === '\r') return false;
    count++;
    if (count > MAX_IMPLICIT_KEY_CHARS) return false;
    k += src.codePointAt(k) > 0xffff ? 2 : 1;
  }
  return true;
};
const isDocMarkerAt = (src, pos) =>
  (src.startsWith('---', pos) || src.startsWith('...', pos)) && (pos + 3 >= src.length || isSpace(src[pos + 3]));
const skipEol = (src, i) => (src[i] === '\r' && src[i + 1] === '\n' ? i + 2 : i < src.length && (src[i] === '\r' || src[i] === '\n') ? i + 1 : i);
const isLineEnd = (src, i) => i >= src.length || src[i] === '\r' || src[i] === '\n';
const skipToEol = (src, i) => {
  while (i < src.length && src[i] !== '\r' && src[i] !== '\n') i++;
  return skipEol(src, i);
};
const skipInlineTail = (src, i) => {
  while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++;
  if (src[i] === '#') return skipToEol(src, i);
  if (!isLineEnd(src, i)) return -1;
  return skipEol(src, i);
};
const onlyJsonLexemes = (s) => {
  const isDelim = (c) => c === undefined || isSpace(c) || '{}[]:,'.includes(c);
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (isSpace(ch) || '{}[]:,'.includes(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < s.length && s[i] !== '"') {
        const c = s.charCodeAt(i);
        if (c < 0x20) return false;
        if (c === 0x5c) {
          i++;
          if (i >= s.length) return false;
          const e = s[i];
          if ('"\\/bfnrt'.includes(e)) i++;
          else if (e === 'u') {
            if (i + 4 >= s.length) return false;
            for (let k = 1; k <= 4; k++) if (!isHex(s[i + k])) return false;
            i += 5;
          } else return false;
        } else i++;
      }
      if (i >= s.length) return false;
      i++;
      continue;
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      if (ch === '-') i++;
      if (i >= s.length || s[i] < '0' || s[i] > '9') return false;
      if (s[i] === '0') i++;
      else while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
      if (s[i] === '.') {
        i++;
        if (i >= s.length || s[i] < '0' || s[i] > '9') return false;
        while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
      }
      if (s[i] === 'e' || s[i] === 'E') {
        i++;
        if (s[i] === '+' || s[i] === '-') i++;
        if (i >= s.length || s[i] < '0' || s[i] > '9') return false;
        while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
      }
      if (!isDelim(s[i])) return false;
      continue;
    }
    if (s.startsWith('true', i) && isDelim(s[i + 4])) {
      i += 4;
      continue;
    }
    if (s.startsWith('false', i) && isDelim(s[i + 5])) {
      i += 5;
      continue;
    }
    if (s.startsWith('null', i) && isDelim(s[i + 4])) {
      i += 4;
      continue;
    }
    return false;
  }
  return true;
};
const skipWsAndYamlComments = (src, start) => {
  let i = start;
  let sawComment = false;
  while (i < src.length) {
    while (i < src.length && isSpace(src[i])) i++;
    if (src[i] === '#') {
      sawComment = true;
      while (i < src.length && src[i] !== '\r' && src[i] !== '\n') i++;
    } else break;
  }
  return { next: i, sawComment };
};
const skipTopWsAndYamlComments = (src, start) => {
  let i = start;
  let sawComment = false;
  let atLineStart = isAtLineStart(src, start);
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ') {
      i++;
      continue;
    }
    if (ch === '\t') {
      if (atLineStart) return { invalid: true, next: i, sawComment };
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i = skipEol(src, i);
      atLineStart = true;
      continue;
    }
    if (ch === '#') {
      sawComment = true;
      while (i < src.length && src[i] !== '\r' && src[i] !== '\n') i++;
      atLineStart = false;
      continue;
    }
    break;
  }
  return { invalid: false, next: i, sawComment };
};
const isAnchorChar = (c) =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_' || c === '-';
const isUriChar = (c) =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || "-;/?:@&=+$,_.!~*'()[]".includes(c);
const hexByteAt = (src, j) =>
  j + 2 < src.length && src[j] === '%' && isHex(src[j + 1]) && isHex(src[j + 2]) ? Number.parseInt(src.slice(j + 1, j + 3), 16) : -1;
const scanUri = (src, start, stopAt) => {
  let j = start;
  while (j < src.length) {
    const c = src[j];
    if (stopAt && stopAt.includes(c)) break;
    if (c === '%') {
      const b0 = hexByteAt(src, j);
      if (b0 === -1) return -1;
      if (b0 <= 0x7f) {
        j += 3;
      } else if (b0 >= 0xc2 && b0 <= 0xdf) {
        const b1 = hexByteAt(src, j + 3);
        if (b1 < 0x80 || b1 > 0xbf) return -1;
        j += 6;
      } else if (b0 >= 0xe0 && b0 <= 0xef) {
        const b1 = hexByteAt(src, j + 3);
        const b2 = hexByteAt(src, j + 6);
        if (b1 < 0x80 || b1 > 0xbf || b2 < 0x80 || b2 > 0xbf) return -1;
        if (b0 === 0xe0 && b1 < 0xa0) return -1;
        if (b0 === 0xed && b1 > 0x9f) return -1;
        j += 9;
      } else if (b0 >= 0xf0 && b0 <= 0xf4) {
        const b1 = hexByteAt(src, j + 3);
        const b2 = hexByteAt(src, j + 6);
        const b3 = hexByteAt(src, j + 9);
        if (b1 < 0x80 || b1 > 0xbf || b2 < 0x80 || b2 > 0xbf || b3 < 0x80 || b3 > 0xbf) return -1;
        if (b0 === 0xf0 && b1 < 0x90) return -1;
        if (b0 === 0xf4 && b1 > 0x8f) return -1;
        j += 12;
      } else {
        return -1;
      }
      continue;
    }
    if (!isUriChar(c)) break;
    j++;
  }
  return j;
};
const yamlDocStart = (src) => {
  const fail = (index) => ({ invalid: true, index, sawYaml: false, inlineAfterMarker: false, tagHandles: null });
  const first = skipTopWsAndYamlComments(src, 0);
  if (first.invalid) return fail(first.next);
  let i = first.next;
  let sawComment = first.sawComment;
  let sawYamlDir = false;
  let sawAnyDir = false;
  let sawMarker = false;
  let inlineAfterMarker = false;
  const declaredHandles = new Set();
  const tagHandles = new Set(['!', '!!']);
  while (i < src.length && src[i] === '%') {
    if (!isAtLineStart(src, i)) return fail(i);
    let j = i;
    if (src.startsWith('%YAML', j) && (j + 5 < src.length && (src[j + 5] === ' ' || src[j + 5] === '\t'))) {
      if (sawYamlDir) return fail(i);
      j += 5;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
      if (!src.startsWith('1.1', j)) return fail(i);
      j += 3;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
      if (src[j] === '#') while (j < src.length && src[j] !== '\r' && src[j] !== '\n') j++;
      if (j >= src.length || (src[j] !== '\r' && src[j] !== '\n')) return fail(i);
      j = skipEol(src, j);
      sawYamlDir = true;
      sawAnyDir = true;
    } else if (src.startsWith('%TAG', j) && (j + 4 < src.length && (src[j + 4] === ' ' || src[j + 4] === '\t'))) {
      j += 4;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
      if (src[j] !== '!') return fail(i);
      const hStart = j;
      j++;
      if (src[j] === '!') {
        j++;
      } else if (j < src.length && !isSpace(src[j])) {
        const wStart = j;
        while (j < src.length && isAnchorChar(src[j])) j++;
        if (j === wStart || src[j] !== '!') return fail(i);
        j++;
      }
      const handle = src.slice(hStart, j);
      if (declaredHandles.has(handle)) return fail(i);
      let spaces = 0;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) {
        j++;
        spaces++;
      }
      if (!spaces) return fail(i);
      const pEnd = scanUri(src, j, '');
      if (pEnd === -1 || pEnd === j) return fail(i);
      j = pEnd;
      while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
      if (src[j] === '#') while (j < src.length && src[j] !== '\r' && src[j] !== '\n') j++;
      if (j >= src.length || (src[j] !== '\r' && src[j] !== '\n')) return fail(i);
      j = skipEol(src, j);
      declaredHandles.add(handle);
      tagHandles.add(handle);
      sawAnyDir = true;
    } else {
      return fail(i);
    }
    const after = skipTopWsAndYamlComments(src, j);
    if (after.invalid) return fail(after.next);
    i = after.next;
    sawComment = sawComment || after.sawComment;
  }
  if (src.startsWith('---', i) && (i + 3 >= src.length || isSpace(src[i + 3]))) {
    if (!isAtLineStart(src, i)) return fail(i);
    sawMarker = true;
    let j = i + 3;
    while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
    if (isLineEnd(src, j) || src[j] === '#') {
      if (src[j] === '#') sawComment = true;
      const after = skipTopWsAndYamlComments(src, skipToEol(src, j));
      if (after.invalid) return fail(after.next);
      i = after.next;
      sawComment = sawComment || after.sawComment;
    } else {
      i = j;
      inlineAfterMarker = true;
    }
  } else if (sawAnyDir) {
    return fail(i);
  }
  return { invalid: false, index: i, sawYaml: sawComment || sawMarker || sawAnyDir, inlineAfterMarker, tagHandles };
};
const readAnchorOrAlias = (src, start) => {
  let j = start + 1;
  while (j < src.length && isAnchorChar(src[j])) j++;
  if (j === start + 1) return null;
  if (j < src.length && !isSpace(src[j]) && !'?,:]}'.includes(src[j])) return null;
  return { next: j, name: src.slice(start + 1, j) };
};
const readTag = (src, start, inFlow, tagHandles) => {
  let j = start + 1;
  if (src[j] === '<') {
    const uStart = j + 1;
    const uEnd = scanUri(src, uStart, '>');
    if (uEnd === -1 || uEnd === uStart || src[uEnd] !== '>') return -1;
    j = uEnd + 1;
    if (j < src.length && !isSpace(src[j]) && (!inFlow || !'{}[],'.includes(src[j]))) return -1;
    return j;
  }
  if (j >= src.length || isSpace(src[j]) || (inFlow && '{}[]'.includes(src[j]))) return j;
  if (src[j] === '!') {
    const sStart = j + 1;
    const sEnd = scanUri(src, sStart, inFlow ? '{}[]' : '');
    if (sEnd === -1 || sEnd === sStart) return -1;
    if (sEnd < src.length && !isSpace(src[sEnd]) && (!inFlow || !'{}[]'.includes(src[sEnd]))) return -1;
    return sEnd;
  }
  let k = j;
  while (k < src.length && isAnchorChar(src[k])) k++;
  if (k > j && src[k] === '!') {
    const handle = src.slice(start, k + 1);
    if (!tagHandles || !tagHandles.has(handle)) return -1;
    const sStart = k + 1;
    const sEnd = scanUri(src, sStart, inFlow ? '{}[]' : '');
    if (sEnd === -1 || sEnd === sStart) return -1;
    if (sEnd < src.length && !isSpace(src[sEnd]) && (!inFlow || !'{}[]'.includes(src[sEnd]))) return -1;
    return sEnd;
  }
  const sEnd = scanUri(src, j, inFlow ? '{}[]' : '');
  if (sEnd === -1 || sEnd === j) return -1;
  if (sEnd < src.length && !isSpace(src[sEnd]) && (!inFlow || !'{}[]'.includes(src[sEnd]))) return -1;
  return sEnd;
};
const readNodeProps = (src, start, inFlow, anchors, tagHandles) => {
  let i = start;
  let hasAnchor = false;
  let hasTag = false;
  let sawComment = false;
  while (i < src.length && (src[i] === '&' || src[i] === '!')) {
    if (src[i] === '&') {
      if (hasAnchor) return null;
      hasAnchor = true;
      const a = readAnchorOrAlias(src, i);
      if (!a) return null;
      if (anchors) anchors.add(a.name);
      i = a.next;
    } else {
      if (hasTag) return null;
      hasTag = true;
      const end = readTag(src, i, inFlow, tagHandles);
      if (end === -1) return null;
      i = end;
    }
    if (inFlow) {
      const ws = skipWsAndYamlComments(src, i);
      if (ws.sawComment) sawComment = true;
      i = ws.next;
    } else {
      while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++;
    }
  }
  return { next: i, hasProp: hasAnchor || hasTag, hasAnchor, hasTag, sawComment };
};
const readDoubleQuoted = (src, start) => {
  let i = start + 1;
  let yamlEsc = false;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"') return { next: i + 1, yamlEsc };
    if (ch === '\r' || ch === '\n') {
      yamlEsc = true;
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      if (isDocMarkerAt(src, i)) return null;
      continue;
    }
    if (ch === '\\') {
      i++;
      if (i >= src.length) return null;
      const esc = src[i];
      if (esc === '\r' || esc === '\n') {
        yamlEsc = true;
        i += esc === '\r' && src[i + 1] === '\n' ? 2 : 1;
        if (isDocMarkerAt(src, i)) return null;
      } else if (YAML_SIMPLE_ESCAPES.has(esc)) {
        if (!'"\\/bfnrt'.includes(esc)) yamlEsc = true;
        i++;
      } else if (esc === 'x' || esc === 'u' || esc === 'U') {
        const len = esc === 'x' ? 2 : esc === 'u' ? 4 : 8;
        if (esc !== 'u') yamlEsc = true;
        if (i + len >= src.length) return null;
        for (let k = 1; k <= len; k++) if (!isHex(src[i + k])) return null;
        const cp = Number.parseInt(src.slice(i + 1, i + 1 + len), 16);
        if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
        i += len + 1;
      } else return null;
      continue;
    }
    const cp = src.codePointAt(i);
    if (!isYamlPrintable(cp)) return null;
    i += cp > 0xffff ? 2 : 1;
  }
  return null;
};
const readSingleQuoted = (src, start) => {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "'") {
      if (src[i + 1] === "'") {
        i += 2;
        continue;
      }
      return i + 1;
    }
    if (ch === '\r' || ch === '\n') {
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
      if (isDocMarkerAt(src, i)) return -1;
      continue;
    }
    const cp = src.codePointAt(i);
    if (!isYamlPrintable(cp)) return -1;
    i += cp > 0xffff ? 2 : 1;
  }
  return -1;
};
const readPlainScalar = (src, start) => {
  const first = src[start];
  if ('{},[]:"\'#|>%`@&*!'.includes(first)) return null;
  if ((first === '-' || first === '?') && (start + 1 >= src.length || isSpace(src[start + 1]) || '{},[]'.includes(src[start + 1]))) return null;
  let i = start;
  let end = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === ',') break;
    if (ch === ':') {
      if (i + 1 < src.length && !isSpace(src[i + 1])) return null;
      break;
    }
    if (ch === '#' && i > start && isSpace(src[i - 1])) break;
    if (isSpace(ch)) {
      let j = i;
      while (j < src.length && isSpace(src[j])) {
        if (src[j] === '\r' || src[j] === '\n') {
          j += src[j] === '\r' && src[j + 1] === '\n' ? 2 : 1;
          if (isDocMarkerAt(src, j)) return { next: end, isJsonPrimitive: false };
        } else j++;
      }
      if (j >= src.length || '{},[]#'.includes(src[j]) || (src[j] === ':' && (j + 1 >= src.length || isSpace(src[j + 1])))) break;
      i = j;
      continue;
    }
    const cp = src.codePointAt(i);
    if (!isYamlPrintable(cp)) return null;
    i += cp > 0xffff ? 2 : 1;
    end = i;
  }
  if (end === start) return null;
  const token = src.slice(start, end);
  const isJsonPrimitive = token === 'true' || token === 'false' || token === 'null' || /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token);
  return { next: end, isJsonPrimitive };
};
// Strict, iterative, bounded-depth O(N) YAML flow recognizer (Psych 3.1.0 parity) for `{...}` mappings and `[...]` sequences:
// enforces exact state transitions (including omitted mapping values with or without `:`, single-pair sequence entries, node properties/aliases,
// and <=1024-char single-line implicit keys), validates printable chars across the full input and double/single-quoted escapes.
const scanFlowCollection = (src, start, anchors = new Set(), tagHandles = new Set(['!', '!!'])) => {
  const open = src[start];
  if (open !== '{' && open !== '[') return null;
  const makeFrame = (ch) => ({ kind: ch === '{' ? 'map' : 'seq', expect: ch === '{' ? 'keyOrEnd' : 'itemOrEnd', pairable: false, explicitKey: false, keyStart: 0, keyKind: '' });
  const stack = [makeFrame(open)];
  let yamlFeature = false;
  let i = start + 1;
  const readProps = () => {
    const ch = src[i];
    if (ch !== '&' && ch !== '!') return { hasProp: false };
    const props = readNodeProps(src, i, true, anchors, tagHandles);
    if (!props) return null;
    yamlFeature = true;
    i = props.next;
    return props;
  };
  const readScalar = () => {
    const ch = src[i];
    if (ch === '"') {
      const dq = readDoubleQuoted(src, i);
      if (!dq) return null;
      if (dq.yamlEsc) yamlFeature = true;
      i = dq.next;
      return 'quoted';
    }
    if (ch === "'") {
      const next = readSingleQuoted(src, i);
      if (next === -1) return null;
      yamlFeature = true;
      i = next;
      return 'quoted';
    }
    const ps = readPlainScalar(src, i);
    if (!ps) return null;
    i = ps.next;
    if (!ps.isJsonPrimitive) yamlFeature = true;
    return 'plain';
  };
  const readAlias = () => {
    const a = readAnchorOrAlias(src, i);
    if (!a || !anchors.has(a.name)) return false;
    yamlFeature = true;
    i = a.next;
    return true;
  };
  while (stack.length > 0) {
    const ws = skipWsAndYamlComments(src, i);
    if (ws.sawComment) yamlFeature = true;
    i = ws.next;
    if (i >= src.length) return null;
    const frame = stack[stack.length - 1];
    let ch = src[i];
    if (frame.kind === 'map') {
      if (frame.expect === 'keyOrEnd') {
        if (ch === '}') {
          stack.pop();
          i++;
          continue;
        }
        frame.explicitKey = false;
        if (ch === '?' && (i + 1 >= src.length || isSpace(src[i + 1]) || '{}[],'.includes(src[i + 1]))) {
          yamlFeature = true;
          frame.explicitKey = true;
          i++;
          const kw = skipWsAndYamlComments(src, i);
          if (kw.sawComment) yamlFeature = true;
          i = kw.next;
          if (i >= src.length) return null;
          ch = src[i];
          if (ch === ':' || ch === ',' || ch === '}') {
            frame.keyKind = 'quoted';
            frame.expect = 'colon';
            continue;
          }
        }
        frame.keyStart = i;
        const props = readProps();
        if (!props) return null;
        if (i >= src.length) return null;
        ch = src[i];
        if (props.hasProp && (ch === ':' || ch === ',' || ch === '}')) {
          frame.keyKind = 'quoted';
          frame.expect = 'colon';
          continue;
        }
        if (ch === '{' || ch === '[') {
          if (stack.length >= MAX_VALUE_DEPTH) return null;
          yamlFeature = true;
          frame.keyKind = 'quoted';
          frame.expect = 'colon';
          stack.push(makeFrame(ch));
          i++;
          continue;
        }
        if (!props.hasProp && ch === '*') {
          if (!readAlias()) return null;
          frame.keyKind = 'quoted';
          frame.expect = 'colon';
          continue;
        }
        const kind = readScalar();
        if (!kind) return null;
        if (kind === 'plain') yamlFeature = true;
        frame.keyKind = kind;
        frame.expect = 'colon';
        continue;
      }
      if (frame.expect === 'colon') {
        if (ch === ',') {
          yamlFeature = true;
          i++;
          frame.expect = 'keyOrEnd';
          frame.explicitKey = false;
          continue;
        }
        if (ch === '}') {
          yamlFeature = true;
          stack.pop();
          i++;
          continue;
        }
        if (ch !== ':' || (!frame.explicitKey && !validImplicitKey(src, frame.keyStart, i))) return null;
        if (frame.keyKind !== 'quoted' && i + 1 < src.length && !isSpace(src[i + 1])) return null;
        i++;
        frame.expect = 'val';
        frame.explicitKey = false;
        continue;
      }
      if (frame.expect === 'commaOrEnd') {
        if (ch === '}') {
          stack.pop();
          i++;
          continue;
        }
        if (ch === ',') {
          i++;
          frame.expect = 'keyOrEnd';
          continue;
        }
        return null;
      }
      // frame.expect === 'val' (value or YAML omitted value before `,` / `}`)
      const props = readProps();
      if (!props) return null;
      if (i >= src.length) return null;
      ch = src[i];
      if (ch === ',') {
        yamlFeature = true;
        i++;
        frame.expect = 'keyOrEnd';
        continue;
      }
      if (ch === '}') {
        yamlFeature = true;
        stack.pop();
        i++;
        continue;
      }
      if (ch === '{' || ch === '[') {
        if (stack.length >= MAX_VALUE_DEPTH) return null;
        frame.expect = 'commaOrEnd';
        stack.push(makeFrame(ch));
        i++;
        continue;
      }
      if (!props.hasProp && ch === '*') {
        if (!readAlias()) return null;
        frame.expect = 'commaOrEnd';
        continue;
      }
      if (!readScalar()) return null;
      frame.expect = 'commaOrEnd';
      continue;
    }
    // frame.kind === 'seq'
    if (frame.expect === 'itemOrEnd') {
      if (ch === ']') {
        stack.pop();
        i++;
        continue;
      }
      frame.explicitKey = false;
      if (ch === '?' && (i + 1 >= src.length || isSpace(src[i + 1]) || '{}[],'.includes(src[i + 1]))) {
        yamlFeature = true;
        frame.explicitKey = true;
        i++;
        const kw = skipWsAndYamlComments(src, i);
        if (kw.sawComment) yamlFeature = true;
        i = kw.next;
        if (i >= src.length) return null;
        ch = src[i];
        if (ch === ':' || ch === ',' || ch === ']') {
          frame.keyKind = 'quoted';
          frame.expect = 'commaOrEnd';
          frame.pairable = true;
          continue;
        }
      }
      frame.keyStart = i;
      const props = readProps();
      if (!props) return null;
      if (i >= src.length) return null;
      ch = src[i];
      if (props.hasProp && (ch === ',' || ch === ']' || ch === ':')) {
        frame.keyKind = 'quoted';
        frame.expect = 'commaOrEnd';
        frame.pairable = true;
        continue;
      }
      if (ch === '{' || ch === '[') {
        if (stack.length >= MAX_VALUE_DEPTH) return null;
        frame.keyKind = 'quoted';
        frame.expect = 'commaOrEnd';
        frame.pairable = true;
        stack.push(makeFrame(ch));
        i++;
        continue;
      }
      if (!props.hasProp && ch === '*') {
        if (!readAlias()) return null;
        frame.keyKind = 'quoted';
        frame.expect = 'commaOrEnd';
        frame.pairable = true;
        continue;
      }
      const kind = readScalar();
      if (!kind) return null;
      frame.keyKind = kind;
      frame.expect = 'commaOrEnd';
      frame.pairable = true;
      continue;
    }
    if (frame.expect === 'pairVal') {
      const props = readProps();
      if (!props) return null;
      if (i >= src.length) return null;
      ch = src[i];
      if (ch === ',') {
        yamlFeature = true;
        i++;
        frame.expect = 'itemOrEnd';
        frame.pairable = false;
        continue;
      }
      if (ch === ']') {
        yamlFeature = true;
        stack.pop();
        i++;
        continue;
      }
      if (ch === '{' || ch === '[') {
        if (stack.length >= MAX_VALUE_DEPTH) return null;
        frame.expect = 'commaOrEnd';
        frame.pairable = false;
        stack.push(makeFrame(ch));
        i++;
        continue;
      }
      if (!props.hasProp && ch === '*') {
        if (!readAlias()) return null;
        frame.expect = 'commaOrEnd';
        frame.pairable = false;
        continue;
      }
      if (!readScalar()) return null;
      frame.expect = 'commaOrEnd';
      frame.pairable = false;
      continue;
    }
    // frame.expect === 'commaOrEnd'
    if (ch === ':' && frame.pairable) {
      if (!frame.explicitKey && !validImplicitKey(src, frame.keyStart, i)) return null;
      if (frame.keyKind !== 'quoted' && i + 1 < src.length && !isSpace(src[i + 1])) return null;
      yamlFeature = true;
      i++;
      frame.expect = 'pairVal';
      frame.pairable = false;
      frame.explicitKey = false;
      continue;
    }
    if (ch === ']') {
      stack.pop();
      i++;
      continue;
    }
    if (ch === ',') {
      i++;
      frame.expect = 'itemOrEnd';
      frame.pairable = false;
      frame.explicitKey = false;
      continue;
    }
    return null;
  }
  return { next: i, yamlFeature };
};
const skipYamlDocEnd = (src, start) => {
  const tail = skipTopWsAndYamlComments(src, start);
  if (tail.invalid) return { invalid: true, end: tail.next, sawYaml: false };
  let sawYaml = tail.sawComment;
  let end = tail.next;
  if (src.startsWith('...', end) && (end + 3 >= src.length || isSpace(src[end + 3]))) {
    if (!isAtLineStart(src, end)) return { invalid: true, end, sawYaml: false };
    sawYaml = true;
    const after = skipTopWsAndYamlComments(src, end + 3);
    if (after.invalid) return { invalid: true, end: after.next, sawYaml: false };
    end = after.next;
  }
  return { invalid: false, end, sawYaml };
};
const isYamlFlow = (src, startDoc = yamlDocStart(src), anchors = new Set()) => {
  if (startDoc.invalid) return false;
  const flow = scanFlowCollection(src, startDoc.index, anchors, startDoc.tagHandles);
  if (!flow) return false;
  const done = skipYamlDocEnd(src, flow.next);
  if (done.invalid) return false;
  return done.end === src.length && (startDoc.sawYaml || flow.yamlFeature || done.sawYaml);
};
const parseBlockScalarHeader = (src, i) => {
  let j = i + 1;
  let explicit = 0;
  let sawChomp = false;
  while (j < src.length) {
    const c = src[j];
    if ((c === '+' || c === '-') && !sawChomp) {
      sawChomp = true;
      j++;
    } else if (c >= '1' && c <= '9' && !explicit) {
      explicit = c.charCodeAt(0) - 48;
      j++;
    } else break;
  }
  const next = skipInlineTail(src, j);
  return next === -1 ? null : { next, explicit };
};
const skipBlockValue = (src, i, parentIndent, anchors, tagHandles) => {
  while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++;
  const props = readNodeProps(src, i, false, anchors, tagHandles);
  if (!props) return null;
  i = props.next;
  if (isLineEnd(src, i) || src[i] === '#') return { next: skipToEol(src, i), kind: 'empty', blockParent: -1, blockExplicit: 0, sawComment: src[i] === '#' };
  const ch = src[i];
  if (ch === '"') {
    const dq = readDoubleQuoted(src, i);
    if (!dq) return null;
    const next = skipInlineTail(src, dq.next);
    return next === -1 ? null : { next, kind: 'closed', blockParent: -1, blockExplicit: 0, sawComment: false };
  }
  if (ch === "'") {
    const sqEnd = readSingleQuoted(src, i);
    if (sqEnd === -1) return null;
    const next = skipInlineTail(src, sqEnd);
    return next === -1 ? null : { next, kind: 'closed', blockParent: -1, blockExplicit: 0, sawComment: false };
  }
  if (ch === '{' || ch === '[') {
    const flow = scanFlowCollection(src, i, anchors, tagHandles);
    if (!flow) return null;
    const next = skipInlineTail(src, flow.next);
    return next === -1 ? null : { next, kind: 'closed', blockParent: -1, blockExplicit: 0, sawComment: false };
  }
  if (ch === '|' || ch === '>') {
    const hdr = parseBlockScalarHeader(src, i);
    if (!hdr) return null;
    return { next: hdr.next, kind: 'blockScalar', blockParent: parentIndent, blockExplicit: hdr.explicit, sawComment: false };
  }
  if (ch === '*') {
    if (props.hasProp) return null;
    const a = readAnchorOrAlias(src, i);
    if (!a || !anchors.has(a.name)) return null;
    const next = skipInlineTail(src, a.next);
    return next === -1 ? null : { next, kind: 'closed', blockParent: -1, blockExplicit: 0, sawComment: false };
  }
  if ((ch === '-' || ch === '?' || ch === ':') && (i + 1 >= src.length || isSpace(src[i + 1]))) return null;
  if (ch === '@' || ch === '`' || ch === '%') return null;
  let j = i;
  let sawComment = false;
  while (!isLineEnd(src, j)) {
    if (src[j] === '#' && j > i && (src[j - 1] === ' ' || src[j - 1] === '\t')) {
      sawComment = true;
      break;
    }
    if (src[j] === ':' && (j + 1 >= src.length || isSpace(src[j + 1]))) return null;
    j++;
  }
  return { next: skipToEol(src, j), kind: 'plain', blockParent: -1, blockExplicit: 0, sawComment };
};
const findBlockKey = (src, start, anchors, tagHandles) => {
  let i = start;
  let hasProp = false;
  if (src[i] === '&' || src[i] === '!') {
    const props = readNodeProps(src, i, false, anchors, tagHandles);
    if (!props) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
    hasProp = props.hasProp;
    i = props.next;
    if (src[i] === ':' && (i + 1 >= src.length || isSpace(src[i + 1]))) {
      if (!validImplicitKey(src, start, i)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: i, quotedEnd: -1 };
    }
  }
  const ch = src[i];
  if (ch === '*') {
    if (hasProp) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
    const a = readAnchorOrAlias(src, i);
    if (!a || !anchors.has(a.name)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
    let k = a.next;
    while (k < src.length && (src[k] === ' ' || src[k] === '\t')) k++;
    if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) {
      if (!validImplicitKey(src, start, k)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: k, quotedEnd: -1 };
    }
    return { error: false, isKey: false, colonPos: -1, quotedEnd: a.next };
  }
  if (ch === '"' || ch === "'") {
    const qEnd = ch === '"' ? readDoubleQuoted(src, i)?.next : readSingleQuoted(src, i);
    if (!qEnd || qEnd === -1) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
    let k = qEnd;
    while (k < src.length && (src[k] === ' ' || src[k] === '\t')) k++;
    if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) {
      if (!validImplicitKey(src, start, k)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: k, quotedEnd: -1 };
    }
    return { error: false, isKey: false, colonPos: -1, quotedEnd: qEnd };
  }
  if (ch === '[' || ch === '{') {
    const flow = scanFlowCollection(src, i, anchors, tagHandles);
    if (!flow) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
    let k = flow.next;
    while (k < src.length && (src[k] === ' ' || src[k] === '\t')) k++;
    if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) {
      if (!validImplicitKey(src, start, k)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: k, quotedEnd: -1 };
    }
    return { error: false, isKey: false, colonPos: -1, quotedEnd: flow.next };
  }
  if ('{},[]|>#@`%&*!?'.includes(ch)) return { error: false, isKey: false, colonPos: -1, quotedEnd: -1 };
  let k = i;
  while (!isLineEnd(src, k)) {
    if (src[k] === '#' && k > i && (src[k - 1] === ' ' || src[k - 1] === '\t')) break;
    if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) {
      if (k === i || !validImplicitKey(src, start, k)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: k, quotedEnd: -1 };
    }
    k++;
  }
  return { error: false, isKey: false, colonPos: -1, quotedEnd: -1 };
};
const skipBlockScalarBody = (src, start, parentIndent, explicit) => {
  let i = start;
  let contentIndent = explicit ? Math.max(0, parentIndent) + explicit : -1;
  let maxBlank = 0;
  while (i < src.length) {
    const lineBegin = i;
    let indent = 0;
    while (i < src.length && src[i] === ' ') {
      i++;
      indent++;
    }
    if (contentIndent >= 0) {
      if (indent >= contentIndent) {
        i = skipToEol(src, i);
        continue;
      }
      if (isLineEnd(src, i)) {
        i = skipEol(src, i);
        continue;
      }
      if (src[i] === '\t') return -1;
      if (src[i] === '#') return lineBegin;
      if (indent > parentIndent) return -1;
      return lineBegin;
    }
    if (isLineEnd(src, i)) {
      if (indent > maxBlank) maxBlank = indent;
      i = skipEol(src, i);
      continue;
    }
    if (src[i] === '\t') return -1;
    if (indent > parentIndent) {
      if (indent < maxBlank) return -1;
      contentIndent = indent;
      i = skipToEol(src, i);
      continue;
    }
    return lineBegin;
  }
  return i;
};
// Iterative, linear-time block YAML recognizer (Psych 3.1.0 parity) for mapping-rooted YAML configs:
// validates indentation, tab rules, node properties/aliases, explicit ?/: block keys, quoted/flow/block-scalar values, and requires at least one valid block mapping key.
const isYamlBlock = (src, startDoc = yamlDocStart(src), anchors = new Set()) => {
  if (startDoc.invalid) return false;
  const tagHandles = startDoc.tagHandles;
  let i = startDoc.index;
  if (i >= src.length) return false;
  if (src[i] === '/' && (src[i + 1] === '*' || src[i + 1] === '/')) return false;
  let lineStart = i;
  while (lineStart > 0 && src[lineStart - 1] !== '\n' && src[lineStart - 1] !== '\r') lineStart--;
  for (let k = lineStart; k < i; k++) if (src[k] !== ' ') return false;
  i = lineStart;
  const indents = [];
  const pushIndent = (indent, kind, expectExplicitVal = false) => {
    if (indents.length >= MAX_VALUE_DEPTH) return false;
    indents.push({ indent, kind, expectExplicitVal });
    return true;
  };
  let sawKey = false;
  let prevKind = '';
  let prevIndent = -1;
  while (i < src.length) {
    const lineBegin = i;
    let indent = 0;
    while (i < src.length && src[i] === ' ') {
      i++;
      indent++;
    }
    if (isLineEnd(src, i)) {
      i = skipEol(src, i);
      continue;
    }
    if (src[i] === '\t') return false;
    if (src[i] === '#') {
      if (prevKind === 'plain') prevKind = 'closed';
      i = skipToEol(src, i);
      continue;
    }
    if (indent === 0 && isAtLineStart(src, lineBegin) && src.startsWith('...', i) && (i + 3 >= src.length || isSpace(src[i + 3]))) {
      const done = skipTopWsAndYamlComments(src, i + 3);
      return !done.invalid && done.next === src.length && sawKey;
    }
    const isIndicator = (pos, sym) => src[pos] === sym && (pos + 1 >= src.length || isSpace(src[pos + 1]));
    const isSeqItem = isIndicator(i, '-');
    const isExpKey = isIndicator(i, '?');
    const isExpVal = isIndicator(i, ':');
    let top = indents.length ? indents[indents.length - 1] : null;
    if (!top) {
      if (!pushIndent(indent, isSeqItem ? 'seq' : 'map', false)) return false;
      top = indents[indents.length - 1];
    } else if (indent > top.indent) {
      if (prevKind === 'plain') {
        let j = i;
        let lineComment = false;
        while (!isLineEnd(src, j)) {
          if (src[j] === '#' && j > i && (src[j - 1] === ' ' || src[j - 1] === '\t')) {
            lineComment = true;
            break;
          }
          if (src[j] === ':' && (j + 1 >= src.length || isSpace(src[j + 1]))) return false;
          j++;
        }
        i = skipToEol(src, j);
        if (lineComment) prevKind = 'closed';
        continue;
      }
      if (prevKind !== 'empty') return false;
    } else {
      while (indents.length > 0 && indents[indents.length - 1].indent > indent) indents.pop();
      top = indents[indents.length - 1];
      if (!top || top.indent !== indent) return false;
      if (isSeqItem) {
        if (top.kind === 'map') {
          if (prevKind !== 'empty') return false;
          if (!pushIndent(indent, 'seq', false)) return false;
          top = indents[indents.length - 1];
        }
      } else if (top.kind === 'seq') {
        indents.pop();
        top = indents[indents.length - 1];
        if (!top || top.indent !== indent || top.kind !== 'map') return false;
      }
    }
    const applyVal = (val, ownerIndent) => {
      if (!val) return false;
      if (val.kind === 'blockScalar') {
        const next = skipBlockScalarBody(src, val.next, val.blockParent, val.blockExplicit);
        if (next === -1) return false;
        i = next;
        prevKind = 'closed';
        prevIndent = ownerIndent;
        return true;
      }
      i = val.next;
      prevKind = val.kind === 'plain' && val.sawComment ? 'closed' : val.kind;
      prevIndent = ownerIndent;
      return true;
    };
    if (isSeqItem || isExpKey || isExpVal) {
      if (isExpVal) {
        if (indent !== top.indent || top.kind !== 'map' || !top.expectExplicitVal) return false;
        top.expectExplicitVal = false;
      } else if (isExpKey) {
        if (top.indent < indent) {
          if (!pushIndent(indent, 'map', true)) return false;
          top = indents[indents.length - 1];
        } else {
          if (top.kind !== 'map') return false;
          top.expectExplicitVal = true;
        }
        sawKey = true;
      } else if (top.indent < indent) {
        if (!pushIndent(indent, 'seq', false)) return false;
        top = indents[indents.length - 1];
      }
      let col = indent;
      let handled = false;
      while (true) {
        const indCol = col;
        i++;
        col++;
        while (i < src.length && src[i] === ' ') {
          i++;
          col++;
        }
        if (src[i] === '\t') return false;
        if (isLineEnd(src, i) || src[i] === '#') {
          i = skipToEol(src, i);
          prevKind = 'empty';
          prevIndent = indCol;
          handled = true;
          break;
        }
        if (isIndicator(i, '-')) {
          if (!pushIndent(col, 'seq', false)) return false;
          continue;
        }
        if (isIndicator(i, '?')) {
          if (!pushIndent(col, 'map', true)) return false;
          sawKey = true;
          continue;
        }
        const key = findBlockKey(src, i, anchors, tagHandles);
        if (key.error) return false;
        if (key.isKey) {
          if (!pushIndent(col, 'map', false)) return false;
          sawKey = true;
          if (!applyVal(skipBlockValue(src, key.colonPos + 1, col, anchors, tagHandles), col)) return false;
          handled = true;
          break;
        }
        if (key.quotedEnd !== -1) {
          const next = skipInlineTail(src, key.quotedEnd);
          if (next === -1) return false;
          i = next;
          prevKind = 'closed';
          prevIndent = indCol;
          handled = true;
          break;
        }
        if (!applyVal(skipBlockValue(src, i, indCol, anchors, tagHandles), indCol)) return false;
        handled = true;
        break;
      }
      if (!handled) return false;
      continue;
    }
    if (indent > top.indent && (src[i] === '|' || src[i] === '>')) {
      if (!applyVal(skipBlockValue(src, i, prevIndent, anchors, tagHandles), prevIndent)) return false;
      continue;
    }
    const key = findBlockKey(src, i, anchors, tagHandles);
    if (key.error) return false;
    if (key.isKey) {
      if (indent > top.indent) {
        if (!pushIndent(indent, 'map', false)) return false;
      } else {
        top.expectExplicitVal = false;
      }
      sawKey = true;
      if (!applyVal(skipBlockValue(src, key.colonPos + 1, indent, anchors, tagHandles), indent)) return false;
      continue;
    }
    if (indent > top.indent && prevKind === 'empty') {
      if (key.quotedEnd !== -1) {
        const next = skipInlineTail(src, key.quotedEnd);
        if (next === -1) return false;
        i = next;
        prevKind = 'closed';
        continue;
      }
      if (!applyVal(skipBlockValue(src, i, prevIndent, anchors, tagHandles), prevIndent)) return false;
      continue;
    }
    return false;
  }
  return sawKey;
};
const isYamlDoc = (src) => {
  const startDoc = yamlDocStart(src);
  if (startDoc.invalid || startDoc.index >= src.length) return false;
  const anchors = new Set();
  const tagHandles = startDoc.tagHandles;
  let i = startDoc.index;
  let sawYaml = startDoc.sawYaml;
  let inlineAfterMarker = startDoc.inlineAfterMarker;
  let hasRootAnchor = false;
  let hasRootTag = false;
  while (i < src.length && (src[i] === '&' || src[i] === '!')) {
    const lineStartPos = i;
    const lineAnchors = new Set();
    const props = readNodeProps(src, i, false, lineAnchors, tagHandles);
    if (!props) return false;
    const j = props.next;
    const dupRoot = (props.hasAnchor && hasRootAnchor) || (props.hasTag && hasRootTag);
    if (isLineEnd(src, j) || src[j] === '#') {
      if (dupRoot) return false;
      for (const a of lineAnchors) anchors.add(a);
      hasRootAnchor = hasRootAnchor || props.hasAnchor;
      hasRootTag = hasRootTag || props.hasTag;
      sawYaml = true;
      inlineAfterMarker = false;
      const after = skipTopWsAndYamlComments(src, skipToEol(src, j));
      if (after.invalid || after.next >= src.length) return false;
      i = after.next;
      continue;
    }
    const nextCh = src[j];
    if (inlineAfterMarker || nextCh === '|' || nextCh === '>') {
      if (dupRoot) return false;
      for (const a of lineAnchors) anchors.add(a);
      sawYaml = true;
      i = j;
      break;
    }
    if (nextCh === '{' || nextCh === '[') {
      if (!dupRoot) {
        const flowAnchors = new Set([...anchors, ...lineAnchors]);
        if (isYamlFlow(src, { invalid: false, index: j, sawYaml: true, inlineAfterMarker: false, tagHandles }, flowAnchors)) return true;
      }
      i = lineStartPos;
      break;
    }
    i = lineStartPos;
    break;
  }
  const ch = src[i];
  if (ch === '|' || ch === '>') {
    const hdr = parseBlockScalarHeader(src, i);
    if (!hdr) return false;
    const pos = skipBlockScalarBody(src, hdr.next, 0, hdr.explicit);
    if (pos === -1) return false;
    const done = skipYamlDocEnd(src, pos);
    return !done.invalid && done.end === src.length;
  }
  if (ch === '{' || ch === '[') {
    const flowDoc = { invalid: false, index: i, sawYaml, inlineAfterMarker: false, tagHandles };
    if (isYamlFlow(src, flowDoc, anchors)) return true;
    return !inlineAfterMarker && isYamlBlock(src, flowDoc, anchors);
  }
  if (inlineAfterMarker) {
    if (ch === '-' && (i + 1 >= src.length || isSpace(src[i + 1]))) return false;
    const val = skipBlockValue(src, i, 0, anchors, tagHandles);
    if (!val || val.kind === 'empty') return false;
    let pos = val.next;
    if (val.kind === 'plain' && !val.sawComment) {
      while (pos < src.length) {
        const lineBegin = pos;
        let indent = 0;
        while (pos < src.length && src[pos] === ' ') {
          pos++;
          indent++;
        }
        if (isLineEnd(src, pos)) {
          pos = skipEol(src, pos);
          continue;
        }
        if (src[pos] === '\t') return false;
        if (src[pos] === '#') {
          pos = lineBegin;
          break;
        }
        if (indent === 0 && isAtLineStart(src, lineBegin) && isDocMarkerAt(src, pos)) {
          pos = lineBegin;
          break;
        }
        let k = pos;
        let lineComment = false;
        while (!isLineEnd(src, k)) {
          if (src[k] === '#' && k > pos && (src[k - 1] === ' ' || src[k - 1] === '\t')) {
            lineComment = true;
            break;
          }
          if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) return false;
          k++;
        }
        pos = skipToEol(src, k);
        if (lineComment) break;
      }
    }
    const done = skipYamlDocEnd(src, pos);
    return !done.invalid && done.end === src.length;
  }
  return isYamlBlock(src, { invalid: false, index: i, sawYaml, inlineAfterMarker: false, tagHandles }, anchors);
};

/** True when `end` is eslintrc, or the first 16 kB of `text` are a JSON object with a rules object and an extends or plugins key at its top. */
export function eslintrcRoot(text, end) {
  if (end === 'eslintrc') return true;
  const s = uncomment(str(text).slice(0, ROOT_BYTES));
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let hasRules = false;
  let hasExtendsOrPlugins = false;
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\\r\n]|\\.)*)"(\s*:(\s*\{)?)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2]) {
      const key = decodeKey(m[1]);
      if (key === 'rules') hasRules = Boolean(m[3]);
      else if (key === 'extends' || key === 'plugins') hasExtendsOrPlugins = true;
    }
    if (m[3]) depth++;
  }
  return hasRules && hasExtendsOrPlugins;
}

/**
 * A legacy ESLint config as { doc, notices }, by the rules above; `title` the doc's title (the file name),
 * `name` the file's name (a .js, .cjs or .mjs one is refused). Text that is not JSON, or not an object, gives
 * { doc: null, notices: [], failure }. `limits` are the import's. Never throws, runs nothing, loads nothing.
 */
export function fromEslintrc(text, limits, options) {
  return maskedDoc(readSource, text, limits, options, { units: 'escaped' });
}

function readSource(text, limits, { title = '.eslintrc.json', name = '' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  const refuse = (what, why, fix) => ({ doc: importMeta({ title, blocks: [para(`This ESLint config is ${what}, so it was not read: ${why}.`)] }), notices: [{ code: REFUSED, path: '/blocks/0', line: 1, fix }] });
  const isJsonName = /\.json$/i.test(str(name));
  const head = uncomment(src.slice(0, ROOT_BYTES));
  if (/\.(?:[cm]?js|[cm]?ts)$/i.test(str(name)) || (!isJsonName && !/^\s*(?:\{|\/\*)/.test(head) && /^[ \t]*(?:module\.exports\b|export[ \t]+default\b|(?:import|const|let|var)\s)/m.test(head))) {
    return refuse('code', 'ESLint runs such a config, and an import runs nothing', 'ESLint configs in JavaScript run as code and are not read; save it as .eslintrc.json to import it');
  }
  if (/\.ya?ml$/i.test(str(name))) {
    return refuse('YAML', 'this import reads JSON configs only', 'ESLint configs in YAML are not read; save it as .eslintrc.json to import it');
  }
  const cut = (blocks) => ({ doc: importMeta({ title, blocks: [...blocks, para(CUT)] }), notices: [budgetNotice(meter, `/blocks/${blocks.length}`, 1, lines())] });
  // Two passes over the text to drop comments, then JSON.parse: three times its length, drawn before any of it.
  if (!meter.spend(src.length * 3)) return cut([]);
  const uncommented = uncomment(src);
  const plain = dropTrailingCommas(uncommented);
  let config;
  try {
    config = JSON.parse(plain);
  } catch {
    if (!isJsonName && !(uncommented !== src && onlyJsonLexemes(uncommented)) && allYamlPrintable(src) && isYamlDoc(src)) {
      return refuse('YAML', 'this import reads JSON configs only', 'ESLint configs in YAML are not read; save it as .eslintrc.json to import it');
    }
    return { doc: null, notices: [], failure: { message: 'its text is not JSON (comments and trailing commas allowed)' } };
  }
  if (!isObject(config)) return { doc: null, notices: [], failure: { message: 'its text is not an ESLint config: not a JSON object' } };

  // A value as JSON text, each part drawn from the meter; parts deeper than SHOWN_RINGS show as an ellipsis.
  const show = (v, depth = 0) => {
    if (!meter.spend(1) || meter.over) return '';
    if (Array.isArray(v) || isObject(v)) {
      if (depth >= SHOWN_RINGS) return Array.isArray(v) ? '[\u2026]' : '{\u2026}';
      const parts = [];
      for (const k of Object.keys(v)) {
        const part = show(v[k], depth + 1);
        if (meter.over) return '';
        parts.push(Array.isArray(v) ? part : `${JSON.stringify(k)}: ${part}`);
      }
      return Array.isArray(v) ? `[${parts.join(', ')}]` : `{${parts.join(', ')}}`;
    }
    const s = typeof v === 'string' ? JSON.stringify(v) : stringOf(v);
    return meter.spend(s.length) ? s : '';
  };
  const blocks = [];
  const list = (items) => blocks.push({ type: 'list', ordered: false, items: items.map((s) => ({ content: code(s) })) });
  const words = (v) => (meter.spend(str(v).length) ? str(v) : '');

  const rulesTable = (rules) => {
    const names = isObject(rules) ? Object.keys(rules) : [];
    if (!names.length) return blocks.push(para('No rules set here.'));
    if (!meter.spend((names.length + 1) * 3 * CELL_WORK)) return;
    names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const rows = [];
    for (const rule of names) {
      const entry = rules[rule];
      const [raw, ...options] = Array.isArray(entry) ? entry : [entry];
      const levelKey = typeof raw === 'number' || typeof raw === 'string' ? stringOf(raw) : '';
      const level = Object.hasOwn(SEVERITIES, levelKey) ? SEVERITIES[levelKey] : `not a level ESLint knows: ${show(raw)}`;
      const href = /^[a-z][a-z-]*$/.test(rule) ? safeUrl(`https://eslint.org/docs/latest/rules/${rule}`) : null;
      const label = code(words(rule));
      rows.push([href && label.length ? [{ type: 'link', href, children: label }] : label, t(level), code(show(options).slice(1, -1))]);
      if (meter.over) return;
    }
    blocks.push({ type: 'table', head: [t('Rule'), t('Level'), t('Options')], rows });
  };

  const facts = [];
  if (typeof config.root === 'boolean') facts.push(config.root ? 'root: yes, ESLint looks in no folder above this one' : 'root: no, configs in the folders above apply too');
  if (typeof config.parser === 'string') facts.push(`parser: ${words(config.parser)}`);
  if (facts.length) blocks.push({ type: 'list', ordered: false, items: facts.map((f) => ({ content: t(f) })) });
  for (const [key, label, note] of [['extends', 'Extends', 'Named here only: no extended config is read.'], ['plugins', 'Plugins', 'Named here only: no plugin is loaded.']]) {
    const items = strings(config[key]);
    if (!items.length || meter.over || !meter.spend(items.length * CELL_WORK)) continue;
    blocks.push(heading(1, label), para(note));
    list(items.map(words));
  }
  blocks.push(heading(1, 'Rules'));
  rulesTable(config.rules);
  const overrides = Array.isArray(config.overrides) ? config.overrides : [];
  if (overrides.length && !meter.over) blocks.push(heading(1, 'Overrides'));
  for (const o of overrides) {
    if (meter.over || !meter.spend(CELL_WORK)) break;
    const files = strings(o?.files).map(words).join(', ');
    blocks.push({ type: 'heading', level: 2, content: files ? code(files) : t('(no files)') });
    const not = strings(o?.excludedFiles).map(words).join(', ');
    if (not) blocks.push({ type: 'paragraph', content: [...t('Not for: '), ...code(not)] });
    rulesTable(o?.rules);
  }
  const env = isObject(config.env) ? Object.keys(config.env).filter((k) => config.env[k] === true) : [];
  if (env.length && !meter.over && meter.spend(env.length * CELL_WORK)) {
    blocks.push(heading(1, 'Environments'));
    list(env.map(words));
  }
  const globals = isObject(config.globals) ? Object.keys(config.globals) : [];
  if (globals.length && !meter.over && meter.spend((globals.length + 1) * 2 * CELL_WORK)) {
    blocks.push(heading(1, 'Globals'));
    const rows = globals.map((g) => {
      const gv = config.globals[g];
      const gk = typeof gv === 'boolean' || typeof gv === 'string' ? stringOf(gv) : '';
      return [code(words(g)), t(Object.hasOwn(GLOBALS, gk) ? GLOBALS[gk] : 'not a setting ESLint knows')];
    });
    blocks.push({ type: 'table', head: [t('Name'), t('Setting')], rows });
  }
  const ignored = strings(config.ignorePatterns);
  if (ignored.length && !meter.over && meter.spend(ignored.length * CELL_WORK)) {
    blocks.push(heading(1, 'Ignored'));
    list(ignored.map(words));
  }
  if (meter.over) return cut(blocks);
  return { doc: importMeta({ title, blocks }), notices: [] };
}
