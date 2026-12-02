// The strings tool: a doc's words out as XLIFF 2.0 or PO, as portable-doc strings export writes them, and a translated file back in.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { LANG, applyStrings, extract, readPo, readXliff, toPo, toXliff } from '../cli/commands/strings.js';

const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };
const ACTIONS = ['export', 'import'];
const FORMATS = ['xliff', 'po'];

export const STRINGS_TOOL = {
  name: 'strings',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  description:
    'Send a doc\'s words to a translation tool and put the translation back, as portable-doc strings does; for a long doc, in place of a set-text op per block. ' +
    'action export, with to (a language tag such as nb or pt-BR) and format xliff (the default) or po, gives { text, format, units }: text exactly what portable-doc strings export writes, one unit per text a reader sees (title, headings, paragraphs, list items, table cells, alt, caption) keyed by its JSON pointer, marks and links as placeholders; code, terminal, diff, equation and filetree blocks are left out. ' +
    'action import, with file (the translated XLIFF 2.0 or PO text) and lang (default the file\'s target language), gives { doc, applied, untranslated: [{ id, path }], stale: [{ id, path }], bad: [{ id, path, reason }] }: ' +
    'doc a copy with each translation at its pointer and meta.lang set, ids and structure kept; a unit left empty keeps its source words and is untranslated, one whose source changed since the export is stale, one with placeholders that do not match is bad; id is the block holding the text, or null. ' +
    'A file that is not XLIFF 2.0 or PO, one whose units match no text of the doc (exported from another doc), or a translation that does not validate is InvalidParams with the reason. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ACTIONS, description: 'export the words, or import a translated file' },
      doc: DOC,
      to: { type: 'string', description: 'export: the target language tag, such as nb or pt-BR' },
      format: { type: 'string', enum: FORMATS, default: 'xliff', description: 'export: xliff (XLIFF 2.0) or po (gettext PO)' },
      name: { type: 'string', default: 'doc.json', description: "export: the doc's file name, written as the XLIFF file's original" },
      file: { type: 'string', description: 'import: the translated XLIFF 2.0 or PO text' },
      lang: { type: 'string', description: "import: the language the translation is in (default the file's target language); becomes meta.lang" },
    },
    required: ['action', 'doc'],
    additionalProperties: false,
  },
};

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const only = (args, keys, action) => {
  const extra = keys.find((k) => Object.hasOwn(args, k));
  if (extra) throw bad(`${extra} is for ${action === 'export' ? 'import' : 'export'}, not ${action}`);
};
const tag = (v, name) => {
  if (typeof v !== 'string' || !LANG.test(v)) throw bad(`${name} must be a language tag such as nb or pt-BR, got ${JSON.stringify(v)?.slice(0, 60)}`);
  return v;
};

/** The id of the deepest block on the way to `pointer` in `doc`, or null (the title, a block with no id). */
function idAt(doc, pointer) {
  let node = doc;
  let id = null;
  for (const step of pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    node = node?.[step];
    if (isMap(node) && typeof node.type === 'string' && typeof node.id === 'string' && node.id !== '') id = node.id;
  }
  return id;
}

function exportStrings(args) {
  only(args, ['file', 'lang'], 'export');
  if (!Object.hasOwn(args, 'to')) throw bad('export needs to, the target language tag');
  const to = tag(args.to, 'to');
  const format = Object.hasOwn(args, 'format') ? args.format : 'xliff';
  if (!FORMATS.includes(format)) throw bad(`format must be xliff or po, got ${JSON.stringify(format)?.slice(0, 60)}`);
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (typeof name !== 'string' || name === '') throw bad('name must be a file name');
  if (format === 'po' && Object.hasOwn(args, 'name')) throw bad('name is for format xliff, the file\'s original');
  const { doc } = args;
  const from = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en';
  const units = extract(doc);
  return { text: format === 'po' ? toPo(units, from, to) : toXliff(units, from, to, name), format, units: units.length };
}

function importStrings(args) {
  only(args, ['to', 'format', 'name'], 'import');
  if (typeof args.file !== 'string') throw bad('import needs file, the translated XLIFF or PO text');
  const text = args.file.replace(/^﻿/, '');
  let file;
  if (/^\s*(<\?xml|<xliff)/.test(text)) {
    const version = /<xliff\b[^>]*\sversion\s*=\s*["']([^"']*)["']/.exec(text)?.[1];
    if (version !== '2.0') throw bad(version === undefined ? 'file is XML but not XLIFF 2.0: it has no <xliff version="2.0">' : `file is XLIFF ${version}; strings reads XLIFF 2.0`);
    file = readXliff(text);
  } else {
    if (!/^msgid\s+"/m.test(text)) throw bad('file is not XLIFF 2.0 or PO: it has no <xliff> and no msgid');
    file = readPo(text);
  }
  if (file.entries.size === 0) throw bad('file holds no units; export the doc again');
  const lang = Object.hasOwn(args, 'lang') ? tag(args.lang, 'lang') : file.lang;
  if (lang === undefined) throw bad('file names no target language; give lang');
  tag(lang, "the file's target language");
  const { doc } = args;
  const result = applyStrings(doc, file, lang);
  const known = new Set(extract(doc).map((u) => u.pointer));
  const stale = new Set(result.stale);
  const matched = [...file.entries.keys()].filter((p) => known.has(p) && !stale.has(p)).length;
  if (matched === 0) throw bad(`none of the file's ${file.entries.size} units matches a text of this doc by its pointer and source words; it was exported from another doc, or the doc changed since; export again`);
  const checked = validate(result.doc);
  if (!checked.ok) throw bad(`the translated doc does not validate: ${checked.errors.slice(0, 3).map((e) => `${e.code} at ${e.path}`).join('; ')}`);
  const row = (path) => ({ id: idAt(doc, path), path });
  const left = new Set([...result.untranslated, ...result.stale, ...result.bad.map(([p]) => p)]);
  return {
    doc: result.doc,
    applied: [...known].filter((p) => !left.has(p)).length,
    untranslated: result.untranslated.map(row),
    stale: result.stale.map(row),
    bad: result.bad.map(([path, reason]) => ({ ...row(path), reason })),
  };
}

/** The strings reply for args already checked to hold a doc. */
export function strings(args) {
  if (!ACTIONS.includes(args.action)) throw bad(`action must be export or import, got ${JSON.stringify(args.action)?.slice(0, 60)}`);
  return args.action === 'export' ? exportStrings(args) : importStrings(args);
}
