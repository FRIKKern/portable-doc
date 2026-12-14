// SPDX-License-Identifier: Apache-2.0
// An inline equation as toMarkdown writes it (blocks-apps.js equation): a paragraph that is only
// $`tex`$, which GitHub and GitLab show as math. A $`…`$ span among other words stays inline code;
// a ```math fence is read in from-markdown.js beside the mermaid rule. A paragraph that is only
// $$ tex $$, as Obsidian and toMarkdown's flavor 'obsidian' write display maths, is one too.

import { str } from './util.js';

const dollar = (n) => n?.type === 'text' && str(n.tok.content) === '$';

/** A paragraph node that is one $`tex`$ span and nothing else as [equation block], else null. */
export function loneMath(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length !== 3 || !dollar(runs[0]) || runs[1].type !== 'code_inline' || !dollar(runs[2])) return null;
  const tex = str(runs[1].tok.content);
  return tex.trim() === '' ? null : [{ type: 'equation', tex }];
}

// $$, the TeX (no $ in it), $$: on one line or on lines of their own. A \$$ is a literal dollar,
// not a closing $$, so TeX ending in an odd run of backslashes leaves the paragraph text.
const DISPLAY = /^\$\$([^$]+)\$\$$/;
const ESCAPED_END = /(^|[^\\])(\\\\)*\\$/;

/** A paragraph node whose source is only $$ tex $$ as [display equation block], else null. */
export function displayMath(node) {
  const m = DISPLAY.exec(str(node.children[0]?.tok?.content).trim());
  const tex = m && !ESCAPED_END.test(m[1]) ? m[1].trim() : '';
  return tex === '' ? null : [{ type: 'equation', tex, display: true }];
}
