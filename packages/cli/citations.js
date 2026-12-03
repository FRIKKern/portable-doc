// SPDX-License-Identifier: Apache-2.0
// The [@key] citations a doc holds, as the Markdown import keeps Pandoc's (inline code `[@key, p. 4]`),
// and the ones no block of the references doc has as its id. No file or process access.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';

// A citation as the import writes it, and each key in it (pandoc-import.js reads them so).
const CITE = /^\[([^[\]\n]*)\]$/;
const KEY = /(?:^|[\s;])-?@([\p{L}\p{N}_](?:[\p{L}\p{N}_:.#$%&+?<>~/-]*[\p{L}\p{N}_])?)/gu;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// One JSON Pointer step: ~ and / escaped, as eachBlock writes block paths.
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** Each key a citation's text (`[@key, p. 4; @other]`) cites: { key, index }, index where the key starts in it; none when it is not one. */
export function citedKeys(value) {
  const cite = CITE.exec(value.trim());
  if (!cite) return [];
  const from = value.indexOf('[') + 1;
  return [...cite[1].matchAll(KEY)].map((m) => ({ key: m[1], index: from + m.index + m[0].length - m[1].length }));
}

/** The ids of a doc's blocks, nested ones too: what a [@key] may name in the references doc. */
export function blockIds(doc) {
  const ids = new Set();
  eachBlock(blocksOf(doc), (block) => {
    if (typeof block.id === 'string' && block.id !== '') ids.add(block.id);
  });
  return ids;
}

/** Each [@key] in `doc`: { key, path, at }, path its block's and at its code node's, in document order. */
export function citations(doc) {
  const blocks = blocksOf(doc);
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const out = [];
  eachBlock(blocks, (block, path) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH || (depth > 0 && paths.has(at))) return;
      if (depth > 0 && isMap(v) && v.type === 'code' && typeof v.value === 'string') {
        for (const { key } of citedKeys(v.value)) out.push({ key, path, at });
        return;
      }
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}/${i}`, depth + 1));
      else if (isMap(v)) for (const [k, x] of Object.entries(v)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return out;
}

/** Each [@key] in `doc` whose key is not in `ids`: { key, path, at }, as citations gives them. */
export function missingCitations(doc, ids) {
  return citations(doc).filter((c) => !ids.has(c.key));
}
