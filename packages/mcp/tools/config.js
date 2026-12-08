// SPDX-License-Identifier: Apache-2.0
// The config MCP tool. tools.js lists this file as the tool config, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { settingsOf } from '../../cli/commands/config.js';
import { withSources } from '../../cli/config-extends.js';
import { parseConfig } from '../../cli/config-parse.js';
import { shown } from '../../cli/shown.js';
import { UsageError } from '../../cli/usage-error.js';
import { clip } from '../../cli/doc-section.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

export const order = 430;
export const help = 'give the effective settings of a portable-doc.json and the files it extends, each with its source';
export const flow = 'packages/cli/config-extends.js withSources + commands/config.js settingsOf ─► { settings: [{ key, value, source }], errors }';
export const readme = '| `config` | `config` (a portable-doc.json as an object), optional `files` (relative path to the object of each file it extends, from its folder) | `{ settings: [{ key, value, source }], errors }`, what `portable-doc config --json` gives for the same files: every setting with the `extends` chain and the `strict` or `relaxed` profile merged in, `source` the file that set it (`portable-doc.json` for `config`), `profile:strict`, `profile:relaxed` or `default`; a file the reader refuses (an unknown key, naming the closest as `near`), a missing extended file or a cycle gives no settings and one entry in `errors`; no file is read |';

// How the config argument is named in sources and messages, as portable-doc config names the file in its folder.
const FILE = 'portable-doc.json';
// The keys holding a path from their file's folder: a shared file's are moved to the config's folder, as the CLI moves them.
const PATH_KEYS = ['baseline', 'templates', 'index', 'references', 'journal'];

/** `p`, a /-separated path from the config's folder, in one spelling: ./shared.json is shared.json. */
const norm = (p) => path.posix.normalize(p).replace(/(.)\/$/, '$1');
const from = (file, p) => norm(path.posix.join(path.posix.dirname(file), p));

export const schema = {
  annotations: LOCAL,
  description:
    'Give the settings a portable-doc.json puts in effect, as portable-doc config --json does for the same files: its extends chain (the strict or relaxed profile, or shared files) merged under its own keys, ' +
    'every setting the CLI lists (each lint rule\'s severity, the other lint keys, exclude, format, budget, lsp, baseline, templates, index, references, journal) with its value and source: ' +
    'portable-doc.json for config itself, the path of a shared file it extends, profile:strict, profile:relaxed or default. ' +
    'Nothing is read from disk: a shared file, or a lint.terms file, is taken from files, keyed by its path from the config\'s folder. ' +
    'Gives { settings: [{ key, value, source }], errors }; when the reader refuses a file (an unknown key or a wrong value, a missing file, a cycle) settings is empty and errors holds { message, near? }, ' +
    'message the reader\'s own and near the closest allowed name for an unknown one.',
  inputSchema: {
    type: 'object',
    properties: {
      config: { type: 'object', description: 'The portable-doc.json, as an object, such as { "extends": "./shared.json", "lint": { "maxWords": 120 } }' },
      files: {
        type: 'object',
        additionalProperties: true,
        description: 'Each file the config extends (or names as lint.terms), keyed by its path from the config\'s folder, such as { "shared.json": { "extends": "strict" } }',
      },
    },
    required: ['config'],
    additionalProperties: false,
  },
};

/** extends' loader for withSources over `files` (a Map of normalized path to value), refusing as the CLI's file loader does. */
function loader(files) {
  const terms = (file) => (p) => {
    const key = from(file, p);
    if (!files.has(key)) throw new Error(`${shown(key)} is not in files`);
    return files.get(key);
  };
  const load = (value, at) => {
    const refuse = (why) => new UsageError(`${shown(at)}: extends ${shown(value)} ${why}`);
    if (path.posix.isAbsolute(value) || /^[a-z][a-z\d+.-]*:/i.test(value)) throw refuse('must be "strict", "relaxed" or a path from this file\'s folder; nothing is fetched');
    const key = from(at, value);
    if (!files.has(key)) throw refuse(`is not in files: send it as files[${JSON.stringify(key)}]`);
    const data = files.get(key);
    const name = shown(key);
    const { lint } = parseConfig(data, name, terms(key));
    const moved = (p) => from(key, p);
    const out = { ...data };
    for (const k of PATH_KEYS) if (typeof out[k] === 'string') out[k] = moved(out[k]);
    if (out.lint?.terms !== undefined || out.lint?.dictionaries !== undefined) {
      out.lint = { ...out.lint, ...(lint.terms === undefined ? {} : { terms: lint.terms }) };
      if (out.lint.dictionaries) out.lint.dictionaries = out.lint.dictionaries.map((d) => (typeof d === 'string' ? moved(d) : d));
    }
    return { file: key, name, data: out };
  };
  return { load, terms };
}

export function handler(args) {
  if (Object.hasOwn(args, 'files') && !isMap(args.files)) throw bad('files must be an object: each extended file\'s path from the config\'s folder to its portable-doc.json object');
  const files = new Map();
  for (const [key, value] of Object.entries(args.files ?? {})) {
    if (key === '' || key.includes('\0') || path.posix.isAbsolute(key)) throw bad(`files takes paths from the config's folder; not ${JSON.stringify(clip(key))}`);
    const normalized = norm(key);
    if (files.has(normalized)) throw bad(`files gives ${JSON.stringify(clip(normalized))} more than once`);
    files.set(normalized, value);
  }
  // A shared file extending the config back is a cycle, as the CLI finds it, whether or not files holds the config.
  if (!files.has(FILE)) files.set(FILE, args.config);
  const { load, terms } = loader(files);
  try {
    const merged = withSources(args.config, FILE, FILE, load);
    const parsed = parseConfig(merged.data, FILE, terms(FILE));
    return result({ settings: settingsOf(parsed, merged.sources), errors: [] }, false, 'config');
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    return result({ settings: [], errors: [{ message: error.message, ...(error.near === undefined ? {} : { near: error.near }) }] }, false, 'config');
  }
}
