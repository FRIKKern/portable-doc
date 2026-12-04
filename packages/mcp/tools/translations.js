// SPDX-License-Identifier: Apache-2.0
// The translations MCP tool. tools.js lists this file as the tool translations, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { LANG } from '../../cli/commands/strings.js';
import { LAYOUTS, translationsReport } from '../../cli/commands/translations.js';
import { clip } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_TRANSLATIONS_DOCS = 1000;

export const order = 307;
export const help = 'pair docs with their translations and list the missing ones and the sections a translation lacks or has extra';
export const flow = 'packages/cli/commands/translations.js translationsReport, with no git ─► { languages, problems }';
export const readme = `| \`translations\` | \`docs\` (1 to ${MAX_TRANSLATIONS_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide.nb.json\` or \`nb/guide.json\`), optional \`source\` (the source language tag, default \`en\`), optional \`layout\` (\`suffix\` or \`folders\`, default found from the names) | \`{ languages: [{ lang, done, missing, incomplete, stale }], problems: [{ kind, lang, source, translation, lacks, extra }] }\`, as \`portable-doc translations --json\` gives for the same docs written as files named \`name\`, with no git so nothing stale: each source doc paired with \`guide.<lang>.json\` beside it, or with \`<lang>/guide.json\` when the names hold a \`<source>/\` folder; \`missing\` a translation absent for a language other docs have, \`incomplete\` one whose headings, matched by id, else by place among those of the same level, leave some of the source's out (\`lacks\`) or add some (\`extra\`), each \`{ id, level, text }\`; a \`docs\` entry that is not a doc, a name that is not a relative \`.json\` path or a name used twice is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Pair 1 to ${MAX_TRANSLATIONS_DOCS} PortableDocs, each sent as { name, doc }, with their translations and list what is missing, as portable-doc translations --json does for the same docs written as files named name, without git (so nothing is stale). ` +
    'A source doc guide.json pairs with guide.nb.json and guide.de.json beside it; when the names hold a folder named by the source language, en/guide.json pairs with nb/guide.json instead (layout sets either). ' +
    'Gives { languages: [{ lang, done, missing, incomplete, stale }], problems: [{ kind, lang, source, translation, lacks, extra }] }: kind missing for a translation absent for a language other docs have, ' +
    'incomplete for one whose headings, matched by id, else by place among those of the same level, leave out some of the source\'s (lacks) or add some (extra), each { id, level, text }.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_TRANSLATIONS_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s relative path, such as guide.nb.json or nb/guide.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The source docs and their translations',
      },
      source: { type: 'string', minLength: 1, default: 'en', description: 'The source language tag, such as en or pt-BR' },
      layout: { enum: LAYOUTS, description: 'suffix (guide.nb.json beside guide.json) or folders (nb/guide.json beside en/guide.json); default found from the names' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TRANSLATIONS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TRANSLATIONS_DOCS} { name, doc } entries`);
  const byName = new Map();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${JSON.stringify(clip(key))}; it takes name, doc`);
    const { name } = entry;
    if (typeof name !== 'string' || !/\.json$/.test(name) || name.startsWith('/') || name.split('/').some((part) => part === '' || part === '.' || part === '..')) throw bad(`docs[${i}].name must be a relative .json path such as guide.nb.json, not ${JSON.stringify(clip(String(name)))}`);
    if (byName.has(name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(name))} is already the name of an earlier doc; give each doc its own name`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
    byName.set(name, entry.doc);
  });
  const source = args.source ?? 'en';
  if (typeof source !== 'string' || !LANG.test(source)) throw bad(`source must be a language tag such as en or pt-BR, not ${JSON.stringify(clip(String(source)))}`);
  if (args.layout !== undefined && !LAYOUTS.includes(args.layout)) throw bad(`layout must be suffix or folders, not ${JSON.stringify(clip(String(args.layout)))}`);
  return result(translationsReport(byName, { source, layout: args.layout }), false, 'translations');
}
