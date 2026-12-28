// SPDX-License-Identifier: Apache-2.0
// JSON with a usable error: the line and column of the first character that
// makes the text invalid. Engine messages carry a position only sometimes.

const WS = new Set([' ', '\t', '\n', '\r']);
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WORD = /true|false|null/y;

/** The offset of the first character that makes `text` invalid JSON, or null. */
export function errorOffset(text) {
  let i = 0;
  const bad = () => {
    throw i;
  };
  const ws = () => {
    while (WS.has(text[i])) i++;
  };
  const string = () => {
    i++;
    for (;;) {
      const c = text[i];
      if (c === undefined || c < ' ') bad();
      if (c === '"') return void i++;
      if (c !== '\\') {
        i++;
        continue;
      }
      const e = text[i + 1];
      if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) i += 6;
      else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
      else (i++, bad());
    }
  };
  const scalar = () => {
    if (text[i] === '"') return string();
    for (const re of [NUMBER, WORD]) {
      re.lastIndex = i;
      const m = re.exec(text);
      if (m) return void (i += m[0].length);
    }
    bad();
  };
  const key = () => {
    ws();
    if (text[i] !== '"') bad();
    string();
    ws();
    if (text[i] !== ':') bad();
    i++;
  };
  // Iterative over containers, so deep nesting cannot overflow the stack.
  const open = [];
  // True when it opened a container whose first value comes next.
  const value = () => {
    ws();
    const c = text[i];
    if (c !== '{' && c !== '[') return scalar(), false;
    i++;
    ws();
    const close = c === '{' ? '}' : ']';
    if (text[i] === close) return i++, false;
    open.push(close);
    if (close === '}') key();
    return true;
  };
  try {
    let opened = value();
    while (open.length) {
      if (opened) {
        opened = value();
        continue;
      }
      ws();
      const close = open.at(-1);
      if (text[i] === ',') {
        i++;
        if (close === '}') key();
        opened = value();
      } else if (text[i] === close) {
        i++;
        open.pop();
      } else bad();
    }
    ws();
    if (i < text.length) bad();
    return null;
  } catch (at) {
    if (typeof at === 'number') return at;
    throw at;
  }
}

/** 1-based line and column of an offset; \r\n, a lone \r and \n each end a line, and the column counts characters (code points), as editors do. */
export function lineColumn(text, offset) {
  const lines = text.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: lines.length, column: [...lines.at(-1)].length + 1 };
}

/** A character in an error: quoted, or as U+XXXX when it is a space
 * separator or a format character (no-break space, zero-width space, byte
 * order mark), which quoted would look like a plain space or like nothing. */
const named = (cp) => (/[\p{Z}\p{Cf}]/u.test(String.fromCodePoint(cp)) ? `U+${cp.toString(16).toUpperCase().padStart(4, '0')}` : JSON.stringify(String.fromCodePoint(cp)));

/** { ok: true, value } or { ok: false, line, column, message }; blank text has no place, so line and column are null. */
export function parseJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    if ([...text].every((c) => WS.has(c))) return { ok: false, line: null, column: null, message: 'the input is empty', empty: true };
    const offset = errorOffset(text);
    if (offset === null) return { ok: false, line: null, column: null, message: 'it cannot be read' };
    const found = text[offset] === undefined ? 'the text ends too early' : `unexpected ${named(text.codePointAt(offset))}`;
    return { ok: false, ...lineColumn(text, offset), message: found };
  }
}

/** Why `text` is no JSON, for an import's refusal: its line and column, where they can be found. */
export function notJson(text) {
  if (!/\S/.test(text)) return 'not JSON: it is empty';
  const offset = errorOffset(text);
  if (offset === null) return 'not JSON';
  const { line, column } = lineColumn(text, offset);
  return offset < text.length ? `not JSON: line ${line}, column ${column}` : 'not JSON: it ends too early';
}

/** `text`, the file `name`, as JSON; an Error with notJson's words when it is none. */
export function jsonOf(text, name) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${name} is ${notJson(text)}`);
  }
}

/** The words for a failed parseJson: "the input is empty", or "bad JSON at line L, column C: what". */
export const jsonFailureText = ({ empty, line, column, message }) => (empty ? message : `bad JSON${line ? ` at line ${line}, column ${column}` : ''}: ${message}`);

/** A number's exact decimal value as sign, digits without leading or trailing zeros, and exponent. */
function exact(numberText) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(numberText);
  if (!m) return null;
  let digits = `${m[2]}${m[3] ?? ''}`.replace(/^0+/, '');
  let exp = Number(m[4] ?? 0) - (m[3] ?? '').length;
  if (!digits) return '0';
  while (digits.endsWith('0')) (digits = digits.slice(0, -1)), exp++;
  return `${m[1]}${digits}e${exp}`;
}

/** The offset after the string that starts at `start`; the text's end when it is not closed. */
function stringEnd(text, start) {
  let i = start + 1;
  while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
  return i + 1;
}

/** For valid JSON text: why JSON.parse would not keep it as written (a key repeated in one object, or a number
 * whose value is rounded), with the line and column, or null when every key and number survives. */
export function lossyAt(text) {
  // A string is read by stringEnd: a pattern for all of it overflows the regex stack when it is very long.
  const token = /["{}[\]:]|-?\d[\d.eE+-]*/g;
  const objects = [];
  let key = null;
  for (let m; (m = token.exec(text)); ) {
    const t = m[0];
    if (t === '{') objects.push(new Set());
    else if (t === '[') objects.push(null);
    else if (t === '}' || t === ']') objects.pop();
    else if (t === ':') {
      const name = JSON.parse(text.slice(key.index, key.end));
      if (objects.at(-1).has(name)) return { ...lineColumn(text, key.index), message: `the key ${JSON.stringify(name)} appears twice in one object, so only its last value would be kept` };
      objects.at(-1).add(name);
    } else if (t === '"') key = { index: m.index, end: (token.lastIndex = stringEnd(text, m.index)) };
    else {
      const n = Number(t);
      if (!Number.isFinite(n) || exact(t) !== exact(String(n))) return { ...lineColumn(text, m.index), message: `the number ${t} cannot be kept exactly; it would become ${JSON.stringify(n)}` };
    }
  }
  return null;
}

// Pretty JSON safe for a terminal: JSON.stringify escapes C0 controls; DEL, C1,
// bidi marks and overrides, line separators and invisibles (as words.js shown)
// are escaped here, inside strings, the only place they occur, so the output
// still parses to the same values. JSON.stringify escapes lone surrogates.
export const jsonSafe = (json) => json.replace(/[\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
export const jsonText = (value) => `${jsonSafe(JSON.stringify(value, null, 2))}\n`;
