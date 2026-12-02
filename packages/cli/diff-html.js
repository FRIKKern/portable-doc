// SPDX-License-Identifier: Apache-2.0
// `diff --html`: the changes diff lists, as one self-contained HTML page for a writer to read: a
// summary line, then each added, removed, moved and changed block in doc order, changed text with
// word-level <del> and <ins>, added and removed blocks whole. Inline CSS, no script, light and dark.

import fs from 'node:fs';
import { docSection, esc } from './diff-sections.js';
import { writeWords } from './shared.js';
import { shown } from './words.js';

export { docSection, esc };

const css = `
:root { color-scheme: light dark; --del: #ffebe9; --ins: #dafbe1; --del-text: #82071e; --ins-text: #116329; --line: #d0d7de; --muted: #59636e; }
@media (prefers-color-scheme: dark) {
  :root { --del: #4c1d1d; --ins: #12361e; --del-text: #ffc1bc; --ins-text: #aff5b4; --line: #3d444d; --muted: #9198a1; }
}
body { margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 52rem; margin: 0 auto; }
h1 { font-size: 1.4rem; margin: 0 0 .25rem; overflow-wrap: anywhere; }
h2 { font-size: 1.15rem; margin: 2rem 0 .25rem; overflow-wrap: anywhere; }
h3 { font-size: 1rem; font-weight: 600; margin: 0 0 .5rem; overflow-wrap: anywhere; }
.summary, .counts, .where { color: var(--muted); }
article { border: 1px solid var(--line); border-left-width: 4px; border-radius: 6px; padding: .75rem 1rem; margin: .75rem 0; }
article.added { border-left-color: var(--ins-text); }
article.removed { border-left-color: var(--del-text); }
.fields { list-style: none; margin: 0; padding: 0; }
.fields li { margin: .25rem 0; }
.path { color: var(--muted); margin-right: .5rem; }
.text, .whole { white-space: pre-wrap; overflow-wrap: anywhere; }
.whole { font: inherit; margin: 0; }
del { background: var(--del); color: var(--del-text); }
ins { background: var(--ins); color: var(--ins-text); text-decoration: none; }
`;

/** The whole page: a title, the summary line, then the sections. Loads nothing and runs no script. */
export const page = ({ title, summary, sections }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(shown(title))}</title>
<style>${css}</style>
</head>
<body>
<main>
<h1>${esc(shown(title))}</h1>
<p class="summary">${esc(summary)}</p>
${sections.join('')}</main>
</body>
</html>
`;

/** Write the page to `output` ("-" or none: stdout). Resolves to `code`, or 2 when the file cannot be written. */
export function writePage(html, output, io, code) {
  if (output === undefined || output === '-') return io.stdout(html), code;
  try {
    fs.writeFileSync(output, html);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return code;
}
