// SPDX-License-Identifier: Apache-2.0
// The strings tool: a doc's words out as XLIFF 2.0 or PO, and a translated file back in, as portable-doc strings does.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { LANG, applyStrings, extract, readPo, readXliff, toPo, toXliff } from '../cli/commands/strings.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The file name the export's XLIFF names as its original, where portable-doc strings writes the doc's own.
export const ORIGINAL = 'doc.json';
const OWN = { export: ['to', 'format'], import: ['file', 'lang'] };

export const stringsTool = (DOC, annotations) => ({
  name: 'strings',
  annotations,
  description:
    "Send a doc's words to a translation tool and put the translation back, as portable-doc strings does; for a long doc this beats rewording it block by block. " +
    `action export (doc, to, format xliff or po, default xliff) gives { text, format, units }: text exactly what portable-doc strings export --to <to> writes for a file named ${ORIGINAL}, one unit per text a reader sees (title, headings, paragraphs, list items, table cells, alt, caption) keyed by its JSON pointer; code, terminal, diff, equation and filetree blocks are left out; marks, links and inline nodes are placeholders (<pc>/<ph> in XLIFF, <1>…</1> and <2/> in PO) to keep in the translation; units counts them. ` +
    "action import (doc, file the translated XLIFF 2.0 or PO text, lang the target language, else the file's) gives { doc, applied, untranslated: [{ id, path }], stale: [{ id, path }], bad: [{ id, path, reason }] }: doc the translated copy with meta.lang set and ids and structure kept, applied how many units were put in, " +
    'path the JSON pointer of each unit and id the id of the block it sits in, or null: untranslated units (no or an empty translation, a fuzzy PO entry) and bad ones (placeholders that do not match) keep their source words, and stale ones (source changed since export, or no longer in the doc) are left alone. ' +
    'A file that is not XLIFF 2.0 or PO, or whose units name no text of the doc, is InvalidParams. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['export', 'import'], description: 'export the words, or import a translated file' },
      doc: DOC,
      to: { type: 'string', description: 'export: the target language tag, such as nb or pt-BR, as portable-doc strings export --to' },
      format: { type: 'string', enum: ['xliff', 'po'], default: 'xliff', description: 'export: xliff (XLIFF 2.0) or po (gettext PO), as --format' },
      file: { type: 'string', description: 'import: the translated XLIFF 2.0 or PO text' },
      lang: { type: 'string', description: "import: the language tag to set as meta.lang, else the file's target language, as --to" },
    },
    required: ['action', 'doc'],
    additionalProperties: false,
  },
});

const langOf = (value, key) => {
  if (typeof value !== 'string' || !LANG.test(value)) throw bad(`${key} takes a language tag such as nb or pt-BR, not ${JSON.stringify(String(value).slice(0, 40))}`);
  return value;
};

// The id of the deepest block on `pointer` that the doc holds, or null.
function idAt(doc, pointer) {
  let node = doc;
  let id = null;
  for (const key of pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (!(isMap(node) || Array.isArray(node)) || !Object.hasOwn(node, key)) break;
    node = node[key];
    if (isMap(node) && typeof node.type === 'string' && typeof node.id === 'string' && node.id !== '') id = node.id;
  }
  return id;
}

function readFile(text) {
  const body = text.replace(/^﻿/, '');
  if (/^\s*(<\?xml|<xliff)/.test(body)) {
    const head = /<xliff\b[^>]*>/.exec(body)?.[0] ?? '';
    if (!/\sversion\s*=\s*["']2\.\d+["']/.test(head)) throw bad('file is XML but not XLIFF 2.0: give the XLIFF 2.0 or PO that strings export gave');
    return readXliff(body);
  }
  if (!/^msg(ctxt|id)\s+"/m.test(body)) throw bad('file is not XLIFF 2.0 or PO: give the text strings export gave, translated');
  return readPo(body);
}

/** The strings reply for checked `args`: export { text, format, units }, import { doc, applied, untranslated, stale, bad }. */
export function stringsReply(args) {
  const { action } = args;
  if (action !== 'export' && action !== 'import') throw bad('action must be export or import');
  const other = OWN[action === 'export' ? 'import' : 'export'].find((k) => Object.hasOwn(args, k));
  if (other) throw bad(`${other} is for action ${action === 'export' ? 'import' : 'export'}, not ${action}`);
  const { doc } = args;
  if (action === 'export') {
    if (!Object.hasOwn(args, 'to')) throw bad('export needs to, the target language such as nb');
    const to = langOf(args.to, 'to');
    const format = Object.hasOwn(args, 'format') ? args.format : 'xliff';
    if (format !== 'xliff' && format !== 'po') throw bad('format must be xliff or po');
    const from = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en';
    const units = extract(doc);
    return { text: format === 'po' ? toPo(units, from, to) : toXliff(units, from, to, ORIGINAL), format, units: units.length };
  }
  if (typeof args.file !== 'string') throw bad('import needs file, the translated XLIFF or PO text');
  const file = readFile(args.file);
  const known = new Set(extract(doc).map((u) => u.pointer));
  if (![...file.entries.keys()].some((p) => known.has(p))) {
    throw bad(`file's ${file.entries.size} units name no text of this doc; export it from this doc with action export`);
  }
  const lang = Object.hasOwn(args, 'lang') ? langOf(args.lang, 'lang') : file.lang;
  if (lang === undefined || !LANG.test(lang)) throw bad('file names no target language; give lang, such as nb');
  const out = applyStrings(doc, file, lang);
  const row = (path) => ({ id: idAt(doc, path), path });
  const left = out.untranslated.length + out.bad.length + out.stale.filter((p) => known.has(p)).length;
  return {
    doc: out.doc,
    applied: known.size - left,
    untranslated: out.untranslated.map(row),
    stale: out.stale.map(row),
    bad: out.bad.map(([path, reason]) => ({ ...row(path), reason })),
  };
}
