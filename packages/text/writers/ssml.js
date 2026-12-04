// SPDX-License-Identifier: Apache-2.0
// render --format ssml: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toSsml } from '../ssml.js';

// The fields toSsml summarises in words, under any name a code block's source has.
const CODE_FIELDS = ['value', 'code', 'text', 'content'];
/** The paths of the parts toSsml says only the size of: each table's rows, each code block's, code tab's and diff's source. */
function ssmlSummarised(blocks) {
  const out = [];
  const walk = (x, path) => {
    if (Array.isArray(x)) return x.forEach((y, i) => walk(y, `${path}/${i}`));
    if (!x || typeof x !== 'object') return;
    if (x.type === 'table') out.push(`${path}/rows`);
    if (x.type === 'diff') out.push(`${path}/diff`);
    // Every name, there or not: an alias case names the field it reads (a tab's as tabs[0].value).
    const sources = x.type === 'code' ? [`${path}/`] : x.type === 'code-tabs' && Array.isArray(x.tabs) ? x.tabs.flatMap((_, i) => [`${path}/tabs/${i}/`, `${path}/tabs[${i}].`]) : [];
    for (const at of sources) for (const k of CODE_FIELDS) out.push(`${at}${k}`);
    for (const [k, v] of Object.entries(x)) walk(v, `${path}/${k}`);
  };
  walk(blocks, '/blocks');
  return out;
}

export const writer = {
  order: 200,
  format: {
    // For text-to-speech; not a playground tab yet.
    name: 'ssml', writer: '@portable-doc/text toSsml', about: 'SSML for text-to-speech services such as Azure, Google and Polly', key: 'ssml', ending: 'ssml', mcp: true, options: [], flags: [],
    write: (doc) => toSsml(doc),
  },
  registry: [
    // SSML for text-to-speech, read through ssmlText (scripts/lib/writers.mjs). It says a table's size and head row, not its
    // body cells, and a code block's size, not its source: those paths are listed as lost.
    { order: 180, name: 'SSML', package: '@portable-doc/text', export: 'toSsml', writes: 'ssml', write: (blocks) => ({ output: toSsml(blocks), lost: ssmlSummarised(blocks) }) },
  ],
};
