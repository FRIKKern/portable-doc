// SPDX-License-Identifier: Apache-2.0
// Protect the previous spelling, including argument decoding, generated
// quotes and masks. One-based source positions, zero for inserted syntax,
// negative endpoints for an opaque marker. Never rediscover masks by value.
import { MaskingRefused, renderProtected } from './url-mask-map.js';
import { readUrlTokens } from './url-mask-readers.js';

function check(ok) {
  if (!ok) throw new MaskingRefused('masking_boundary');
}
function limit(ok) {
  if (!ok) throw new MaskingRefused('masking_limit');
}

export class Origins {
  constructor(size, map) {
    limit(size <= 2_000_000);
    this.map = map ?? new Int32Array(size);
    if (!map) for (let i = 0; i < size; i++) this.map[i] = i + 1;
  }

  // Simultaneous edits in the previous spelling. A replacement with no
  // explicit map is exactly the marker emitted by the legacy detector.
  edit(edits) {
    if (!edits.length) return;
    const input = this.map;
    let size = input.length;
    for (const [a, b, replacement] of edits) size += a - b + (replacement?.length ?? 8);
    limit(size <= 2_000_000);
    const out = new Int32Array(size);
    let from = 0, pos = 0;
    for (const [a, b, replacement] of edits) {
      check(from <= a && a <= b && b <= input.length);
      out.set(input.subarray(from, a), pos);
      pos += a - from;
      if (replacement) out.set(replacement, pos);
      else {
        let start = a, end = b;
        while (start < end && !input[start]) start++;
        while (end > start && !input[end - 1]) end--;
        if (start < end) {
          out[pos] = -Math.abs(input[start]);
          out[pos + 7] = -Math.abs(input[end - 1]);
        }
      }
      pos += replacement?.length ?? 8;
      from = b;
    }
    out.set(input.subarray(from), pos);
    this.map = out;
  }

  word(line, { start, end, value }) {
    const map = this.map.subarray(start, end);
    if (map.length === value.length) return new Origins(value.length, map);
    const decoded = projection(line, start, end);
    check(decoded.value === value);
    return new Origins(value.length, Int32Array.from(decoded.ends, pos => this.map[pos - 1]));
  }

  finish(size, shown, tokens) {
    const pieces = [];
    let from = 0;
    const map = this.map;
    check(map.length === shown.length);
    function omit(to) {
      check(to >= from);
      if (to > from) pieces.push(['omit', to - from, 0]);
      from = to;
    }
    for (let i = 0; i < map.length;) {
      const start = map[i];
      if (start < 0) {
        omit(-start - 1);
        const end = -map[i + 7];
        pieces.push(['mask', end - from, 8]);
        from = end;
        i += 8;
      } else {
        let end = i + 1;
        while (end < map.length && map[end] === (start ? start + end - i : 0)) end++;
        if (start) {
          omit(start - 1);
          pieces.push(['copy', end - i, end - i]);
          from += end - i;
        } else pieces.push(['insert', 0, end - i]);
        i = end;
      }
    }
    omit(size);
    return renderProtected({ shown, size, pieces, joinTail: true }, tokens);
  }
}

// Only the existing shell parser selects arguments. This second walk
// projects an already selected word back to source. A mismatch never
// creates an owner. Each backslash escape is one indivisible input run.
function projection(line, start, end) {
  let i = start, quote = '', value = '';
  const starts = [], ends = [];
  while (i < end) {
    const at = i;
    let c = line[i++];
    if (c === quote) { quote = ''; continue; }
    if (!quote && (c === "'" || c === '"')) { quote = c; continue; }
    if (c === '\\' && quote !== "'" && i < end) c = line[i++];
    starts.push(at);
    ends.push(i);
    value += c;
  }
  return { value, ends, starts, quote };
}

export function candidates(value) {
  return readUrlTokens(value, { policy: 'userinfo', context: 'field' });
}

export function commandTokens(line, shellWords, shells) {
  limit(line.length <= 2_000_000);
  const tokens = [];
  if (!line.includes('//') || /[\r\0]|[{[]/.test(line)) return tokens;
  let work = 16_000_000;
  function visit(text, left, right, depth) {
    limit(depth <= 32 && (work -= text.length) >= 0);
    let shell = false, env = false, nested = false;
    for (const { start, end, value } of shellWords(text)) {
      const raw = text.slice(start, end);
      if (/^(?:&&|\|\||[;&|])$/.test(raw)) {
        shell = env = nested = false;
        continue;
      }
      if (depth && raw.startsWith('#')) break;
      if (nested || value.includes('//')) {
        const script = nested;
        nested = false;
        // Script expansion or glued control operators are ambiguous under
        // systemd quoting. Do not infer extra arguments from those bytes.
        if (depth && /[\\$;&|]/.test(raw)) continue;
        const map = raw === value ? null : projection(text, start, end);
        if (map && (map.quote || map.value !== value)) continue;
        const a = i => left(map ? map.starts[i] : start + i);
        const b = i => right(map ? map.ends[i - 1] : start + i);
        if (script) {
          visit(value, a, b, depth + 1);
          continue;
        }
        const offset = /^(?:--[\w-]+|[A-Za-z_][\w.-]*)=/.exec(value)?.[0].length ?? 0;
        for (const token of candidates(value.slice(offset))) {
          const [[lo, hi]] = token.layers[0];
          const runs = [];
          for (let j = lo + offset; j < hi + offset; j++) {
            limit((work -= depth + 1) >= 0);
            const x = a(j), y = b(j + 1);
            if (runs.at(-1)?.[1] === x) runs.at(-1)[1] = y;
            else runs.push([x, y]);
          }
          const width = runs.reduce((n, [x, y]) => n + y - x, 0);
          tokens.push({ word: right(start + 1), layers: [runs], matches: [[0, width]] });
        }
      }
      if (shell && /^-[A-Za-z]*c[A-Za-z]*$/.test(value)) nested = true;
      if (env && value === '-S') nested = true;
      const name = value.slice(value.lastIndexOf('/') + 1).replace(/^[-@+!:]+/, '');
      shell ||= shells.has(name);
      env = name === 'env';
    }
  }
  visit(line, i => i, i => i, 0);
  return tokens;
}
