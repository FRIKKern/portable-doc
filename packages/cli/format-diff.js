// SPDX-License-Identifier: Apache-2.0
// The first line where a file and its laid-out text differ, for `format --check` to name.

const WIDTH = 80;

/** One line as shown: carriage returns and a byte order mark spelled out, a missing final newline said, cut to 80 characters. */
function shownLine(line) {
  if (line === undefined) return '(end of file)';
  const ends = line.endsWith('\n');
  const text = (ends ? line.slice(0, -1) : line).replace(/\r/g, '\\r').replace(/﻿/g, '\\uFEFF');
  const cut = text.length > WIDTH ? `${text.slice(0, WIDTH - 1)}…` : text;
  return ends ? cut : `${cut} (no final newline)`;
}

/** { line, have, want } for the first line (1-based) where a and b differ, each line kept with its newline; null when they are equal. */
export function firstDiff(a, b) {
  const as = a.split(/(?<=\n)/);
  const bs = b.split(/(?<=\n)/);
  for (let i = 0; i < Math.max(as.length, bs.length); i++) {
    if (as[i] !== bs[i]) return { line: i + 1, have: shownLine(as[i]), want: shownLine(bs[i]) };
  }
  return null;
}
