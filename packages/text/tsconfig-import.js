// SPDX-License-Identifier: Apache-2.0
// fromTsconfig: a TypeScript tsconfig.json or a jsconfig.json (JSON with comments) as a settings doc.
//   title          the file's name; extends as a line, never read
//   options        compilerOptions as tables grouped by purpose (Type checking, Modules, Emit, Language,
//                  Projects, Other): each option as code, its value, what it does in plain words (from the
//                  table below; an option not in it keeps its value with no words) and its note, the
//                  comment above it or after it on its line
//   Paths          the paths aliases and their targets; Files, Include and Exclude as lists; References
//                  as a list of paths, never read
// Read as JSONC: // and /* */ comments and trailing commas are allowed. Text only: tsc never runs and no
// other file is read. All the work is drawn from the import's work meter (import-work.js); where it runs
// out the rest is left out, said in a last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

const CUT = "The rest of this tsconfig was not read: the import's work budget ran out.";
const NAME = /(?:^|[/\\])(?:tsconfig(?:\.[^/\\]*)?|jsconfig)\.json$/i;

// The most used options, by group: each with what it does in a few plain words.
const GROUPS = {
  'Type checking': {
    strict: 'turns on every strict check below', noImplicitAny: 'errors where a type would silently be any', strictNullChecks: 'null and undefined are their own types',
    strictFunctionTypes: 'checks function parameters strictly', strictBindCallApply: 'checks the arguments of bind, call and apply', strictPropertyInitialization: 'class fields must be set in the constructor',
    noImplicitThis: 'errors where this would be any', useUnknownInCatchVariables: 'catch variables are unknown, not any', alwaysStrict: 'every file runs in strict mode',
    noUnusedLocals: 'errors on unused local variables', noUnusedParameters: 'errors on unused parameters', exactOptionalPropertyTypes: 'an optional property cannot be set to undefined',
    noImplicitReturns: 'every code path of a function must return', noFallthroughCasesInSwitch: 'errors on a switch case that falls through', noUncheckedIndexedAccess: 'an indexed read may be undefined',
    noImplicitOverride: 'an overriding method must say override', noPropertyAccessFromIndexSignature: 'index-signature keys are read with brackets', allowUnreachableCode: 'allows code that can never run',
    skipLibCheck: 'skips checking declaration (.d.ts) files', forceConsistentCasingInFileNames: 'imports must match file names in case',
  },
  Modules: {
    module: 'the module system of the output', moduleResolution: 'how imports are found', baseUrl: 'the folder bare imports start from', paths: 'import aliases (see Paths)',
    rootDirs: 'folders treated as one at run time', typeRoots: 'folders type packages come from', types: 'the type packages included', resolveJsonModule: 'allows importing .json files',
    esModuleInterop: 'eases importing CommonJS modules', allowSyntheticDefaultImports: 'allows default imports of modules without one', isolatedModules: 'each file must compile on its own',
    verbatimModuleSyntax: 'imports and exports are kept as written', allowImportingTsExtensions: 'imports may name .ts files', moduleDetection: 'which files count as modules',
  },
  Emit: {
    outDir: 'the folder output goes to', outFile: 'one file all output goes to', rootDir: 'the folder the sources sit under', declaration: 'writes .d.ts files',
    declarationMap: 'maps .d.ts files back to sources', declarationDir: 'the folder .d.ts files go to', emitDeclarationOnly: 'writes only .d.ts files', sourceMap: 'writes source maps',
    inlineSourceMap: 'puts source maps inside the output', noEmit: 'writes no output, only checks', noEmitOnError: 'writes nothing when there are errors', removeComments: 'drops comments from the output',
    importHelpers: 'imports helpers from tslib', downlevelIteration: 'exact iteration for older targets', preserveConstEnums: 'keeps const enums in the output', newLine: 'the line ending of the output',
  },
  Language: {
    target: 'the JavaScript version written', lib: 'the built-in APIs that are known', jsx: 'how JSX is written out', jsxImportSource: 'the module JSX functions come from',
    experimentalDecorators: 'allows the older decorators', emitDecoratorMetadata: 'writes decorator type metadata', useDefineForClassFields: 'class fields follow the standard',
    allowJs: 'JavaScript files are compiled too', checkJs: 'JavaScript files are type checked',
  },
  Projects: {
    composite: 'this project can be referenced by others', incremental: 'saves build info to rebuild faster', tsBuildInfoFile: 'where the build info is saved',
  },
  Other: {},
};
const KNOWN = new Map(Object.entries(GROUPS).flatMap(([group, options]) => Object.entries(options).map(([name, words]) => [name.toLowerCase(), [group, words]])));

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => [{ type: 'code', value }];
const para = (content) => ({ type: 'paragraph', content: typeof content === 'string' ? t(content) : content });
const decode = (token) => {
  try {
    return JSON.parse(token);
  } catch {
    return token;
  }
};
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a tsconfig: ${message}` } });

/** True for a file named tsconfig.json, tsconfig.<any>.json or jsconfig.json, in any folder. */
export const tsconfigName = (name) => NAME.test(typeof name === 'string' ? name : '');

/**
 * JSONC text as JSON text, one pass: comments become a space and a trailing comma before } or ] goes. Also the
 * notes: for each key of the object under a top-level "compilerOptions", the comments above it and after it on
 * its line, joined. The caller charges the pass (one step per character) before it runs.
 */
export function readJsonc(src) {
  const out = [];
  const notes = new Map();
  const path = [];
  let key = null;
  let colonKey = null;
  let lineKey = null;
  let comma = -1;
  let pending = [];
  let from = 0;
  const note = (text) => {
    const words = text.replace(/^[ \t]*\*+/gm, '').replace(/\s+/g, ' ').trim();
    if (words && lineKey) notes.set(lineKey, [notes.get(lineKey), words].filter(Boolean).join(' '));
    else if (words) pending.push(words);
  };
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (!'"/,{}[]:\n'.includes(c)) {
      if (c !== ' ' && c !== '\t' && c !== '\r') comma = -1;
      i++;
      continue;
    }
    out.push(src.slice(from, i));
    let next = i + 1;
    if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"' && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      next = Math.min(j + 1, src.length);
      key = src.slice(i, next);
      out.push(key);
      comma = -1;
    } else if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const end = src[i + 1] === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end;
      note(src.slice(i + 2, stop));
      next = end < 0 ? src.length : src[i + 1] === '/' ? end : end + 2;
      out.push(' ');
    } else {
      if (c === ',') {
        comma = out.length;
        colonKey = null;
      } else if (c === ':') {
        colonKey = key;
        lineKey = path.length === 2 && path[1] === '"compilerOptions"' ? decode(key) : null;
        if (lineKey && pending.length) notes.set(lineKey, pending.join(' '));
        pending = [];
      } else if (c === '{' || c === '[') {
        path.push(colonKey);
        colonKey = null;
        pending = [];
      } else if (c === '}' || c === ']') {
        if (comma >= 0) out[comma] = ' ';
        path.pop();
      } else if (c === '\n') lineKey = null;
      // A comma stays pending across spaces, line ends and comments only.
      if (c !== ',' && c !== '\n') comma = -1;
      out.push(c);
    }
    from = next;
    i = next;
  }
  out.push(src.slice(from));
  return { json: out.join(''), notes };
}

/**
 * A tsconfig.json or jsconfig.json (JSONC text) as { doc, notices }, by the rules above; `title` the doc's title
 * (the file's name). Text that is not JSON with comments, or not an object, gives { doc: null, notices: [],
 * failure }. `limits` are the import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromTsconfig(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  const named = title ? { title } : {};
  if (!meter.spend(src.length)) return { doc: importMeta({ ...named, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  const { json, notes } = readJsonc(src);
  let config;
  try {
    config = JSON.parse(json);
  } catch {
    return fail('its text is not JSON, even with comments and trailing commas');
  }
  if (!isObject(config)) return fail('its root is not an object');

  const blocks = [];
  const words = (v) => (meter.spend(v.length) ? v.replace(/\s+/g, ' ').trim() : '');
  const section = (value) => {
    if (!meter.over) blocks.push({ type: 'heading', level: 2, content: t(value) });
  };
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  const entries = (v) => {
    const out = [];
    if (Array.isArray(v)) for (let i = 0; i < v.length && meter.spend(CELL_WORK); i++) out.push([String(i), v[i]]);
    else if (isObject(v)) {
      for (const k in v) {
        if (!meter.spend(CELL_WORK)) break;
        out.push([k, v[k]]);
      }
    }
    return out;
  };
  // A value in words: a scalar as written, a list's items joined, an object as key: value pairs, nested ones by
  // their dotted path; each part charged its path, so a deep value runs the meter out.
  const shown = (value) => {
    const parts = [];
    const stack = [['', value]];
    while (stack.length && !meter.over) {
      const [at, v] = stack.pop();
      if (!meter.spend(CELL_WORK + at.length)) break;
      if (v !== null && typeof v === 'object') {
        const items = entries(v);
        for (let i = items.length - 1; i >= 0; i--) stack.push([Array.isArray(v) ? at : at ? `${at}.${items[i][0]}` : items[i][0], items[i][1]]);
      } else parts.push(`${at ? `${at}: ` : ''}${typeof v === 'string' ? words(v) : String(v)}`);
    }
    return parts.join(', ');
  };
  // A list of strings (a lone string a list of one); `pick` the string of an item that is not one.
  const list = (label, v, pick = (x) => shown(x)) => {
    const items = entries(Array.isArray(v) ? v : v === undefined ? [] : [v]).map(([, x]) => (typeof x === 'string' ? words(x) : pick(x))).filter(Boolean);
    if (!items.length || meter.over) return;
    section(label);
    blocks.push({ type: 'list', ordered: false, items: items.map((x) => ({ content: code(x) })) });
  };

  const bases = entries(Array.isArray(config.extends) ? config.extends : config.extends === undefined ? [] : [config.extends]).map(([, x]) => (typeof x === 'string' ? words(x) : '')).filter(Boolean);
  if (bases.length) blocks.push(para([...t('Extends '), ...bases.flatMap((b, i) => [...(i ? t(', ') : []), ...code(b)]), ...t(' (not read here).')]));

  const options = isObject(config.compilerOptions) ? config.compilerOptions : {};
  const grouped = new Map(Object.keys(GROUPS).map((group) => [group, []]));
  for (const [name, value] of entries(options)) {
    if (name === 'paths' && isObject(value)) continue;
    const [group, plain] = KNOWN.get(name.toLowerCase()) ?? ['Other', ''];
    grouped.get(group).push([name, value, plain]);
  }
  for (const [group, rows] of grouped) {
    if (!rows.length || meter.over) continue;
    section(group);
    const noted = rows.some(([name]) => notes.has(name));
    table(['Option', 'Value', 'What it does', ...(noted ? ['Note'] : [])], rows, ([name, value, plain]) => [code(words(name)), t(shown(value)), t(plain), ...(noted ? [t(words(notes.get(name) ?? ''))] : [])]);
  }

  const aliases = isObject(options.paths) ? entries(options.paths) : [];
  if (aliases.length && !meter.over) {
    section('Paths');
    table(['Alias', 'Targets'], aliases, ([alias, targets]) => [code(words(alias)), t(shown(targets))]);
  }
  list('Files', config.files);
  list('Include', config.include);
  list('Exclude', config.exclude);
  list('References', Array.isArray(config.references) ? config.references : undefined, (r) => (isObject(r) && typeof r.path === 'string' ? words(r.path) : ''));

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...named, blocks }), notices };
}
