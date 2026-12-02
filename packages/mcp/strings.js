// SPDX-License-Identifier: Apache-2.0
// The strings tool: a doc's words out as XLIFF 2.0 or PO for a translation tool, and the translated file back, as portable-doc strings does.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { LANG, applyStrings, exportText, extract, readFile } from '../cli/commands/strings.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const FORMATS = ['xliff', 'po'];
const ONLY = { export: ['to', 'format', 'name'], import: ['file', 'lang'] };

export const stringsTool = (DOC, annotations) => ({
  name: 'strings',
  annotations,
  description:
    'Send a doc\'s words to a translation tool and take the translation back, as portable-doc strings does, for a long doc or a team that translates in Weblate, Crowdin, Poedit or Lokalise. ' +
    'action export, with to (a language tag such as nb or pt-BR) and optional format xliff (default) or po, gives { text, format, units }: text exactly what portable-doc strings export writes, one unit per text a reader sees keyed by its JSON pointer, marks and links as placeholders, code, terminal, diff, equation and filetree blocks left out; units the count. ' +
    'name is the file name XLIFF\'s original attribute holds (default doc.json). ' +
    'action import, with file (the translated XLIFF or PO text) and optional lang (default the file\'s target language), gives { doc, applied, untranslated: [{ id, path }], stale: [{ id, path }], bad: [{ id, path, reason }] }: doc the translated copy with meta.lang set, ids and structure kept; applied how many units were put in; ' +
    'untranslated the units with no translation, stale those whose source changed since export or that name no text of the doc, bad those whose placeholders do not match, each keeping its source words; id the block holding it (null when it has none), path its JSON pointer. ' +
    'A file that is not XLIFF 2.0 or PO, or none of whose units match a text of the doc, is InvalidParams; a translated doc that does not validate is a tool error with its errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      action: { type: 'string', enum: ['export', 'import'], description: 'export the words, or import a translated file' },
      to: { type: 'string', minLength: 1, description: 'export: the target language tag, as portable-doc strings export --to' },
      format: { type: 'string', enum: FORMATS, default: 'xliff', description: 'export: xliff or po, as --format' },
      name: { type: 'string', minLength: 1, default: 'doc.json', description: "export: the doc's file name, XLIFF's original attribute" },
      file: { type: 'string', description: 'import: the translated XLIFF 2.0 or PO text' },
      lang: { type: 'string', minLength: 1, description: "import: the language to set as meta.lang; default the file's target language" },
    },
    required: ['doc', 'action'],
    additionalProperties: false,
  },
});

const langOf = (key, v) => {
  if (typeof v !== 'string' || !LANG.test(v)) throw bad(`${key} takes a language tag such as nb or pt-BR, not ${JSON.stringify(String(v).slice(0, 40))}`);
  return v;
};

/** The id of the block that holds `pointer` in `doc`: the innermost map on the way with a type and a string id, else null. */
function idAt(doc, pointer) {
  let node = doc;
  let id = null;
  for (const step of pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (isMap(node) && typeof node.type === 'string' && typeof node.id === 'string') id = node.id;
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, step)) break;
    node = node[step];
  }
  return id;
}

/** The strings reply for checked `args`: { ok, value }, ok false for a translated doc that does not validate. */
export function stringsReply(args) {
  const { action } = args;
  if (!Object.hasOwn(ONLY, action)) throw bad('action must be export or import');
  const other = ONLY[action === 'export' ? 'import' : 'export'].find((k) => Object.hasOwn(args, k));
  if (other) throw bad(`${other} is for action ${action === 'export' ? 'import' : 'export'}, not ${action}`);
  // A blocks array is the doc { blocks }, so pointers match portable-doc strings on a file holding it.
  const doc = Array.isArray(args.doc) ? { blocks: args.doc } : args.doc;
  if (action === 'export') {
    if (!Object.hasOwn(args, 'to')) throw bad('export needs to, the target language tag such as nb or pt-BR');
    const to = langOf('to', args.to);
    const format = Object.hasOwn(args, 'format') ? args.format : 'xliff';
    if (!FORMATS.includes(format)) throw bad('format must be xliff or po');
    const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
    if (typeof name !== 'string' || name === '') throw bad('name must be a file name such as guide.json');
    return { ok: true, value: { ...exportText(doc, format, to, name), format } };
  }
  if (typeof args.file !== 'string') throw bad('import needs file, the translated XLIFF or PO text');
  const text = args.file.replace(/^﻿/, '');
  if (/^\s*(<\?xml|<xliff)/.test(text) ? !/<xliff\b[^>]*\sversion\s*=\s*["']2\.0["']/.test(text) : !/^\s*msgid\s+"/m.test(text)) {
    throw bad('file is not XLIFF 2.0 (an <xliff version="2.0"> root) or gettext PO (msgid lines); send the file strings export wrote, translated');
  }
  const file = readFile(text);
  const lang = Object.hasOwn(args, 'lang') ? langOf('lang', args.lang) : file.lang;
  if (lang === undefined || !LANG.test(lang)) throw bad('file names no target language; give lang');
  const result = applyStrings(doc, file, lang);
  const known = new Set(extract(doc).map((u) => u.pointer));
  const stale = new Set(result.stale);
  const matched = [...file.entries.keys()].filter((p) => known.has(p) && !stale.has(p)).length;
  if (matched === 0) {
    throw bad(`none of the file's ${file.entries.size} units matches a text of this doc by pointer and source words: it was exported from another doc, or before this one changed; call strings with action export on this doc`);
  }
  const row = (path) => ({ id: idAt(doc, path), path });
  const value = {
    doc: result.doc,
    applied: known.size - result.untranslated.length - result.bad.length - result.stale.filter((p) => known.has(p)).length,
    untranslated: result.untranslated.map(row),
    stale: result.stale.map(row),
    bad: result.bad.map(([path, reason]) => ({ ...row(path), reason })),
  };
  const checked = validate(result.doc);
  if (!checked.ok) return { ok: false, value: { error: 'the translated doc does not validate; nothing was put in', errors: checked.errors } };
  return { ok: true, value };
}
