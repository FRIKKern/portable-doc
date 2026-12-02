// SPDX-License-Identifier: Apache-2.0
// The strings tool: a doc's words out as XLIFF 2.0 or PO for a translation tool, and the translated file back in, as portable-doc strings does.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { LANG, applyStrings, extract, readPo, readXliff, toPo, toXliff } from '../cli/commands/strings.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const FORMATS = ['xliff', 'po'];
const OWN = { export: ['to', 'format', 'name'], import: ['file', 'lang'] };

export const stringsTool = (DOC, annotations) => ({
  name: 'strings',
  annotations,
  description:
    'Send a doc\'s words to a translation tool and put the translation back, as portable-doc strings does, so a long doc is translated in one file rather than block by block. ' +
    'action export takes to (the target language tag, such as nb or pt-BR) and format xliff (the default, XLIFF 2.0) or po, and gives { text, format, units }: text exactly what portable-doc strings export writes, one unit per text a reader sees (title, headings, paragraphs, list items, table cells, alt, caption) keyed by its JSON pointer, marks and links as placeholders; code, terminal, diff, equation and filetree blocks are left out; units the count. name sets the file name XLIFF records as original (default doc.json). ' +
    'action import takes file (the translated XLIFF or PO text) and lang (default the file\'s target language), and gives { doc, applied, untranslated: [{ id, path }], stale: [{ id }] }: doc a copy with each translation at its pointer and meta.lang set to lang, ids and structure kept; applied the units put in; untranslated each unit left in its source words (no translation, a fuzzy PO entry, or placeholders that do not match, then with why), id its pointer and path the JSON pointer of the block holding it; stale each unit whose source changed since the export, or that names no text of the doc, left alone. ' +
    'A file that is not XLIFF 2.0 or PO, or whose units name no text of the doc, is InvalidParams with the reason. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      action: { type: 'string', enum: ['export', 'import'], description: 'export the words, or import a translated file' },
      to: { type: 'string', description: 'export: the target language tag, such as nb or pt-BR' },
      format: { type: 'string', enum: FORMATS, default: 'xliff', description: 'export: xliff (XLIFF 2.0) or po' },
      name: { type: 'string', default: 'doc.json', description: 'export: the file name XLIFF records as original' },
      file: { type: 'string', description: 'import: the translated XLIFF 2.0 or PO text' },
      lang: { type: 'string', description: "import: the language of the translation, default the file's target language" },
    },
    required: ['doc', 'action'],
    additionalProperties: false,
  },
});

const langOf = (doc) => (isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en');

/** The JSON pointer of the block (an object with a type) nearest above `pointer` in `doc`; '' for the doc's own keys. */
function blockPath(doc, pointer) {
  let node = doc;
  let at = '';
  let found = '';
  for (const step of pointer.split('/').slice(1)) {
    node = node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')];
    at += `/${step}`;
    if (isMap(node) && typeof node.type === 'string') found = at;
  }
  return found;
}

function exportReply(args) {
  if (typeof args.to !== 'string' || !LANG.test(args.to)) throw bad(`export needs to, a language tag such as nb or pt-BR${typeof args.to === 'string' ? `, not ${JSON.stringify(args.to.slice(0, 40))}` : ''}`);
  const format = Object.hasOwn(args, 'format') ? args.format : 'xliff';
  if (!FORMATS.includes(format)) throw bad('format must be xliff or po');
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (typeof name !== 'string' || name === '') throw bad('name must be a file name such as guide.json');
  const units = extract(args.doc);
  const text = format === 'po' ? toPo(units, langOf(args.doc), args.to) : toXliff(units, langOf(args.doc), args.to, name);
  return { text, format, units: units.length };
}

/** The file read as XLIFF 2.0 or PO, or InvalidParams saying why it is neither. */
function readFile(text) {
  if (/^\s*(<\?xml|<xliff)/.test(text)) {
    const head = /<xliff\b[^>]*>/.exec(text)?.[0];
    if (!head) throw bad('file is XML but holds no <xliff> element; give the XLIFF 2.0 or PO file strings export wrote');
    if (!/\sversion\s*=\s*["']2\.0["']/.test(head)) throw bad('file is XLIFF but not version 2.0; strings reads XLIFF 2.0 or PO');
    return readXliff(text);
  }
  const po = readPo(text);
  if (po.entries.size === 0 && po.lang === undefined) throw bad('file is not XLIFF 2.0 or PO: it holds no <xliff> element and no msgctxt or msgid entry');
  return po;
}

function importReply(args) {
  if (typeof args.file !== 'string') throw bad('import needs file, the translated XLIFF or PO text');
  if (Object.hasOwn(args, 'lang') && (typeof args.lang !== 'string' || !LANG.test(args.lang))) throw bad('lang must be a language tag such as nb or pt-BR');
  const file = readFile(args.file.replace(/^﻿/, ''));
  const units = extract(args.doc);
  const known = new Set(units.map((u) => u.pointer));
  if (![...file.entries.keys()].some((p) => known.has(p))) throw bad(`file's ${file.entries.size} units name no text of this doc; it was exported from another doc, so export this one again`);
  const lang = Object.hasOwn(args, 'lang') ? args.lang : file.lang;
  if (typeof lang !== 'string' || !LANG.test(lang)) throw bad('file names no target language; give lang, such as nb or pt-BR');
  const got = applyStrings(args.doc, file, lang);
  const row = (id, extra) => ({ id, path: blockPath(args.doc, id), ...extra });
  const untranslated = [...got.untranslated.map((p) => row(p)), ...got.bad.map(([p, why]) => row(p, { why }))];
  const staleInDoc = got.stale.filter((p) => known.has(p)).length;
  return { doc: got.doc, applied: units.length - untranslated.length - staleInDoc, untranslated, stale: got.stale.map((id) => ({ id })) };
}

/** The strings reply for checked `args`. */
export function stringsReply(args) {
  if (args.action !== 'export' && args.action !== 'import') throw bad('action must be export or import');
  const other = args.action === 'export' ? 'import' : 'export';
  const wrong = OWN[other].find((key) => Object.hasOwn(args, key));
  if (wrong) throw bad(`${wrong} is for ${other}, not ${args.action}`);
  return args.action === 'export' ? exportReply(args) : importReply(args);
}
