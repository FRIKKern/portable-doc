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

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  SSML: {
    anchors: {
      noAnchors: 'speech has no anchors: it is heard, not linked into',
    },
    'block-coverage': {
      excused: [['code', 'speech says a code block as its language and line count, never its source: code read out sign by sign helps no listener']],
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
    marks: {
      excused: [
        ['strong', 'speech says a run as its words: a mark of how text looks has no sound, and <emphasis> would change how it is said'],
        ['em', 'speech says a run as its words: a mark of how text looks has no sound, and <emphasis> would change how it is said'],
        ['code', 'speech says a run as its words: a mark of how text looks has no sound, and <emphasis> would change how it is said'],
        ['strike', 'speech says a run as its words: a mark of how text looks has no sound, and <emphasis> would change how it is said'],
      ],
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
    words: {
      // SSML is speech: a code block's source and a table's body cells are said as their size (the writer lists them as lost), and addresses are not read out.
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['href', 'an address: speech says a link as its words'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
