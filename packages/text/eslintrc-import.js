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
const yamlDocStart = (src) => {
  let { next: i, sawComment } = skipWsAndYamlComments(src, 0);
  let sawDirective = false;
  let sawMarker = false;
  while (i < src.length && src[i] === '%') {
    if (!isAtLineStart(src, i) || sawDirective) return { invalid: true, index: i, sawYaml: false };
    let j = i;
    if (!src.startsWith('%YAML', j)) return { invalid: true, index: i, sawYaml: false };
    j += 5;
    let spaces = 0;
    while (j < src.length && (src[j] === ' ' || src[j] === '\t')) {
      j++;
      spaces++;
    }
    if (!spaces || !src.startsWith('1.1', j)) return { invalid: true, index: i, sawYaml: false };
    j += 3;
    while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
    if (src[j] === '#') while (j < src.length && src[j] !== '\r' && src[j] !== '\n') j++;
    if (j >= src.length || (src[j] !== '\r' && src[j] !== '\n')) return { invalid: true, index: i, sawYaml: false };
    j += src[j] === '\r' && src[j + 1] === '\n' ? 2 : 1;
    sawDirective = true;
    const after = skipWsAndYamlComments(src, j);
    i = after.next;
    sawComment = sawComment || after.sawComment;
  }
  if (src.startsWith('---', i) && (i + 3 >= src.length || isSpace(src[i + 3]))) {
    if (!isAtLineStart(src, i)) return { invalid: true, index: i, sawYaml: false };
    sawMarker = true;
    const after = skipWsAndYamlComments(src, i + 3);
    i = after.next;
    sawComment = sawComment || after.sawComment;
  } else if (sawDirective) {
    return { invalid: true, index: i, sawYaml: false };
  }
  return { invalid: false, index: i, sawYaml: sawComment || sawMarker || sawDirective };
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
  if ('{},[]:"\'#|>%`@&*!?'.includes(first)) return null;
  if (first === '-' && (start + 1 >= src.length || isSpace(src[start + 1]) || '{},[]'.includes(src[start + 1]))) return null;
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
  // A plain scalar that strips to empty under JSONC uncommenting (e.g. `/* c */`, `/**/`, `// comment`) is ambiguous with a JSONC comment and must not by itself flip malformed JSONC into YAML.
  const isCommentOnly = (token.startsWith('/*') || token.startsWith('//')) && uncomment(token).trim() === '';
  const isJsonPrimitive = token === 'true' || token === 'false' || token === 'null' || /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token);
  return { next: end, isJsonPrimitive, isCommentOnly };
};
// Strict, iterative, bounded-depth O(N) YAML flow recognizer (Psych 3.1.0 parity) for `{...}` mappings and `[...]` sequences:
// enforces exact state transitions (including omitted mapping values, single-pair sequence entries, and <=1024-char single-line implicit keys),
// validates printable chars across the full input and double/single-quoted escapes, and rejects malformed JSONC.
const scanFlowCollection = (src, start) => {
  const open = src[start];
  if (open !== '{' && open !== '[') return null;
  const stack = [{ kind: open === '{' ? 'map' : 'seq', expect: open === '{' ? 'keyOrEnd' : 'itemOrEnd', pairable: false, keyStart: 0, keyKind: '' }];
  let yamlFeature = false;
  let i = start + 1;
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
    if (ps.isCommentOnly) return 'comment';
    if (!ps.isJsonPrimitive) yamlFeature = true;
    return 'plain';
  };
  while (stack.length > 0) {
    const ws = skipWsAndYamlComments(src, i);
    if (ws.sawComment) yamlFeature = true;
    i = ws.next;
    if (i >= src.length) return null;
    const frame = stack[stack.length - 1];
    const ch = src[i];
    if (frame.kind === 'map') {
      if (frame.expect === 'keyOrEnd') {
        if (ch === '}') {
          stack.pop();
          i++;
          continue;
        }
        frame.keyStart = i;
        const kind = readScalar();
        if (!kind || !validImplicitKey(src, frame.keyStart, i)) return null;
        if (kind === 'plain') yamlFeature = true;
        frame.keyKind = kind;
        frame.expect = 'colon';
        continue;
      }
      if (frame.expect === 'colon') {
        if (ch !== ':' || !validImplicitKey(src, frame.keyStart, i)) return null;
        if (frame.keyKind !== 'quoted' && i + 1 < src.length && !isSpace(src[i + 1])) return null;
        i++;
        frame.expect = 'val';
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
        stack.push({ kind: ch === '{' ? 'map' : 'seq', expect: ch === '{' ? 'keyOrEnd' : 'itemOrEnd', pairable: false, keyStart: 0, keyKind: '' });
        i++;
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
      if (ch === '{' || ch === '[') {
        if (stack.length >= MAX_VALUE_DEPTH) return null;
        frame.expect = 'commaOrEnd';
        frame.pairable = false;
        stack.push({ kind: ch === '{' ? 'map' : 'seq', expect: ch === '{' ? 'keyOrEnd' : 'itemOrEnd', pairable: false, keyStart: 0, keyKind: '' });
        i++;
        continue;
      }
      frame.keyStart = i;
      const kind = readScalar();
      if (!kind) return null;
      frame.keyKind = kind;
      frame.expect = 'commaOrEnd';
      frame.pairable = true;
      continue;
    }
    if (frame.expect === 'pairVal') {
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
        stack.push({ kind: ch === '{' ? 'map' : 'seq', expect: ch === '{' ? 'keyOrEnd' : 'itemOrEnd', pairable: false, keyStart: 0, keyKind: '' });
        i++;
        continue;
      }
      if (!readScalar()) return null;
      frame.expect = 'commaOrEnd';
      frame.pairable = false;
      continue;
    }
    // frame.expect === 'commaOrEnd'
    if (ch === ':' && frame.pairable) {
      if (!validImplicitKey(src, frame.keyStart, i)) return null;
      if (frame.keyKind !== 'quoted' && i + 1 < src.length && !isSpace(src[i + 1])) return null;
      yamlFeature = true;
      i++;
      frame.expect = 'pairVal';
      frame.pairable = false;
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
      continue;
    }
    return null;
  }
  return { next: i, yamlFeature };
};
const isYamlFlow = (src, startDoc = yamlDocStart(src)) => {
  if (startDoc.invalid) return false;
  const flow = scanFlowCollection(src, startDoc.index);
  if (!flow) return false;
  let yamlFeature = startDoc.sawYaml || flow.yamlFeature;
  const tail = skipWsAndYamlComments(src, flow.next);
  if (tail.sawComment) yamlFeature = true;
  let end = tail.next;
  if (src.startsWith('...', end) && (end + 3 >= src.length || isSpace(src[end + 3]))) {
    if (!isAtLineStart(src, end)) return false;
    yamlFeature = true;
    end = skipWsAndYamlComments(src, end + 3).next;
  }
  return end === src.length && yamlFeature;
};
const isLineEnd = (src, i) => i >= src.length || src[i] === '\r' || src[i] === '\n';
const skipEol = (src, i) => (src[i] === '\r' && src[i + 1] === '\n' ? i + 2 : i < src.length && (src[i] === '\r' || src[i] === '\n') ? i + 1 : i);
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
const skipBlockValue = (src, i, parentIndent) => {
  while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++;
  while (i < src.length && (src[i] === '&' || src[i] === '!')) {
    const start = i;
    while (i < src.length && !isSpace(src[i])) i++;
    if (i === start + 1 && src[start] === '&') return null;
    while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++;
  }
  if (isLineEnd(src, i) || src[i] === '#') return { next: skipToEol(src, i), kind: 'empty', blockIndent: -1 };
  const ch = src[i];
  if (ch === '"') {
    const dq = readDoubleQuoted(src, i);
    if (!dq) return null;
    const next = skipInlineTail(src, dq.next);
    return next === -1 ? null : { next, kind: 'closed', blockIndent: -1 };
  }
  if (ch === "'") {
    const sqEnd = readSingleQuoted(src, i);
    if (sqEnd === -1) return null;
    const next = skipInlineTail(src, sqEnd);
    return next === -1 ? null : { next, kind: 'closed', blockIndent: -1 };
  }
  if (ch === '{' || ch === '[') {
    const flow = scanFlowCollection(src, i);
    if (!flow) return null;
    const next = skipInlineTail(src, flow.next);
    return next === -1 ? null : { next, kind: 'closed', blockIndent: -1 };
  }
  if (ch === '|' || ch === '>') {
    const hdr = parseBlockScalarHeader(src, i);
    if (!hdr) return null;
    return { next: hdr.next, kind: 'blockScalar', blockIndent: parentIndent + (hdr.explicit || 1) };
  }
  if (ch === '*') {
    let j = i + 1;
    while (j < src.length && !isSpace(src[j]) && !'{},[]'.includes(src[j])) j++;
    if (j === i + 1) return null;
    const next = skipInlineTail(src, j);
    return next === -1 ? null : { next, kind: 'closed', blockIndent: -1 };
  }
  if (ch === '@' || ch === '`' || ch === '%') return null;
  let j = i;
  while (!isLineEnd(src, j)) {
    if (src[j] === '#' && j > i && (src[j - 1] === ' ' || src[j - 1] === '\t')) break;
    if (src[j] === ':' && (j + 1 >= src.length || isSpace(src[j + 1]))) return null;
    j++;
  }
  return { next: skipToEol(src, j), kind: 'plain', blockIndent: -1 };
};
const findBlockKey = (src, i) => {
  const ch = src[i];
  if (ch === '"' || ch === "'") {
    const qEnd = ch === '"' ? readDoubleQuoted(src, i)?.next : readSingleQuoted(src, i);
    if (!qEnd || qEnd === -1) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
    let k = qEnd;
    while (k < src.length && (src[k] === ' ' || src[k] === '\t')) k++;
    if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) {
      if (!validImplicitKey(src, i, k)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: k, quotedEnd: -1 };
    }
    return { error: false, isKey: false, colonPos: -1, quotedEnd: qEnd };
  }
  if ('{},[]|>#@`%&*!?'.includes(ch)) return { error: false, isKey: false, colonPos: -1, quotedEnd: -1 };
  let k = i;
  while (!isLineEnd(src, k)) {
    if (src[k] === '#' && k > i && (src[k - 1] === ' ' || src[k - 1] === '\t')) break;
    if (src[k] === ':' && (k + 1 >= src.length || isSpace(src[k + 1]))) {
      if (k === i || !validImplicitKey(src, i, k)) return { error: true, isKey: false, colonPos: -1, quotedEnd: -1 };
      return { error: false, isKey: true, colonPos: k, quotedEnd: -1 };
    }
    k++;
  }
  return { error: false, isKey: false, colonPos: -1, quotedEnd: -1 };
};
// Iterative, linear-time block YAML recognizer (Psych 3.1.0 parity) for mapping-rooted YAML configs:
// validates indentation, quoted/flow/block-scalar values (rejecting trailing unquoted tokens such as `,` after quoted or flow values),
// and requires at least one valid block mapping key.
const isYamlBlock = (src, startDoc = yamlDocStart(src)) => {
  if (startDoc.invalid) return false;
  let i = startDoc.index;
  if (i >= src.length) return false;
  if (src[i] === '/' && (src[i + 1] === '*' || src[i + 1] === '/')) return false;
  let lineStart = i;
  while (lineStart > 0 && src[lineStart - 1] !== '\n' && src[lineStart - 1] !== '\r') lineStart--;
  let onlySpaceBefore = true;
  for (let k = lineStart; k < i; k++) {
    if (src[k] !== ' ' && src[k] !== '\t') {
      onlySpaceBefore = false;
      break;
    }
  }
  if (onlySpaceBefore) i = lineStart;
  const indents = [];
  let sawKey = false;
  let blockScalarMinIndent = -1;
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
    if (blockScalarMinIndent >= 0) {
      if (indent >= blockScalarMinIndent) {
        i = skipToEol(src, i);
        continue;
      }
      blockScalarMinIndent = -1;
      prevKind = 'closed';
    }
    if (src[i] === '\t') return false;
    if (src[i] === '#') {
      i = skipToEol(src, i);
      continue;
    }
    if (indent === 0 && isAtLineStart(src, lineBegin) && src.startsWith('...', i) && (i + 3 >= src.length || isSpace(src[i + 3]))) {
      return skipWsAndYamlComments(src, i + 3).next === src.length && sawKey;
    }
    const isSeqItem = src[i] === '-' && (i + 1 >= src.length || isSpace(src[i + 1]));
    let top = indents.length ? indents[indents.length - 1] : null;
    if (!top) {
      if (isSeqItem) indents.push({ indent, kind: 'seq' });
      else indents.push({ indent, kind: 'map' });
      top = indents[indents.length - 1];
    } else if (indent > top.indent) {
      if (prevKind === 'plain') {
        let j = i;
        while (!isLineEnd(src, j)) {
          if (src[j] === '#' && j > i && (src[j - 1] === ' ' || src[j - 1] === '\t')) break;
          if (src[j] === ':' && (j + 1 >= src.length || isSpace(src[j + 1]))) return false;
          j++;
        }
        i = skipToEol(src, j);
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
          indents.push({ indent, kind: 'seq' });
          top = indents[indents.length - 1];
        }
      } else if (top.kind === 'seq') {
        indents.pop();
        top = indents[indents.length - 1];
        if (!top || top.indent !== indent || top.kind !== 'map') return false;
      }
    }
    if (isSeqItem) {
      if (top.indent < indent) indents.push({ indent, kind: 'seq' });
      let col = indent;
      let handled = false;
      while (src[i] === '-' && (i + 1 >= src.length || isSpace(src[i + 1]))) {
        const dashCol = col;
        i++;
        col++;
        while (i < src.length && (src[i] === ' ' || src[i] === '\t')) {
          i++;
          col++;
        }
        if (isLineEnd(src, i) || src[i] === '#') {
          i = skipToEol(src, i);
          prevKind = 'empty';
          prevIndent = dashCol;
          handled = true;
          break;
        }
        if (src[i] === '-' && (i + 1 >= src.length || isSpace(src[i + 1]))) {
          indents.push({ indent: col, kind: 'seq' });
          continue;
        }
        const key = findBlockKey(src, i);
        if (key.error) return false;
        if (key.isKey) {
          indents.push({ indent: col, kind: 'map' });
          sawKey = true;
          const val = skipBlockValue(src, key.colonPos + 1, col);
          if (!val) return false;
          i = val.next;
          prevKind = val.kind;
          prevIndent = col;
          blockScalarMinIndent = val.blockIndent;
          handled = true;
          break;
        }
        if (key.quotedEnd !== -1) {
          const next = skipInlineTail(src, key.quotedEnd);
          if (next === -1) return false;
          i = next;
          prevKind = 'closed';
          prevIndent = dashCol;
          handled = true;
          break;
        }
        const val = skipBlockValue(src, i, dashCol);
        if (!val) return false;
        i = val.next;
        prevKind = val.kind;
        prevIndent = dashCol;
        blockScalarMinIndent = val.blockIndent;
        handled = true;
        break;
      }
      if (!handled) return false;
      continue;
    }
    if (indent > top.indent && (src[i] === '{' || src[i] === '[' || src[i] === '|' || src[i] === '>')) {
      const val = skipBlockValue(src, i, prevIndent);
      if (!val) return false;
      i = val.next;
      prevKind = val.kind;
      blockScalarMinIndent = val.blockIndent;
      continue;
    }
    const key = findBlockKey(src, i);
    if (key.error) return false;
    if (key.isKey) {
      if (indent > top.indent) indents.push({ indent, kind: 'map' });
      sawKey = true;
      const val = skipBlockValue(src, key.colonPos + 1, indent);
      if (!val) return false;
      i = val.next;
      prevKind = val.kind;
      prevIndent = indent;
      blockScalarMinIndent = val.blockIndent;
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
      const val = skipBlockValue(src, i, prevIndent);
      if (!val) return false;
      i = val.next;
      prevKind = val.kind;
      blockScalarMinIndent = val.blockIndent;
      continue;
    }
    return false;
  }
  return sawKey;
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
export function fromEslintrc(text, limits, { title = '.eslintrc.json', name = '' } = {}) {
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
  const plain = dropTrailingCommas(uncomment(src));
  let config;
  try {
    config = JSON.parse(plain);
  } catch {
    if (!isJsonName && allYamlPrintable(src)) {
      const startDoc = yamlDocStart(src);
      if (!startDoc.invalid) {
        const ch = src[startDoc.index];
        const isFlow = ch === '{' || ch === '[';
        if (isFlow ? isYamlFlow(src, startDoc) : isYamlBlock(src, startDoc)) {
          return refuse('YAML', 'this import reads JSON configs only', 'ESLint configs in YAML are not read; save it as .eslintrc.json to import it');
        }
      }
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
