// SPDX-License-Identifier: Apache-2.0
// preview's "For readers" box: each problem `portable-doc lint` finds in the doc, with its fix,
// as HTML for the page. preview.js places it under explain's errors and above the render.

import { OFF_BY_DEFAULT, lint } from './lint-core.js';
import { shown } from './words.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The doc's blocks as `portable-doc lint` reads them: a list of blocks, or a doc with blocks.
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const problems = (doc) => lint(blocksOf(doc), shown).filter((p) => !OFF_BY_DEFAULT.has(p.rule));

/** How many problems `portable-doc lint` finds in `doc`, every rule at its default. */
export const lintCount = (doc) => problems(doc).length;

/** The box listing lint's problems in `doc`, one `rule at /path: fix` line each, escaped; '' when there are none. */
export function lintBox(doc) {
  const found = problems(doc);
  if (!found.length) return '';
  return `<section class="pd-problems pd-lint" role="status">
<h2>For readers: ${found.length === 1 ? '1 problem' : `${found.length} problems`} lint finds</h2>
<ol>${found.map((p) => `<li><p>${esc(`${p.rule} at ${shown(p.path)}: ${p.message}`)}</p></li>`).join('')}</ol>
</section>\n`;
}
