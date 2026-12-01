// SPDX-License-Identifier: Apache-2.0
// Equations back from the two forms toMarkdown writes for one (blocks-apps.js equation), which
// GitHub and GitLab render as math: a ```math fence is a display equation, a paragraph that is
// only $`tex`$ an inline one. A blank math fence stays an empty code block, and a $`…`$ span
// among other words stays inline code (from-markdown-inline.js).

import { str } from './util.js';

/** A ```math fence's source as [display equation], else null when it is blank. */
export function mathFence(source) {
  const tex = str(source).trim();
  return tex === '' ? null : [{ type: 'equation', tex, display: true }];
}

const dollar = (run) => run.type === 'text' && str(run.tok.content) === '$';

/** A paragraph node that is only $`tex`$, its TeX not blank, as [inline equation], else null. */
export function loneMath(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length !== 3 || !dollar(runs[0]) || runs[1].type !== 'code_inline' || !dollar(runs[2])) return null;
  const tex = str(runs[1].tok.content).trim();
  return tex === '' ? null : [{ type: 'equation', tex }];
}
