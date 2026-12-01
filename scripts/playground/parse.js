// JSON parsing for the playground editor: on failure, say where (line and column)
// and what was found there, the same in every browser (engine messages differ).
import { hintAt } from './json-hints.js';
import { overCap, utf8Length } from './share.js';

const LITERAL = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WS = new Set([' ', '\t', '\n', '\r']);

// The offset of the first character that makes `text` invalid JSON, or null.
export function errorOffset(text) {
  let i = 0;
  const fail = () => {
    throw new RangeError(String(i));
  };
  const ws = () => {
    while (WS.has(text[i])) i += 1;
  };
  const string = () => {
    i += 1;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') {
        i += 1;
        return;
      }
      if (c === '\\') {
        const next = text[i + 1];
        if (next === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
            i += 2;
            fail();
          }
          i += 6;
        } else if (next !== undefined && '"\\/bfnrt'.includes(next)) i += 2;
        else {
          i += 1;
          fail();
        }
        continue;
      }
      if (c < ' ') fail();
      i += 1;
    }
    fail();
  };
  // Iterative over containers, so deep nesting cannot overflow the stack.
  const stack = [];
  const value = () => {
    ws();
    const c = text[i];
    if (c === '{' || c === '[') {
      i += 1;
      ws();
      const close = c === '{' ? '}' : ']';
      if (text[i] === close) {
        i += 1;
        return false;
      }
      stack.push(close);
      if (close === '}') key();
      return true;
    }
    if (c === '"') return string(), false;
    LITERAL.lastIndex = i;
    const match = LITERAL.exec(text);
    if (!match) fail();
    i += match[0].length;
    return false;
  };
  const key = () => {
    ws();
    if (text[i] !== '"') fail();
    string();
    ws();
    if (text[i] !== ':') fail();
    i += 1;
  };
  try {
    let opened = value();
    while (stack.length) {
      if (opened) {
        opened = value();
        continue;
      }
      ws();
      const close = stack.at(-1);
      if (text[i] === ',') {
        i += 1;
        if (close === '}') key();
        opened = value();
      } else if (text[i] === close) {
        i += 1;
        stack.pop();
      } else fail();
    }
    ws();
    if (i < text.length) fail();
    return null;
  } catch (error) {
    if (error instanceof RangeError && /^\d+$/.test(error.message)) return Number(error.message);
    throw error;
  }
}

// The { start, end } offsets in `text` of the value at JSON pointer `pointer` (as in a check's
// path, /blocks/2/level). A step that is gone (the text changed since the check) stops the walk
// at the nearest parent that is there. null when the text holds no value to point at.
export function rangeOfPointer(text, pointer) {
  const skipWs = (i) => {
    while (WS.has(text[i])) i += 1;
    return i;
  };
  const stringEnd = (i) => {
    for (let j = i + 1; j < text.length; j += 1) {
      if (text[j] === '\\') j += 1;
      else if (text[j] === '"') return j + 1;
    }
    return -1;
  };
  const valueEnd = (i) => {
    const c = text[i];
    if (c === '"') return stringEnd(i);
    if (c !== '{' && c !== '[') {
      LITERAL.lastIndex = i;
      const match = LITERAL.exec(text);
      return match ? i + match[0].length : -1;
    }
    let depth = 0;
    for (let j = i; j < text.length; j += 1) {
      const d = text[j];
      if (d === '"') {
        j = stringEnd(j) - 1;
        if (j < 0) return -1;
      } else if (d === '{' || d === '[') depth += 1;
      else if (d === '}' || d === ']') {
        depth -= 1;
        if (depth === 0) return j + 1;
      }
    }
    return -1;
  };
  // The start of the member `token` of the container at `start`, or -1. A repeated key counts
  // its last time, as JSON.parse does.
  const child = (start, token) => {
    const inObject = text[start] === '{';
    const want = /^(0|[1-9]\d*)$/.test(token) ? Number(token) : -1;
    if (!inObject && want < 0) return -1;
    let i = skipWs(start + 1);
    let found = -1;
    for (let index = 0; ; index += 1) {
      if (inObject) {
        const keyEnd = text[i] === '"' ? stringEnd(i) : -1;
        if (keyEnd < 0) return found;
        let key;
        try {
          key = JSON.parse(text.slice(i, keyEnd));
        } catch {
          return found;
        }
        i = skipWs(keyEnd);
        if (text[i] !== ':') return found;
        i = skipWs(i + 1);
        if (key === token) found = i;
      } else if (index === want) return i;
      const end = valueEnd(i);
      if (end < 0) return found;
      i = skipWs(end);
      if (text[i] !== ',') return found;
      i = skipWs(i + 1);
    }
  };
  let start = skipWs(text.startsWith('\uFEFF') ? 1 : 0);
  let end = valueEnd(start);
  if (end < 0) return null;
  const tokens = String(pointer ?? '').split('/').slice(1).map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'));
  for (const token of tokens) {
    if (text[start] !== '{' && text[start] !== '[') break;
    const at = child(start, token);
    const close = at < 0 ? -1 : valueEnd(at);
    if (close < 0) break;
    start = at;
    end = close;
  }
  return { start, end };
}

// 1-based line and column of an offset; the column counts characters (code points), as editors do.
export function lineColumn(text, offset) {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  return { line, column: [...before.slice(before.lastIndexOf('\n') + 1)].length + 1 };
}

// The offset of a 1-based line and column, the inverse of lineColumn: the column counts code points.
// A place past the end of its line, or of the text, stops there.
export function offsetOf(text, line, column) {
  let offset = 0;
  for (let n = 1; n < line; n += 1) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  for (let n = 1; n < column && text[offset] !== undefined && text[offset] !== '\n'; n += 1) {
    offset += text.codePointAt(offset) > 0xffff ? 2 : 1;
  }
  return offset;
}

// { ok: true, value } or { ok: false, error: { line, column, message } }; line and column are null for blank text.
export function parseJson(text) {
  // A leading byte order mark is invisible and not JSON; drop one, as the CLI does.
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  // Blank text is an empty editor, not a cut doc: no place to point at.
  if (!/\S/.test(text)) return { ok: false, error: { line: null, column: null, message: 'the JSON is empty' } };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    const offset = errorOffset(text);
    if (offset === null) return { ok: false, error: { line: null, column: null, message: error.message } };
    const found = text[offset] === undefined ? 'the text ends too early' : `unexpected ${JSON.stringify(text[offset])}`;
    const hint = hintAt(text, offset);
    return { ok: false, error: { ...lineColumn(text, offset), message: hint ? `${found}: ${hint}` : found } };
  }
}

// A doc is a blocks array or an object with one; anything else renders nothing.
export function blocksOf(doc) {
  if (Array.isArray(doc)) return doc;
  if (doc && typeof doc === 'object' && Array.isArray(doc.blocks)) return doc.blocks;
  return [];
}

// The UTF-8 size of JSON.stringify(value, null, 2), counted without recursion. Stops
// and returns Infinity once it passes `stop`, so deep nesting costs little.
export function prettyBytes(value, stop = Infinity) {
  let total = 0;
  const stack = [[value, 0]];
  while (stack.length) {
    const [item, depth] = stack.pop();
    if (item === null || typeof item !== 'object') total += utf8Length(JSON.stringify(item));
    else {
      const keys = Array.isArray(item) ? null : Object.keys(item);
      const children = keys ? keys.map((key) => item[key]) : item;
      const n = children.length;
      // "[" + n × (newline + indent) + (n - 1) commas + newline + indent + "]"
      total += n === 0 ? 2 : 2 + n * (1 + 2 * (depth + 1)) + (n - 1) + 1 + 2 * depth;
      if (keys) for (const key of keys) total += utf8Length(JSON.stringify(key)) + 2;
      for (const child of children) stack.push([child, depth + 1]);
    }
    if (overCap(total, stop)) return Infinity;
  }
  return total;
}

// A doc's text laid out with two-space indents, or the text as sent when it is not
// JSON or its laid-out form would pass `limit` bytes (deep nesting grows it fast).
export function tidyJson(text, limit) {
  const parsed = parseJson(text);
  if (!parsed.ok || overCap(prettyBytes(parsed.value, limit), limit)) return text;
  try {
    return JSON.stringify(parsed.value, null, 2);
  } catch {
    return text;
  }
}
