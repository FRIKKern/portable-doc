// SPDX-License-Identifier: Apache-2.0
// The strings MCP tool. tools.js lists this file as the tool strings, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { stringsReply, stringsTool } from '../strings.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 230;
export const help = 'export a doc\'s words as XLIFF or PO, and put a translated file back';
export const flow = 'strings.js ─► packages/cli/commands/strings.js extract + toXliff/toPo, readXliff/readPo + applyStrings on a copy ─► { text, format, units } or { doc, applied, untranslated, stale, bad }';
export const readme = '| `strings` | `action` (`export` or `import`), `doc`; export: `to` (a language tag such as `nb` or `pt-BR`), optional `format`: `xliff` (default) or `po`, optional `name` for `xliff` (default `doc.json`); import: `file` (the translated XLIFF 2.0 or PO text), optional `lang` (default the file\'s target language) | export gives `{ text, format, units }`: `text` exactly what `portable-doc strings export --to <to> --format <format>` writes for the doc saved as `name`, one unit per text a reader sees keyed by its JSON pointer, marks and links as placeholders, code, terminal, diff, equation and filetree blocks left out, and `units` how many; import gives `{ doc, applied, untranslated: [{ id, path }], stale: [{ id }], bad: [{ id, reason }] }`, as `portable-doc strings import` does, on a copy: `doc` with each translation at its pointer and `meta.lang` set, ids and structure kept, `applied` how many units went in, `untranslated` the units with no translation (source words kept; `path` the text\'s pointer, `id` the id of the block holding it, or `null`), `stale` the units whose source changed since export or that name nothing in the doc (`id` the pointer the file names), `bad` the units whose placeholders do not match (source words kept); a `file` that is not XLIFF 2.0 or PO, or whose units name no text of the doc, is `InvalidParams` saying so, and a translated doc that would not validate is a tool error `{ error, errors, more }` |';

export const schema = stringsTool(DOC, LOCAL);

export function handler(args, size) {
  checkDoc(args.doc, size);
  const reply = stringsReply(args);
  return result(reply.value, !reply.ok, 'strings');
}
