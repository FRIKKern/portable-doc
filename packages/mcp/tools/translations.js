// SPDX-License-Identifier: Apache-2.0
// The translations MCP tool. tools.js lists this file as the tool translations, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { translationReport } from '../../cli/commands/translations.js';
import { MAX_OUTLINE_DOCS, named } from '../outline-sets.js';
import { DOC, LOCAL, bad, result } from '../tool-kit.js';

// A language tag as BCP 47 writes the common ones, as portable-doc translations --source takes it.
const TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

export const order = 450;
export const help = 'check docs kept in several languages for missing translations and sections a translation lacks or adds';
export const flow = 'packages/cli/commands/translations.js translationReport ─► { languages: [{ lang, done, missing, incomplete, stale }], problems }';
export const readme = `| \`translations\` | \`docs\` (1 to ${MAX_OUTLINE_DOCS} entries \`{ name, doc }\`, named as files in a folder: \`guide.json\` beside \`guide.nb.json\`, or \`en/guide.json\` beside \`nb/guide.json\`), optional \`source\` (the language translated from, default \`en\`) | \`{ languages: [{ lang, done, missing, incomplete, stale }], problems: [{ kind, lang, source, translation, lacks?, extra? }] }\`, what \`portable-doc translations --json\` prints for the same docs written as files named \`name\` outside git: for each language that has a translation, each source doc with none (missing), and each translation lacking sections the source has or holding extra ones (incomplete; headings matched by id, else by place among the headings of their level); stale is always 0, as no git history is sent |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Check 1 to ${MAX_OUTLINE_DOCS} PortableDocs kept in several languages, as portable-doc translations --json does for the same docs written as files named name, outside git. ` +
    'Names say the language: guide.nb.json beside guide.json, or top-level folders named by language tags, en/guide.json beside nb/guide.json. ' +
    'Gives { languages: [{ lang, done, missing, incomplete, stale }], problems: [{ kind, lang, source, translation, lacks, extra }] }: for each language with a translation, ' +
    'kind missing for a source doc with no translation, incomplete for one lacking sections the source has (lacks) or holding extra ones (extra), headings matched by id, else by place among the headings of their level. ' +
    'stale is always 0: no git history is sent. Nothing is read from disk.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_OUTLINE_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s path in the folder, which names its language, such as guide.nb.json or nb/guide.json' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs of the folder, sources and translations, each under its path',
      },
      source: { type: 'string', minLength: 1, description: 'The language tag the others are translated from, such as en or pt-BR; en by default' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const docs = named(args.docs, size);
  const source = Object.hasOwn(args, 'source') ? args.source : 'en';
  if (typeof source !== 'string' || !TAG.test(source)) throw bad('source must be a language tag such as en or pt-BR');
  const { languages, problems } = translationReport(docs, source);
  return result({ languages, problems }, false, 'translations');
}
