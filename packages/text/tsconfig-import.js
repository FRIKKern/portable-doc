// SPDX-License-Identifier: Apache-2.0
// fromTsconfig: a tsconfig.json or jsconfig.json (JSONC text: // and /* */ comments, trailing commas) as a
// TypeScript settings doc, titled by its file name.
//   extends        a line, never read
//   compiler       tables grouped by purpose (Type checking, Modules, Emit, Language, Projects, Other): each
//                  option as code, its value, what it does in plain words (for the options in WORDS; an unknown
//                  one keeps its value with no words) and the comment right above it as its note
//   Paths          a table of each alias and its targets
//   Include, Exclude and Files as lists; References as a list of paths, never read
// Text only: tsc never runs and no other file is read. All the work is drawn from the import's work meter
// (import-work.js); where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';

const ROOT_BYTES = 16_384;
const TOKEN_WORK = 8;
const SHOWN = 120;
const CUT = "The rest of this tsconfig was not read: the import's work budget ran out.";
const GROUPS = ['Type checking', 'Modules', 'Emit', 'Language', 'Projects', 'Other'];

// The most used compiler options, by group: what each does, in plain words.
const WORDS = new Map(
  Object.entries({
    'Type checking': { strict: 'Turns on every strict type check', noImplicitAny: 'A value whose type cannot be told is an error, not any',
      strictNullChecks: 'null and undefined are their own types', strictFunctionTypes: 'Checks function parameters strictly',
      strictBindCallApply: 'Checks the arguments of bind, call and apply',
      strictPropertyInitialization: 'Class properties must be set in the constructor', noImplicitThis: 'A this of type any is an error',
      alwaysStrict: 'Every file runs in strict mode', useUnknownInCatchVariables: 'A caught error is unknown, not any',
      noUnusedLocals: 'An unused local is an error', noUnusedParameters: 'An unused parameter is an error',
      noImplicitReturns: 'Every path of a function must return', noFallthroughCasesInSwitch: 'A switch case may not fall through to the next',
      noUncheckedIndexedAccess: 'An indexed read may be undefined', noImplicitOverride: 'An overriding method must say override',
      exactOptionalPropertyTypes: 'An optional property may not be set to undefined',
      noPropertyAccessFromIndexSignature: 'Index signature keys are read with brackets', allowUnreachableCode: 'Whether unreachable code is allowed',
      allowUnusedLabels: 'Whether unused labels are allowed', skipLibCheck: 'Skips checking declaration files' },
    Modules: { module: 'The module system of the output', moduleResolution: 'How imports are found', baseUrl: 'The folder bare imports start from',
      rootDirs: 'Folders seen as one at run time', typeRoots: 'Folders type packages are read from', types: 'The type packages included',
      resolveJsonModule: 'JSON files can be imported', allowImportingTsExtensions: 'Imports may end in .ts',
      moduleDetection: 'How a file is told to be a module', esModuleInterop: 'Default imports work with CommonJS modules',
      allowSyntheticDefaultImports: 'Allows default imports from modules without one', isolatedModules: 'Each file can be compiled on its own',
      verbatimModuleSyntax: 'Imports and exports are kept as written', allowJs: 'JavaScript files are part of the program',
      checkJs: 'JavaScript files are type checked', resolvePackageJsonExports: 'Reads package.json exports when resolving',
      forceConsistentCasingInFileNames: 'Imports must match file names case for case' },
    Emit: { outDir: 'The folder output goes to', rootDir: 'The folder sources are read from', outFile: 'Joins the output into one file',
      declaration: 'Writes .d.ts files', declarationMap: 'Writes source maps for .d.ts files', declarationDir: 'The folder .d.ts files go to',
      emitDeclarationOnly: 'Writes only .d.ts files', sourceMap: 'Writes source map files',
      inlineSourceMap: 'Puts the source map inside each output file', inlineSources: 'Puts the sources inside the source maps',
      noEmit: 'Writes no output: type checks only', noEmitOnError: 'Writes no output when there are errors',
      removeComments: 'Leaves comments out of the output', importHelpers: 'Imports helpers from tslib',
      downlevelIteration: 'Exact iteration for older targets', preserveConstEnums: 'Keeps const enums in the output',
      newLine: 'The line ending of the output' },
    Language: { target: 'The JavaScript version of the output', lib: 'The built-in type libraries included', jsx: 'How JSX is compiled',
      jsxImportSource: 'The module JSX helpers come from', experimentalDecorators: 'Allows the older decorators',
      emitDecoratorMetadata: 'Writes type metadata for decorators', useDefineForClassFields: 'Class fields follow the standard' },
    Projects: { composite: 'The project can be referenced and built by tsc --build', incremental: 'Saves build info to build faster next time',
      tsBuildInfoFile: 'Where build info is saved' },
  }).flatMap(([group, options]) => Object.entries(options).map(([option, words]) => [option, [group, words]])),
);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a tsconfig: ${message}` } });

/** True when the first 16 kB of `text` (comments left out) are an object with compilerOptions, or extends with include, exclude, files or references, at its top. */
export function tsconfigRoot(text) {
  const s = str(text).slice(0, ROOT_BYTES).replace(/"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (m) => (m[0] === '"' ? m : ' '));
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = new Set();
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\\n]|\\.)*)"(\s*:)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2]) keys.add(m[1]);
  }
  return keys.has('compilerOptions') || (keys.has('extends') && ['include', 'exclude', 'files', 'references'].some((key) => keys.has(key)));
}

/**
 * The JSONC text as JSON text, each token charged on `meter`: comments left out, a comma before } or ] dropped,
 * and the comment on its own line(s) right above a compilerOptions key kept in `notes`. { json, notes } or
 * { over } when the meter ran out, { bad } for a comment never closed.
 */
function clean(src, meter) {
  const out = [];
  const notes = new Map();
  const stack = [];
  let i = 0;
  let fresh = true;
  let note = '';
  let keyNote = '';
  let comma = -1;
  let last = '';
  let colon = false;
  while (i < src.length) {
    const c = src[i];
    let j = i + 1;
    if (c === '"') {
      for (;;) {
        const q = src.indexOf('"', j);
        if (q < 0) {
          j = src.length;
          break;
        }
        let b = q - 1;
        while (b > i && src[b] === '\\') b--;
        j = q + 1;
        if ((q - 1 - b) % 2 === 0) break;
      }
    } else if (c === '/' && src[i + 1] === '/') {
      j = src.indexOf('\n', i);
      if (j < 0) j = src.length;
    } else if (c === '/' && src[i + 1] === '*') {
      j = src.indexOf('*/', i + 2);
      if (j < 0) return meter.spend(src.length - i) ? { bad: 'a /* comment is never closed' } : { over: true };
      j += 2;
    } else if (/\s/.test(c)) {
      while (j < src.length && /\s/.test(src[j])) j++;
    } else if (!/[{}[\],:]/.test(c)) {
      while (j < src.length && !/[\s"{}[\],:/]/.test(src[j])) j++;
    }
    if (!meter.spend(j - i + TOKEN_WORK)) return { over: true };
    const token = src.slice(i, j);
    i = j;
    if (c === '/' && (token[1] === '/' || token[1] === '*')) {
      // A comment on its own line(s) is the note of the key after it; one after a value on its line is not.
      // A line's leading * goes with the spaces before it on that line only: a \s* that crossed line breaks
      // was tried again from each line start of a blank run, quadratic. The spaces left fold below.
      const words = token.replace(/^\/[/*]|\*\/$/g, '').replace(/^[^\S\n\r\u2028\u2029]*\*+ ?/gm, '').replace(/\s+/g, ' ').trim();
      note = fresh && words ? (note ? `${note} ${words}` : words) : '';
      out.push(' ');
      continue;
    }
    if (/\s/.test(c)) {
      if (token.includes('\n')) fresh = true;
      out.push(token);
      continue;
    }
    fresh = false;
    if ((c === '}' || c === ']') && comma >= 0) out[comma] = '';
    comma = c === ',' ? out.length : -1;
    if (c === '{' || c === '[') stack.push(colon ? last : null);
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ':' && keyNote && stack.length === 2 && stack[1] === 'compilerOptions') notes.set(last, keyNote);
    if (c === '"') {
      try {
        last = JSON.parse(token);
      } catch {
        last = '';
      }
    }
    keyNote = c === '"' ? note : '';
    colon = c === ':';
    note = '';
    out.push(token);
  }
  return { json: out.join(''), notes };
}

/**
 * A tsconfig.json or jsconfig.json (JSONC text) as { doc, notices }, by the rules above; `title` the doc's
 * title (its file name). Text that is not JSONC, or not an object, gives { doc: null, notices: [], failure }.
 * `limits` are the import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromTsconfig(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'escaped' });
}

function read(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const head = title ? { title } : {};
  const cut = (blocks) => ({ doc: importMeta({ ...head, blocks: [...blocks, para(CUT)] }), notices: [budgetNotice(meter, `/blocks/${blocks.length}`, 1, src.split('\n').length)] });
  const scanned = clean(src, meter);
  if (scanned.over) return cut([]);
  if (scanned.bad) return fail(scanned.bad);
  let config;
  try {
    config = JSON.parse(scanned.json);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(config)) return fail('its root is not an object');

  const blocks = [];
  const words = (v) => (meter.spend(v.length) ? v.replace(/\s+/g, ' ').trim() : '');
  const code = (v) => (v && meter.spend(v.length) ? [{ type: 'code', value: v }] : []);
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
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
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length && meter.spend(CELL_WORK); i++) out.push([numberText(i), v[i]]);
    } else if (isObject(v)) {
      for (const key in v) {
        if (!meter.spend(CELL_WORK)) break;
        out.push([key, v[key]]);
      }
    }
    return out;
  };
  // A value in short: a string as written, a list of strings joined, else its JSON cut at SHOWN characters,
  // each nested value charged by its depth before it is walked.
  const shown = (v) => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return numberText(v);
    if (typeof v === 'boolean' || v === null) return v === null ? 'null' : v ? 'true' : 'false';
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return entries(v).map(([, x]) => x).join(', ');
    let out = '';
    const END = {};
    const stack = [[0, v, '']];
    while (stack.length && meter.spend(CELL_WORK + stack.at(-1)[0])) {
      const [depth, value, prefix] = stack.pop();
      if (out.length < SHOWN) out += prefix;
      if (value === END) continue;
      if (!value || typeof value !== 'object') {
        if (out.length < SHOWN) out += JSON.stringify(value) ?? 'null';
        continue;
      }
      const array = Array.isArray(value);
      stack.push([depth, END, array ? ']' : '}']);
      const items = entries(value);
      for (let k = items.length - 1; k >= 0; k--) stack.push([depth + 1, items[k][1], `${k ? ', ' : ''}${array ? '' : `${JSON.stringify(items[k][0])}: `}`]);
      if (out.length < SHOWN) out += array ? '[' : '{';
    }
    return out.length > SHOWN ? `${out.slice(0, SHOWN)}…` : out;
  };

  const extendsOf = typeof config.extends === 'string' ? [config.extends] : Array.isArray(config.extends) ? entries(config.extends).map(([, x]) => str(x)).filter(Boolean) : [];
  if (extendsOf.length && meter.spend(CELL_WORK)) blocks.push({ type: 'paragraph', content: [...t('Extends: '), ...extendsOf.flatMap((x, k) => [...(k ? t(', ') : []), ...code(x)]), ...t(' (not read)')] });

  const compiler = isObject(config.compilerOptions) ? config.compilerOptions : {};
  const options = entries(compiler).filter(([key]) => key !== 'paths');
  for (const group of GROUPS) {
    const rows = options.filter(([key]) => (WORDS.get(key)?.[0] ?? 'Other') === group);
    if (!rows.length || meter.over) continue;
    section(group);
    table(['Option', 'Value', 'What it does', 'Note'], rows, ([key, value]) => [code(key), code(shown(value)), cell(WORDS.get(key)?.[1] ?? ''), cell(scanned.notes.get(key) ?? '')]);
  }

  const paths = entries(compiler.paths);
  if (paths.length && !meter.over) {
    section('Paths');
    table(['Alias', 'Targets'], paths, ([alias, targets]) => [code(alias), code(shown(targets))]);
  }

  const list = (label, value) => {
    const items = entries(value).map(([, x]) => (isObject(x) ? str(x.path) : str(x))).filter(Boolean);
    if (!items.length || meter.over) return;
    section(label);
    blocks.push({ type: 'list', ordered: false, items: items.map((x) => ({ content: code(x) })) });
  };
  list('Include', config.include);
  list('Exclude', config.exclude);
  list('Files', config.files);
  list('References', config.references);

  if (meter.over) return cut(blocks);
  return { doc: importMeta({ ...head, blocks }), notices: [] };
}
