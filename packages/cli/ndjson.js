// SPDX-License-Identifier: Apache-2.0
// `--format ndjson` for check, lint and links: one JSON object per line as each doc is checked, so an editor or
// CI tool shows the first problem on a large folder long before the run ends, then one summary line. Every line
// is JSON.stringify's, so a message with a newline in it is escaped and still one line.

import { placer, spotOf } from './check-sarif.js';
import { severity } from './compact.js';

/**
 * A writer of problem lines to `io.stdout`, each written as soon as it is given. `sources` maps a shown name to
 * the file to find its blocks in, for the line and column (1:1 when not known, as --format compact).
 */
export function ndjsonWriter(io, sources = new Map()) {
  const place = placer();
  const none = () => null;
  const tally = { problems: 0, errors: 0, warnings: 0 };
  return {
    tally,
    /** Write each problem ({ file, check, rule, path, message, line?, column?, severity? }) as a line. */
    problems(rows) {
      let out = '';
      for (const p of rows) {
        const spot = spotOf(p, sources.get(p.file), sources.has(p.file) ? place : none) ?? { line: 1, column: 1 };
        const level = severity(p);
        tally.problems++;
        tally[level === 'error' ? 'errors' : 'warnings']++;
        out += `${JSON.stringify({ type: 'problem', file: p.file, line: spot.line, col: spot.column, severity: level, check: p.check, rule: p.rule, code: `${p.check}/${p.rule}`, path: p.path, message: p.message })}\n`;
      }
      if (out) io.stdout(out);
    },
    /** The last line: how many docs were read, the problems written, and the exit code; `more` adds fields. */
    summary(docs, exit, more = {}) {
      io.stdout(`${JSON.stringify({ type: 'summary', docs, ...tally, exit, ...more })}\n`);
      return exit;
    },
  };
}
