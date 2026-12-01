// SPDX-License-Identifier: Apache-2.0
// The front page `portable-doc split --index` writes beside the parts: a heading and a list that
// links each part file, in order, with its heading's words.

import path from 'node:path';

const text = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];

/** The index doc for parts [{ file, words }]: the input's title, a heading and one linked item per part. */
export function indexDoc(title, parts) {
  const items = [];
  for (const p of parts) items.push(text(p.words, [{ type: 'link', href: `./${path.basename(p.file)}` }]));
  return { ...(title ? { title } : {}), blocks: [{ type: 'heading', level: 1, content: text(title || 'Contents') }, { type: 'list', ordered: true, items }] };
}
