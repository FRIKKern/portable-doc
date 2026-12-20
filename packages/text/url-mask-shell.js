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
    check(!decoded.quote && decoded.value === value);
    return new Origins(value.length, Int32Array.from(decoded.ends, pos => this.map[pos - 1]));
  }

  // A saved example can end partway through a generated marker. Keep
  // its visible part as an opaque insertion, never as copied source.
  keepPrefix(stop) {
    if (stop >= this.map.length) return;
    this.map = this.map.subarray(0, stop);
    for (let i = 0; i < stop; i++) {
      if (this.map[i] >= 0) continue;
      if (i + 8 > stop) this.map.fill(0, i);
      i += 7;
    }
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
// creates an owner. Backslashes already disqualify the entire line.
function projection(line, start, end) {
  let i = start, quote = '', value = '';
  const starts = [], ends = [];
  while (i < end) {
    const at = i;
    const c = line[i++];
    if (c === quote) { quote = ''; continue; }
    if (!quote && (c === "'" || c === '"')) { quote = c; continue; }
    starts.push(at);
    ends.push(i);
    value += c;
  }
  return { value, ends, starts, quote };
}

export function candidates(value) {
  return readUrlTokens(value, { policy: 'userinfo', context: 'field' });
}

// The existing parser selects every argument. The range also identifies a
// counted source word, regardless of how many matches the URL contains.
export const wordRange = ({ start, end }) => start + ':' + end;

// The caller supplies one physical line, excluding the LF and at most
// one CR directly before it. Do not trim or decode before this check.
export const commandLineEligible = line => !/[^\t\x20-\x7e]|[\\&;|#\x60$()<>{}]/.test(line);

// A shell word alone is insufficient evidence of a URL argument. Limit
// grants to a single simple invocation of these URL-taking commands.
const COMMAND = /^(?:\/(?:usr\/)?bin\/)?(?:curl|wget|http|git)$/;
export function commandTokens(line, words, systemd) {
  if (!line.includes('//') || !commandLineEligible(line)) return [];
  const tokens = [];
  let command = false;
  for (const word of words) {
    const { start, end, value } = word;
    const raw = line.slice(start, end);
    const map = raw === value ? null : projection(line, start, end);
    if (map && (map.quote || map.value !== value)) return [];
    if (!command) {
      if (/^[A-Za-z_]\w*=/.test(raw)) continue;
      const program = systemd ? value.replace(/^[-@:+!]+/, '') : value;
      if (!COMMAND.test(program)) return [];
      command = true;
      continue;
    }
    if (!value.includes('//')) continue;
    for (const token of candidates(value)) {
      const [[lo, hi]] = token.layers[0];
      const runs = [];
      if (!map) runs.push([start + lo, start + hi]);
      else for (let j = lo; j < hi; j++) {
        const x = map.starts[j], y = map.ends[j];
        if (runs.at(-1)?.[1] === x) runs.at(-1)[1] = y;
        else runs.push([x, y]);
      }
      const width = runs.reduce((n, [x, y]) => n + y - x, 0);
      tokens.push({ word: wordRange(word), layers: [runs], matches: [[0, width]] });
    }
  }
  return tokens;
}
