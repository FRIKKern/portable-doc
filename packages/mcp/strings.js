// SPDX-License-Identifier: Apache-2.0
// The strings tool: a doc's words out as XLIFF 2.0 or PO, and a translated file back in, as portable-doc strings does.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { LANG, applyStrings, exportStrings, extract, readStrings } from '../cli/commands/strings.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unstep = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };

export const STRINGS_TOOL = {
  name: 'strings',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  description:
    "Send a doc's words to a translation tool and put the translation back, as portable-doc strings does; for a long doc, in place of set-text block by block. " +
    'action export takes doc, to (a language tag such as nb or pt-BR) and format xliff (the default, XLIFF 2.0) or po, and gives { text, format, units }: text exactly what portable-doc strings export writes, ' +
    'one unit per text a reader sees (title, headings, paragraphs, list items, table cells, alt, caption) keyed by its JSON pointer; code, terminal, diff, equation and filetree blocks are left out; marks and links are placeholders to keep. ' +
    "action import takes doc, file (the translated XLIFF or PO text) and lang (else the file's target language), and gives { doc, applied, untranslated: [{ id, path }], stale: [{ id, path }], bad: [{ id, path, reason }] }: " +
    "doc a copy with each translation at its pointer and meta.lang set, ids and structure kept; applied how many units were put in; untranslated the units with no translation, stale those whose source changed since export or that the doc no longer holds, bad those whose placeholders do not match, each keeping its source words; id the block's id, or null. " +
    'A file that is not XLIFF 2.0 or PO, or whose units name no text of this doc, is refused with the reason.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['export', 'import'] },
      doc: DOC,
      to: { type: 'string', description: 'export: the target language tag, such as nb or pt-BR' },
      format: { type: 'string', enum: ['xliff', 'po'], default: 'xliff', description: 'export: xliff (XLIFF 2.0) or po (gettext PO)' },
      name: { type: 'string', default: 'doc.json', description: "export: the doc's file name, XLIFF's original attribute, as the CLI writes it" },
      file: { type: 'string', description: 'import: the translated XLIFF 2.0 or PO text' },
      lang: { type: 'string', description: "import: the language the doc is now in, set as meta.lang; default the file's target language" },
    },
    required: ['action', 'doc'],
    additionalProperties: false,
  },
};

const EXPORT_ONLY = ['to', 'format', 'name'];
const IMPORT_ONLY = ['file', 'lang'];

/** The id of the deepest block on the way to `pointer` in `doc`, or null. */
function blockId(doc, pointer) {
  let node = doc;
  let id = null;
  for (const key of pointer.split('/').slice(1).map(unstep)) {
    node = isMap(node) || Array.isArray(node) ? node[key] : undefined;
    if (isMap(node) && typeof node.type === 'string') id = typeof node.id === 'string' && node.id !== '' ? node.id : null;
  }
  return id;
}

function exportReply(args) {
  const wrong = IMPORT_ONLY.find((k) => Object.hasOwn(args, k));
  if (wrong) throw bad(`${wrong} is for import; export takes to, format and name`);
  if (typeof args.to !== 'string' || !LANG.test(args.to)) throw bad(`export needs to, a language tag such as nb or pt-BR${args.to === undefined ? '' : `, not ${JSON.stringify(String(args.to).slice(0, 40))}`}`);
  const format = Object.hasOwn(args, 'format') ? args.format : 'xliff';
  if (format !== 'xliff' && format !== 'po') throw bad('format must be xliff or po');
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (typeof name !== 'string' || name === '') throw bad('name must be a file name such as guide.json');
  const { text, units } = exportStrings(args.doc, args.to, format, name);
  return { text, format, units };
}

function importReply(args) {
  const wrong = EXPORT_ONLY.find((k) => Object.hasOwn(args, k));
  if (wrong) throw bad(`${wrong} is for export; import takes file and lang`);
  if (typeof args.file !== 'string') throw bad('import needs file, the translated XLIFF or PO text');
  const text = args.file.replace(/^﻿/, '');
  const xliff = /^\s*(<\?xml|<xliff)/.test(text);
  if (xliff && !/<xliff\b[^>]*\sversion\s*=\s*["']2\.0["']/.test(text)) throw bad('file is XML but not XLIFF 2.0 (<xliff version="2.0">); export again with format xliff');
  if (!xliff && !/^\s*msgid\s+"/m.test(text)) throw bad('file is neither XLIFF 2.0 nor gettext PO; give the text strings export gave, translated');
  const file = readStrings(text);
  const known = new Set(extract(args.doc).map((u) => u.pointer));
  if (![...file.entries.keys()].some((p) => known.has(p))) throw bad(`file's ${file.entries.size} units name no text of this doc; it was exported from another doc, or the doc has changed past it`);
  const lang = Object.hasOwn(args, 'lang') ? args.lang : file.lang;
  if (lang === undefined) throw bad('file names no target language; give lang');
  if (typeof lang !== 'string' || !LANG.test(lang)) throw bad('lang must be a language tag such as nb or pt-BR');
  const got = applyStrings(args.doc, file, lang);
  const row = (path) => ({ id: blockId(args.doc, path), path });
  const missed = new Set([...got.untranslated, ...got.stale, ...got.bad.map(([p]) => p)]);
  return {
    doc: got.doc,
    applied: [...known].filter((p) => !missed.has(p)).length,
    untranslated: got.untranslated.map(row),
    stale: got.stale.map(row),
    bad: got.bad.map(([path, reason]) => ({ ...row(path), reason })),
  };
}

/** The strings reply for a checked doc; a refusal is InvalidParams with the reason. */
export function strings(args) {
  if (args.action === 'export') return exportReply(args);
  if (args.action === 'import') return importReply(args);
  throw bad('action must be export or import');
}
