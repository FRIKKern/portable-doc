// SPDX-License-Identifier: Apache-2.0
// The suggest MCP tool. tools.js lists this file as the tool suggest, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { MAX_DOCS } from '../../cli/index-file.js';
import { MAX_SUMMARY, suggestSummaries } from '../../cli/summary-suggest.js';
import { suggestTags } from '../../cli/tags-suggest.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const WHAT = ['both', 'tags', 'summary'];

export const order = 452;
export const help = "suggest tags and a summary for the docs sent, from the folder's own tags and each doc's own sentences";
export const flow = 'packages/cli/tags-suggest.js suggestTags + summary-suggest.js suggestSummaries ─► { docs: [{ name, tags, summary }] }';
export const readme = `| \`suggest\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`), optional \`what\` (\`both\`, \`tags\` or \`summary\`, default \`both\`), \`top\` (1 to 10, default 3), \`min_score\` (0 to 1, default 0.3), \`all\` (true to score docs that have tags too) and \`sentences\` (1 to 10, default 2) | \`{ docs: [{ name, tags: [{ tag, score }], summary }] }\` in the order sent: \`tags\` what \`portable-doc tags --suggest\` lists for a folder of those docs (the tags the other docs use, scored 0 to 1 by shared words, none for a doc with tags unless \`all\`), \`summary\` what \`portable-doc meta --suggest-summary\` drafts (the doc's best sentences, at most ${MAX_SUMMARY} characters, '' when none); \`what\` leaves the other key out; nothing is written, so present them to a person or apply them with \`set_doc\`; a bad entry or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Suggest tags and a meta.summary for each doc sent, as portable-doc tags --suggest and meta --suggest-summary do for a folder holding them, so an agent fills missing metadata from the docs themselves instead of inventing it. ' +
    "Tags come only from the tags the other docs already use: each is scored 0 to 1 by the cosine of the doc's word weights and the summed word weights of the docs carrying it, rounded to two places, best first; a doc that has tags gets none unless all is true, and never one it carries. " +
    `The summary is the doc's own sentences that weigh most (headings, code, tables and callouts left out), in document order, at most ${MAX_SUMMARY} characters; '' when no sentence fits. ` +
    'Gives { docs: [{ name, tags: [{ tag, score }], summary }] } in the order sent; what tags leaves summary out and what summary leaves tags out. Nothing is written: present the suggestions to a person, or apply them with set_doc (meta.tags, meta.summary).',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs, as a folder would hold them: each its relative path and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as guide/setup.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      what: { type: 'string', enum: WHAT, default: 'both', description: 'tags, summary or both' },
      top: { type: 'integer', minimum: 1, maximum: 10, default: 3, description: 'With tags: at most this many tags for each doc' },
      min_score: { type: 'number', minimum: 0, maximum: 1, default: 0.3, description: 'With tags: the least score given' },
      all: { type: 'boolean', default: false, description: 'With tags: score every doc on the tags it does not carry yet, not only docs with no tags' },
      sentences: { type: 'integer', minimum: 1, maximum: 10, default: 2, description: 'With summary: how many sentences make it' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(String(s).slice(0, 80));
const held = (v) => String(JSON.stringify(v)).slice(0, 80);
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');
const whole = (v, name) => {
  if (!Number.isSafeInteger(v) || v < 1 || v > 10) throw bad(`${name} must be a whole number from 1 to 10, not ${held(v)}`);
  return v;
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be an array of 1 to ${MAX_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const what = args.what ?? 'both';
  if (!WHAT.includes(what)) throw bad(`what must be tags, summary or both, not ${held(what)}`);
  const top = whole(args.top ?? 3, 'top');
  const sentences = whole(args.sentences ?? 2, 'sentences');
  const minScore = args.min_score ?? 0.3;
  if (typeof minScore !== 'number' || !(minScore >= 0 && minScore <= 1)) throw bad(`min_score must be a number from 0 to 1, not ${held(minScore)}`);
  const all = args.all ?? false;
  if (typeof all !== 'boolean') throw bad(`all must be true or false, not ${held(all)}`);
  const files = docs.map((d) => ({ file: d.name, doc: d.doc }));
  const tagsOf = new Map(what === 'summary' ? [] : suggestTags(files, { top, minScore, all }).map((r) => [r.doc, r.tags]));
  const summaryOf = new Map(what === 'tags' ? [] : suggestSummaries(files, { sentences }).map((r) => [r.doc, r.summary]));
  const rows = files.map(({ file }) => ({
    name: file,
    ...(what === 'summary' ? {} : { tags: tagsOf.get(file) ?? [] }),
    ...(what === 'tags' ? {} : { summary: summaryOf.get(file) }),
  }));
  return result({ docs: rows }, false, 'suggest');
}
