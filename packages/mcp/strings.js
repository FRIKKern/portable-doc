// SPDX-License-Identifier: Apache-2.0
// The strings tool: a doc's words out as XLIFF 2.0 or PO, and a translated file back in, as portable-doc strings does.

import { validate } from '@portable-doc/validate';
import { LANG, applyStrings, extract, readPo, readXliff, toPo, toXliff } from '../cli/commands/strings.js';
import { argumentText, bad, isMap } from './tool-kit.js';
const FORMATS = ['xliff', 'po'];
const NAME = 'doc.json';

export const stringsTool = (DOC, annotations) => ({
  name: 'strings',
  annotations,
  description:
    "Export a PortableDoc's words for a translation tool, or put a translated file back, as portable-doc strings does; the way to translate a long doc in one go. " +
    'action export takes doc, to (a language tag such as nb or pt-BR) and format xliff (default) or po, and gives { text, format, units }: text exactly what portable-doc strings export writes for the doc saved as name (default doc.json), one unit per text a reader sees keyed by its JSON pointer, marks and links as placeholders, code, terminal, diff, equation and filetree blocks left out; units how many. ' +
    "action import takes doc, file (the translated XLIFF 2.0 or PO text) and lang (else the file's target language), and gives { doc, applied, untranslated: [{ id, path }], stale: [{ id }], bad: [{ id, reason }] }: doc with each translation at its pointer and meta.lang set, ids and structure kept; applied how many units were put in; untranslated the units with no translation, which keep their source words, path the text's pointer and id the id of the block holding it, or null; stale the units whose source changed since export or that name nothing in the doc, id the pointer the file names; bad the units whose placeholders do not match, which keep their source words. " +
    'A file that is not XLIFF 2.0 or PO, or whose units name no text of the doc, is InvalidParams saying so; a translated doc that would not validate is a tool error with the validator\'s errors. The doc sent is not changed.',
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['export', 'import'], description: 'export writes the doc\'s words as a file; import puts a translated file back' },
      doc: DOC,
      to: { type: 'string', description: 'export: the language to translate into, a tag such as nb or pt-BR' },
      format: { type: 'string', enum: FORMATS, default: 'xliff', description: 'export: xliff (XLIFF 2.0) or po (gettext PO)' },
      name: { type: 'string', default: NAME, description: "export: the doc's file name, written as the XLIFF file's original, as the CLI writes the file it read" },
      file: { type: 'string', description: 'import: the translated XLIFF 2.0 or PO text' },
      lang: { type: 'string', description: "import: the doc's new language, set as meta.lang (default: the file's target language)" },
    },
    required: ['action', 'doc'],
    additionalProperties: false,
  },
});

const only = (args, action, keys) => {
  const wrong = keys.find((k) => Object.hasOwn(args, k));
  if (wrong) throw bad(`${wrong} applies only to action ${action === 'export' ? 'import' : 'export'}`);
};
const langOf = (v, key) => {
  if (typeof v !== 'string' || !LANG.test(v)) throw bad(`${key} must be a language tag such as nb or pt-BR, got ${JSON.stringify(argumentText(v).slice(0, 40))}`);
  return v;
};

/** Export for checked `args`: { text, format, units }, the text portable-doc strings export writes. */
function exportWords(args) {
  only(args, 'export', ['file', 'lang']);
  const to = langOf(args.to, 'to');
  const format = Object.hasOwn(args, 'format') ? args.format : 'xliff';
  if (!FORMATS.includes(format)) throw bad(`format must be one of ${FORMATS.join(', ')}`, 'unknown_format');
  const name = Object.hasOwn(args, 'name') ? args.name : NAME;
  if (typeof name !== 'string' || name === '') throw bad('name must be a file name such as guide.json');
  if (format !== 'xliff' && Object.hasOwn(args, 'name')) throw bad('name applies only to format xliff');
  const { doc } = args;
  const from = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en';
  const units = extract(doc);
  const text = format === 'po' ? toPo(units, from, to) : toXliff(units, from, to, name.split(/[\\/]/).pop());
  return { text, format, units: units.length };
}

/** The id of the deepest block on `pointer`'s way through `doc`, or null. */
function blockId(doc, pointer) {
  let node = doc;
  let id = null;
  for (const key of pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    node = node?.[key];
    if (isMap(node) && typeof node.type === 'string') id = typeof node.id === 'string' ? node.id : null;
  }
  return id;
}

// An XLIFF 2.0 file: some <xliff tag, before its first >, holds version="2.x". The one regex
// /<xliff\b[^>]*\sversion\s*=\s*["']2\.[0-9]+["']/ read from every <xliff to the next >, a square
// for many <xliff and no >. Each tag is read here once, and the version is searched for only from
// where the last search stopped, so a whole file is one pass. A version match holds no > and no <,
// so the first one at or after a tag's name lies inside the tag exactly when it starts before its >.
const XLIFF_TAG = /<xliff\b/g;
const XLIFF_VERSION = /\sversion\s*=\s*["']2\.[0-9]+["']/g;
function isXliff2(text) {
  let version = null;
  XLIFF_TAG.lastIndex = 0;
  for (let tag; (tag = XLIFF_TAG.exec(text)); ) {
    const from = tag.index + 6;
    if (version === null || version.index < from) {
      XLIFF_VERSION.lastIndex = from;
      version = XLIFF_VERSION.exec(text);
      if (version === null) return false;
    }
    const end = text.indexOf('>', from);
    if (end === -1 || version.index < end) return true;
    XLIFF_TAG.lastIndex = end;
  }
  return false;
}

/** Import for checked `args`: { ok, value }, value the translated doc and what was left, or the validator's errors. */
function importWords(args) {
  only(args, 'import', ['to', 'format', 'name']);
  if (typeof args.file !== 'string') throw bad('file must be the translated XLIFF 2.0 or PO text');
  const text = args.file.replace(/^﻿/, '');
  let file;
  if (/^\s*(<\?xml|<xliff)/.test(text)) {
    if (!isXliff2(text)) throw bad('file is XML but not XLIFF 2.0; export again with format xliff');
    file = readXliff(text);
  } else if (/^msgid\s+"/m.test(text)) file = readPo(text);
  else throw bad('file is not XLIFF 2.0 or PO; give the text strings export wrote, translated');
  const units = extract(args.doc);
  const known = new Set(units.map((u) => u.pointer));
  if (![...file.entries.keys()].some((p) => known.has(p))) throw bad('file has no unit that names a text of this doc; it was exported from another doc, so export this one again');
  const lang = Object.hasOwn(args, 'lang') ? langOf(args.lang, 'lang') : file.lang;
  if (lang === undefined || !LANG.test(lang)) throw bad('file names no target language; give lang');
  const result = applyStrings(args.doc, file, lang);
  const left = result.untranslated.length + result.bad.length + result.stale.filter((p) => known.has(p)).length;
  const checked = validate(result.doc);
  if (!checked.ok) {
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: 'the translated doc does not validate; explain turns the errors into words', errors: checked.errors, ...more } };
  }
  return {
    ok: true,
    value: {
      doc: result.doc,
      applied: units.length - left,
      untranslated: result.untranslated.map((path) => ({ id: blockId(args.doc, path), path })),
      stale: result.stale.map((id) => ({ id })),
      bad: result.bad.map(([id, reason]) => ({ id, reason })),
    },
  };
}

/** The strings reply for `args` with a checked doc: { ok, value }. */
export function stringsReply(args) {
  if (args.action === 'export') return { ok: true, value: exportWords(args) };
  if (args.action === 'import') return importWords(args);
  throw bad('action must be export or import');
}
