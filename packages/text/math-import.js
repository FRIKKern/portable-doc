// SPDX-License-Identifier: Apache-2.0
// An inline equation as toMarkdown writes it (blocks-apps.js equation): a paragraph that is only
// $`tex`$, which GitHub and GitLab show as math. A $`…`$ span among other words stays inline code;
// a ```math fence is read in from-markdown.js beside the mermaid rule.

import { str } from './util.js';

const dollar = (n) => n?.type === 'text' && str(n.tok.content) === '$';

/** A paragraph node that is one $`tex`$ span and nothing else as [equation block], else null. */
export function loneMath(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length !== 3 || !dollar(runs[0]) || runs[1].type !== 'code_inline' || !dollar(runs[2])) return null;
  const tex = str(runs[1].tok.content);
  return tex.trim() === '' ? null : [{ type: 'equation', tex }];
}
