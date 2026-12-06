// SPDX-License-Identifier: Apache-2.0
// fromTurbo: a Turborepo turbo.json (JSON with comments and trailing commas) as a build pipeline doc.
//   title          the file's name (turbo.json)
//   facts          a table: $schema (a link), extends, ui, envMode, cacheDir, concurrency, daemon, remoteCache's
//                  settings, globalDependencies, and the names of globalEnv and globalPassThroughEnv
//   Tasks          a table in the file's order: task, depends on (^name: this task in each dependency first),
//                  outputs, inputs, cache, persistent and env names; 2.x's tasks key, or 1.x's pipeline (a notice)
//   Run order      the tasks sorted by the dependsOn among them in this file; a cycle is said and given a notice
// Env lists give names only, never values; a setting whose name holds KEY, TOKEN, SECRET or PASSWORD shows as
// (hidden). Text only: turbo never runs, no package or workspace is read, nothing is fetched. All the work is
// drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

export const PIPELINE = 'turbo_pipeline';
export const CYCLE = 'turbo_cycle';
const ROOT_BYTES = 16_384;
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HIDDEN = '(hidden)';
const TOP = new Set(['$schema', 'tasks', 'pipeline', 'extends', 'globalDependencies', 'globalEnv', 'globalPassThroughEnv', 'ui', 'envMode', 'cacheDir', 'concurrency', 'daemon', 'remoteCache', 'dangerouslyDisablePackageManagerCheck', 'experimentalSpaces', 'boundaries', 'tags', 'futureFlags', 'noUpdateNotifier']);
const SETTINGS = ['extends', 'ui', 'envMode', 'cacheDir', 'concurrency', 'daemon'];
const CUT = "The rest of this turbo.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a turbo.json: ${message}` } });

/** JSON text from JSONC: its // and /* *\/ comments and its trailing commas left out, strings kept as written. One pass, charged by the caller. */
export function stripJsonc(s) {
  const parts = [];
  let from = 0;
  let comma = -1; // the part holding a comma that waits to see whether a } or ] follows it
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 34) {
      let j = i + 1;
      while (j < s.length && s.charCodeAt(j) !== 34) j += s.charCodeAt(j) === 92 ? 2 : 1;
      i = j;
      comma = -1;
    } else if (c === 47 && (s[i + 1] === '/' || s[i + 1] === '*')) {
      parts.push(s.slice(from, i), ' ');
      const line = s[i + 1] === '/';
      const end = line ? s.indexOf('\n', i) : s.indexOf('*/', i + 2);
      i = end < 0 ? s.length : line ? end - 1 : end + 1;
      from = i + 1;
    } else if (c === 44) {
      parts.push(s.slice(from, i), ',');
      comma = parts.length - 1;
      from = i + 1;
    } else if (c === 125 || c === 93) {
      if (comma >= 0) parts[comma] = '';
      comma = -1;
    } else if (c !== 32 && c !== 9 && c !== 10 && c !== 13) comma = -1;
  }
  parts.push(s.slice(from));
  return parts.join('');
}

/** True when the first 16 kB of `text` are a JSON(C) object with a turbo $schema, or whose keys are all turbo.json's and hold tasks or pipeline. */
export function turboRoot(text) {
  const s = stripJsonc(str(text).slice(0, ROOT_BYTES));
  if (!/^﻿?\s*\{/.test(s)) return false;
  const keys = new Map();
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1) keys.set(m[1], m[2]);
  }
  if (/^https?:\/\/(?:turbo\.build|turborepo\.(?:com|org))\//.test(keys.get('$schema') ?? '')) return true;
  return (keys.has('tasks') || keys.has('pipeline')) && [...keys.keys()].every((k) => TOP.has(k));
}

/**
 * A turbo.json (JSONC text) as { doc, notices }, by the rules above; `title` the doc's title (turbo.json when
 * none). Text that is not JSON, not an object, or with no tasks or pipeline object gives { doc: null, notices:
 * [], failure }. `limits` are the import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromTurbo(text, limits, { title = 'turbo.json' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let turbo;
  try {
    turbo = JSON.parse(stripJsonc(src));
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(turbo)) return fail('its root is not an object');
  const legacy = !isObject(turbo.tasks) && isObject(turbo.pipeline);
  const tasks = legacy ? turbo.pipeline : turbo.tasks;
  if (!isObject(tasks)) return fail('it has no tasks object');

  const blocks = [];
  const notices = [];
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: str(v) }] : []);
  // A list's strings, each charged; one shown as code, the rest after ', '.
  const strings = (v) => (Array.isArray(v) ? (meter.spend(v.length) ? v.filter((x) => typeof x === 'string') : []) : typeof v === 'string' ? [v] : []);
  const codes = (list) => list.flatMap((x, i) => [...(i ? t(', ') : []), ...code(x)]);
  // An env entry's name only: never what follows an =.
  const envNames = (v) => strings(v).map((x) => x.split('=')[0]).filter(Boolean);
  // An object's entries and a table's rows, each charged before it is taken.
  const entries = (v) => {
    const out = [];
    if (isObject(v)) for (const key in v) if (meter.spend(CELL_WORK)) out.push([key, v[key]]); else break;
    return out;
  };
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) if (meter.spend(head.length * CELL_WORK)) out.push(row(r)); else break;
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  const scalar = (key, v) => (SECRET.test(key) ? t(HIDDEN) : typeof v === 'string' ? t(words(v)) : typeof v === 'number' || typeof v === 'boolean' ? t(String(v)) : Array.isArray(v) ? codes(strings(v)) : []);

  const schema = str(turbo.$schema).trim();
  const href = /^https:/i.test(schema) ? safeUrl(schema) : null;
  const facts = [
    ['$schema', href ? [{ type: 'link', href, children: t(words(schema)) }] : code(schema)],
    ...SETTINGS.map((key) => [key, scalar(key, turbo[key])]),
    ...entries(turbo.remoteCache).map(([key, v]) => [`remoteCache.${key}`, scalar(key, v)]),
    ['globalDependencies', codes(strings(turbo.globalDependencies))],
    ['globalEnv', codes(envNames(turbo.globalEnv))],
    ['globalPassThroughEnv', codes(envNames(turbo.globalPassThroughEnv))],
  ].filter(([, value]) => value.length && value.some((n) => n.value !== ''));
  table(['Setting', 'Value'], facts, ([key, value]) => [t(key), value]);
  if (legacy) notices.push({ code: PIPELINE, path: '', key: 'pipeline', fix: 'turbo 1.x names the tasks pipeline; turbo 2 reads them from tasks (npx @turbo/codemod migrate renames it)' });

  const list = entries(tasks);
  if (list.length && !meter.over) {
    const upstream = list.some(([, task]) => isObject(task) && strings(task.dependsOn).some((d) => d.startsWith('^')));
    blocks.push({ type: 'heading', level: 2, content: t('Tasks') });
    if (upstream) blocks.push(para('A ^ before a task in Depends on means this task in each dependency first.'));
    table(['Task', 'Depends on', 'Outputs', 'Inputs', 'Cache', 'Persistent', 'Env'], list, ([name, task]) => {
      const c = isObject(task) ? task : {};
      const deps = strings(c.dependsOn);
      // 1.x named env vars in dependsOn with a $: they go with the env names.
      const env = [...envNames(c.env), ...deps.filter((d) => d.startsWith('$')).map((d) => d.slice(1).split('=')[0])];
      return [code(name), codes(deps.filter((d) => !d.startsWith('$'))), codes(strings(c.outputs)), codes(strings(c.inputs)), t(c.cache === false ? 'no' : 'yes'), t(c.persistent === true ? 'yes' : 'no'), codes(env)];
    });
  }

  // Run order: Kahn's sort over the dependsOn naming another task of this file (no ^, no $), each edge charged.
  if (list.length && !meter.over) {
    const index = new Map(list.map(([name], i) => [name, i]));
    const after = list.map(() => []);
    const waits = list.map(() => 0);
    list.forEach(([, task], i) => {
      for (const d of isObject(task) ? strings(task.dependsOn) : []) {
        if (!meter.spend(CELL_WORK)) return;
        const j = index.get(d);
        if (j === undefined || j === i || d.startsWith('^') || d.startsWith('$')) continue;
        after[j].push(i);
        waits[i]++;
      }
    });
    const order = [];
    // Each task once its dependencies are; a task left waiting is in a cycle or after one.
    const ready = list.map((_, i) => i).filter((i) => waits[i] === 0);
    for (let k = 0; k < ready.length && meter.spend(CELL_WORK); k++) {
      order.push(ready[k]);
      for (const i of after[ready[k]]) if (--waits[i] === 0) ready.push(i);
    }
    if (!meter.over) {
      blocks.push({ type: 'heading', level: 2, content: t('Run order') });
      if (order.length) blocks.push({ type: 'list', ordered: true, items: order.map((i) => ({ content: code(list[i][0]) })) });
      const stuck = list.filter((_, i) => waits[i] > 0).map(([name]) => name);
      if (stuck.length && !meter.over) {
        blocks.push({ type: 'paragraph', content: [...t('These tasks are in a dependsOn cycle or wait on one, so they have no order: '), ...codes(stuck)] });
        notices.push({ code: CYCLE, path: `/blocks/${blocks.length - 1}`, tasks: stuck.slice(0, 20), fix: 'turbo refuses a dependsOn cycle; take one of these dependencies out' });
      }
    }
  }

  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
