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
    {
      order: 180, name: 'SSML', package: '@portable-doc/text', export: 'toSsml', writes: 'ssml', write: (blocks) => ({ output: toSsml(blocks), lost: ssmlSummarised(blocks) }),
      keeps: {
        anchors: {
          noAnchors: 'speech has no anchors: it is heard, not linked into',
        },
        'block-ids': {
          noAnchors: 'speech has no anchors: it is heard, not linked into',
        },
        callouts: {
          // SSML: its label as the first sentence, as plain text's.
          shows: 'label',
        },
        code: {
          unread: 'speech says a code block as its language and size, not its source: packages/text/ssml.test.mjs pins it (Code example in python, 3 lines.)',
        },
        'code-tabs': {
          unread: 'speech says each label, then the code as its language and size, not its source: packages/text/ssml.test.mjs pins it',
        },
        diagrams: {
          unread: 'speech says the source as sentences; there is no code to read: packages/text/ssml.test.mjs pins it',
        },
        expandables: {
          marks: { mark: /<p>([^\n]*?)<\/p>/ },
        },
        footnotes: {
          excused: "speech says a table as its size and head row, so a marker in a table's body cell is not said; packages/text/ssml.test.mjs pins its notes, read at the doc's end with their numbers",
        },
        'item-blocks': {
          unread: 'speech has no list: an item and the blocks under it are sentences in a row, and packages/text/ssml.test.mjs pins their order',
        },
        'link-words': {
          unread: "speech: it says a link's words and no address, as a reader says them; writers-keep-words.test.mjs holds those words",
        },
        lists: {
          unread: "speech has no list: each item is a sentence, a nested list's items the sentences after its item; packages/text/ssml.test.mjs pins them (numbers from the start, Done: and To do: for boxes)",
        },
        meta: {
          noPlace: 'speech has no header; a <meta> in SSML names a resource, not the text',
        },
        parse: {
          parse: { as: 'xml' },
        },
        quotes: {
          excused: [
            ['mark', 'SSML 1.1 has no quote element: a quote is spoken as its paragraphs, its source as one more, so nothing tells a listener where the quote is'],
          ],
        },
        spans: {
          excused: [
            ['spread', "writes a table with spans in the plain-text form (tableParts gives null), as a paragraph, not its table form; the spaces before a row's first cell can go"],
          ],
        },
        steps: {
          form: null,
        },
        terminal: {
          unread: 'speech says a code block as its language and size, not its lines: packages/text/ssml.test.mjs pins it',
        },
        title: {
          lang: 'nb',
        },
      },
    },
  ],
};
