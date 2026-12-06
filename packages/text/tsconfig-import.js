// SPDX-License-Identifier: Apache-2.0
// fromTsconfig: a tsconfig.json or jsconfig.json (JSONC: // and /* */ comments, trailing commas) as a
// TypeScript settings doc.
//   title          the file's name; $schema a link (safeUrl), extends a line (never read)
//   options        compilerOptions as one table per purpose (Type checking, Modules, Emit, Language,
//                  Projects, Other): the option as code, its value and, for the options in WORDS, what it
//                  does in plain words; a comment right above an option, or after it on its line, its note
//   Paths          compilerOptions.paths as a table of alias and targets
//   Files, Include, Exclude and References as lists of paths (no referenced or extended config is read)
// Text only: tsc never runs and no file is read. All the work is drawn from the import's work meter
// (import-work.js): the text's scans are charged before they run, every entry and cell as it is taken;
// where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText, stringOf } from './number-text.js';
import { safeUrl } from './util.js';

const CUT = "The rest of this tsconfig was not read: the import's work budget ran out.";
const TOP = new Set(['$schema', 'extends', 'compilerOptions', 'include', 'exclude', 'files', 'references', 'compileOnSave', 'watchOptions', 'typeAcquisition', 'buildOptions', 'ts-node']);
// What the most used options do, in a few words, by purpose; an option not here goes to Other with no words.
const WORDS = {
  'Type checking': { strict: 'turns on every strict check below', noImplicitAny: 'an unknown type must be written, not taken as any', strictNullChecks: 'null and undefined are their own types', strictFunctionTypes: 'checks function parameters strictly', strictBindCallApply: 'checks the arguments of bind, call and apply', strictPropertyInitialization: 'class properties must be set in the constructor', noImplicitThis: 'this must have a known type', useUnknownInCatchVariables: 'a caught error is unknown, not any', alwaysStrict: 'every file runs in strict mode', noUnusedLocals: 'an unused local is an error', noUnusedParameters: 'an unused parameter is an error', exactOptionalPropertyTypes: 'an optional property cannot be set to undefined', noImplicitReturns: 'every path of a function must return', noFallthroughCasesInSwitch: 'a switch case cannot fall through', noUncheckedIndexedAccess: 'an indexed value may be undefined', noImplicitOverride: 'an override must say override', noPropertyAccessFromIndexSignature: 'index keys are read with brackets', allowUnreachableCode: 'allows code that never runs', skipLibCheck: 'skips checking .d.ts files', checkJs: 'checks JavaScript files too' },
  Modules: { module: 'the module system the output uses', moduleResolution: 'how imports are found', baseUrl: 'the folder bare imports start from', rootDirs: 'folders seen as one', typeRoots: 'folders holding type packages', types: 'the type packages included', resolveJsonModule: 'allows importing .json files', esModuleInterop: 'default imports work with CommonJS', allowSyntheticDefaultImports: 'allows default imports with no default export', isolatedModules: 'each file can be compiled alone', verbatimModuleSyntax: 'imports are kept as written', forceConsistentCasingInFileNames: 'import paths must match the case of file names', allowImportingTsExtensions: 'imports may end in .ts', moduleDetection: 'which files count as modules', preserveSymlinks: 'links are not followed to their real path', allowUmdGlobalAccess: 'allows UMD globals in modules', customConditions: 'extra package.json export conditions' },
  Emit: { outDir: 'where compiled files go', rootDir: 'the folder the sources start from', outFile: 'joins the output into one file', declaration: 'writes .d.ts files', declarationMap: 'writes maps for .d.ts files', declarationDir: 'where .d.ts files go', emitDeclarationOnly: 'writes only .d.ts files', sourceMap: 'writes .map files', inlineSourceMap: 'puts the source map in the output', noEmit: 'writes no files', noEmitOnError: 'writes nothing when there are errors', removeComments: 'drops comments from the output', importHelpers: 'imports helpers from tslib', downlevelIteration: 'exact iteration for old targets', newLine: 'the line ending written', preserveConstEnums: 'keeps const enums in the output' },
  Language: { target: 'the JavaScript version written', lib: 'the built-in type sets', jsx: 'how JSX is written out', jsxImportSource: 'the package JSX helpers come from', experimentalDecorators: 'allows the old decorators', emitDecoratorMetadata: 'writes decorator type metadata', useDefineForClassFields: 'class fields follow the standard', allowJs: 'JavaScript files are compiled too' },
  Projects: { composite: 'the project can be referenced', incremental: 'saves build info to build faster', tsBuildInfoFile: 'where build info is saved', disableSourceOfProjectReferenceRedirect: 'uses the .d.ts files of referenced projects' },
};
const GROUP = new Map(Object.entries(WORDS).flatMap(([group, options]) => Object.keys(options).map((key) => [key, group])));
const GROUPS = [...Object.keys(WORDS), 'Other'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => (value ? [{ type: 'text', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
// A comment's words: its markers and line stars left out, spaces collapsed.
const commentWords = (c) => c.replace(/^\/\/|^\/\*|\*\/$/g, '').replace(/^\s*\*+/gm, '').replace(/\s+/g, ' ').trim();

/**
 * JSONC as JSON: each comment a space, a comma before } or ] left out. `notes` maps a compilerOptions key to
 * the comments right above it (no blank line or commented-out option between) or after it on its line.
 * One pass, string ends found by indexOf; an unclosed /* gives { unclosed: true }.
 */
export function plainJson(src) {
  const parts = [];
  const notes = new Map();
  const stack = [];
  const run = /[^"/{}[\],\n]+/y;
  let i = 0, key = '', expectKey = false, pending = [], onLine = false, blank = true, comma = -1;
  const inOptions = () => stack.length === 2 && stack[1].key === 'compilerOptions';
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      if (blank) pending = [];
      blank = true;
      onLine = false;
      parts.push(c);
      i++;
    } else if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const end = src[i + 1] === '/' ? (src.indexOf('\n', i) + 1 || src.length + 1) - 1 : src.indexOf('*/', i + 2) + 2;
      if (end === 1) return { unclosed: true };
      const words = commentWords(src.slice(i, end));
      if (/^"[\w$-]+"\s*:/.test(words)) pending = [];
      else if (words && onLine && key && inOptions()) notes.set(key, [notes.get(key), words].filter(Boolean).join(' '));
      else if (words) pending.push(words);
      blank = false;
      parts.push(' ');
      i = end;
    } else if (c === '"') {
      let k = i + 1;
      for (;;) {
        k = src.indexOf('"', k);
        if (k < 0) {
          k = src.length;
          break;
        }
        let back = 0;
        while (src[k - 1 - back] === '\\') back++;
        if (back % 2 === 0) break;
        k++;
      }
      const token = src.slice(i, k + 1);
      if (expectKey) {
        try {
          key = JSON.parse(token);
        } catch {
          key = '';
        }
        if (inOptions() && pending.length) notes.set(key, pending.join(' '));
        pending = [];
        expectKey = false;
      }
      parts.push(token);
      blank = false;
      comma = -1;
      onLine = true;
      i = k + 1;
    } else if (c === '{' || c === '[') {
      stack.push({ obj: c === '{', key: stack.at(-1)?.obj ? key : '' });
      key = '';
      expectKey = c === '{';
      pending = [];
      parts.push(c);
      blank = false;
      onLine = true;
      comma = -1;
      i++;
    } else if (c === '}' || c === ']') {
      if (comma >= 0) parts[comma] = ' ';
      key = stack.pop()?.key ?? '';
      expectKey = false;
      parts.push(c);
      blank = false;
      onLine = true;
      comma = -1;
      i++;
    } else if (c === ',') {
      parts.push(c);
      comma = parts.length - 1;
      expectKey = Boolean(stack.at(-1)?.obj);
      blank = false;
      onLine = true;
      i++;
    } else {
      run.lastIndex = i;
      const text = run.exec(src)?.[0] ?? c;
      if (/\S/.test(text)) {
        blank = false;
        onLine = true;
        comma = -1;
      }
      parts.push(text);
      i += text.length;
    }
  }
  return { json: parts.join(''), notes };
}

/** True when the first 4 kB of `text` (comments left out) are an object whose top keys are all tsconfig keys, one of them compilerOptions, extends or references. */
export function tsconfigRoot(text) {
  const head = str(text).replace(/^\uFEFF/, '').slice(0, 4096);
  const { json } = plainJson(head);
  if (!json || !/^\s*\{/.test(json)) return false;
  const keys = [];
  let depth = 0;
  for (const m of json.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2]) keys.push(m[1]);
  }
  return keys.length > 0 && keys.every((key) => TOP.has(key)) && keys.some((key) => ['compilerOptions', 'extends', 'references'].includes(key));
}

/**
 * A tsconfig.json or jsconfig.json (JSONC text) as { doc, notices }, by the rules above; `title` the doc's
 * title (its file name). Text that is not JSONC, or not an object, gives { doc: null, notices: [], failure }.
 * `limits` are the import's. Never throws, reads no file and fetches nothing.
 */
export function fromTsconfig(text, limits, { title = 'tsconfig.json' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a tsconfig: ${message}` } });
  // Three passes over the text: the comment scan, the join and JSON.parse.
  if (!meter.spend(3 * src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  const { json, notes, unclosed } = plainJson(src);
  if (unclosed) return fail('a /* comment is never closed');
  let config;
  try {
    config = JSON.parse(json);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(config)) return fail('its root is not an object');

  const blocks = [];
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: str(v) }] : []);
  const section = (value) => !meter.over && blocks.push({ type: 'heading', level: 2, content: t(value) });
  const entries = (v) => {
    const out = [];
    if (Array.isArray(v)) for (let i = 0; i < v.length && meter.spend(CELL_WORK); i++) out.push([numberText(i), v[i]]);
    else if (isObject(v)) {
      for (const key in v) {
        if (!meter.spend(CELL_WORK)) break;
        out.push([key, v[key]]);
      }
    }
    return out;
  };
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  const list = (label, items) => {
    if (!items.length || meter.over) return;
    section(label);
    blocks.push({ type: 'list', ordered: false, items: items.map((item) => ({ content: code(item) })) });
  };
  // A value as words: a list's items joined, an object's leaves as path: value, each path charged as it is made.
  const valueText = (v) => {
    const out = [];
    const stack = [['', v]];
    while (stack.length && meter.spend(CELL_WORK + stack.at(-1)[0].length)) {
      const [path, x] = stack.pop();
      if (x === null || typeof x !== 'object') out.push(path ? `${path}: ${stringOf(x)}` : stringOf(x));
      else for (const [k, y] of entries(x).reverse()) stack.push([Array.isArray(x) && !path ? '' : path ? `${path}.${k}` : k, y]);
    }
    return out.join(Array.isArray(v) ? ', ' : '; ');
  };

  const schema = safeUrl(str(config.$schema).trim());
  if (schema && /^https?:/i.test(schema)) blocks.push({ type: 'paragraph', content: [...t('Schema: '), { type: 'link', href: schema, children: t(words(schema)) }] });
  const bases = (Array.isArray(config.extends) ? entries(config.extends).map(([, x]) => x) : [config.extends]).filter((x) => str(x));
  if (bases.length) blocks.push({ type: 'paragraph', content: [...t('Extends '), ...bases.flatMap((b, n) => [...(n ? t(', ') : []), ...code(b)]), ...t(' (not read here).')] });

  const options = entries(isObject(config.compilerOptions) ? config.compilerOptions : {}).filter(([key]) => key !== 'paths');
  for (const group of GROUPS) {
    const rows = options.filter(([key]) => (GROUP.get(key) ?? 'Other') === group);
    if (!rows.length || meter.over) continue;
    const noted = rows.some(([key]) => notes.has(key));
    section(group);
    table(['Option', 'Value', 'What it does', ...(noted ? ['Note'] : [])], rows, ([key, value]) => [code(key), t(words(valueText(value))), t(WORDS[group]?.[key] ?? ''), ...(noted ? [t(words(notes.get(key) ?? ''))] : [])]);
  }
  const paths = entries(config.compilerOptions?.paths);
  if (paths.length && !meter.over) {
    section('Paths');
    table(['Alias', 'Targets'], paths, ([alias, targets]) => [code(alias), entries(Array.isArray(targets) ? targets : [targets]).flatMap(([n, x]) => [...(n !== '0' ? t(', ') : []), ...code(str(x))])]);
  }
  for (const [key, label] of [['files', 'Files'], ['include', 'Include'], ['exclude', 'Exclude']]) list(label, entries(config[key]).map(([, x]) => str(x)).filter(Boolean));
  list('References', entries(config.references).map(([, r]) => str(r?.path)).filter(Boolean));

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
