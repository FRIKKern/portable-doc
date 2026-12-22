// SPDX-License-Identifier: Apache-2.0
// fromTurbo: a Turborepo turbo.json (JSON with comments and trailing commas) as a build pipeline doc.
//   title      the file's name
//   facts      a table: $schema (a link), extends, globalDependencies, globalEnv, globalPassThroughEnv, envMode, ui
//   Tasks      a table in the file's order: task, what it depends on (^name: that task in each dependency
//              first), outputs, inputs, cache, persistent and env names; the 2.x tasks key, or the 1.x
//              pipeline key with one notice
//   Run order  the tasks sorted by the dependsOn names that are tasks of this file; a cycle, a notice
// Env lists give names only, never a value (NAME=value keeps NAME); other words pass hideSecrets, so a value
// whose name holds KEY, TOKEN, SECRET or PASSWORD shows as (hidden).
// Text only: turbo never runs, no package or workspace is read and nothing is fetched. All the work is drawn
// from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
export const PIPELINE = 'turbo_pipeline_key';
export const CYCLE = 'turbo_cycle';
const CUT = "The rest of this turbo.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a turbo.json: ${message}` } });

/**
 * `src` with its comments (or, with `commas`, its trailing commas) left out, strings kept as written; a
 * comment becomes one space. One linear scan, each step charged to `meter`; null when it ran out.
 */
function strip(src, meter, commas) {
  const next = commas ? /[",]/g : /["/]/g;
  const inString = /[\\"\n]/g;
  const space = /\s*/y;
  const parts = [];
  let copied = 0;
  for (let m = next.exec(src); m; m = next.exec(src)) {
    if (!meter.spend(1)) return null;
    const at = m.index;
    if (m[0] === '"') {
      inString.lastIndex = at + 1;
      let e = inString.exec(src);
      while (e && e[0] === '\\') {
        if (!meter.spend(1)) return null;
        inString.lastIndex = e.index + 2;
        e = inString.exec(src);
      }
      next.lastIndex = e ? e.index + 1 : src.length;
    } else if (m[0] === ',') {
      space.lastIndex = at + 1;
      space.exec(src);
      if (src[space.lastIndex] === '}' || src[space.lastIndex] === ']') {
        parts.push(src.slice(copied, at));
        copied = at + 1;
      }
    } else if (src[at + 1] === '/' || src[at + 1] === '*') {
      const close = src[at + 1] === '/' ? src.indexOf('\n', at) : src.indexOf('*/', at + 2);
      const end = close < 0 ? src.length : src[at + 1] === '/' ? close : close + 2;
      parts.push(src.slice(copied, at), ' ');
      copied = end;
      next.lastIndex = end;
    }
  }
  parts.push(src.slice(copied));
  return parts.join('');
}

/**
 * Whether `s` opens with `{` after white space and comments, as /^\uFEFF?\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*\{/
 * reads it, in one pass. That pattern let each block comment close at any later `*` `/`, so a run of
 * comments not followed by `{` tried every way to split them: twice the time for each comment more. Here a
 * block comment opened at a place reached lets every later close reach the place after it and its white
 * space; a line comment reaches the place after its line end.
 */
function opensObject(s) {
  const space = /\s*/y;
  const after = (i) => ((space.lastIndex = i), space.exec(s), space.lastIndex);
  const reached = new Set([after(0)]);
  let opened = Infinity;
  let lineEnd = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '*' && s[i + 1] === '/' && i >= opened + 2) reached.add(after(i + 2));
    if (!reached.has(i)) continue;
    if (s[i] === '{') return true;
    if (s[i] !== '/') continue;
    if (s[i + 1] === '*') opened = Math.min(opened, i);
    else if (s[i + 1] === '/') {
      // The next line end is found once for all the line comments before it; none left is Infinity.
      if (lineEnd < i + 2) {
        lineEnd = s.indexOf('\n', i + 2);
        if (lineEnd < 0) lineEnd = Infinity;
      }
      if (lineEnd !== Infinity) reached.add(after(lineEnd + 1));
    }
  }
  return false;
}

/** True when the first 16 kB of `text` hold a turbo $schema, or a tasks or pipeline key with a dependsOn, outputs or persistent key in it. */
export function turboRoot(text) {
  const s = str(text).slice(0, ROOT_BYTES);
  if (!opensObject(s)) return false;
  let depth = 0;
  let tasks = false;
  for (const m of s.matchAll(/"((?:[^"\\\n]|\\.)*)"(\s*:)?(?:\s*"((?:[^"\\\n]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (!m[2]) continue;
    else if (depth === 1 && m[1] === '$schema' && /turbo/i.test(m[3] ?? '')) return true;
    else if (depth === 1 && (m[1] === 'tasks' || m[1] === 'pipeline')) tasks = true;
    else if (depth === 3 && tasks && /^(?:dependsOn|outputs|persistent)$/.test(m[1])) return true;
  }
  return false;
}

/**
 * A turbo.json as { doc, notices }, by the rules above; `title` the doc's title (the file's name). Text that
 * is not JSON with comments, or not an object, gives { doc: null, notices: [], failure }. `limits` are the
 * import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromTurbo(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'escaped' });
}

function read(text, limits, { title = 'turbo.json' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  const cut = () => ({ doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] });
  // Three reads of the text: comments out, trailing commas out, JSON.parse.
  if (!meter.spend(src.length)) return cut();
  const plain = strip(src, meter, false);
  const json = plain === null || !meter.spend(plain.length) ? null : strip(plain, meter, true);
  if (json === null || !meter.spend(json.length)) return cut();
  let turbo;
  try {
    turbo = JSON.parse(json);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(turbo)) return fail('its root is not an object');

  const blocks = [];
  const notices = [];
  const words = (v) => (meter.spend(str(v).length) ? hideSecrets(str(v).replace(/\s+/g, ' ').trim()) : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const strings = (v) => (Array.isArray(v) ? (meter.spend(v.length) ? v.filter((x) => typeof x === 'string') : []) : typeof v === 'string' ? [v] : []);
  const list = (v) => cell(strings(v).join(', '));
  // Env names: NAME=value keeps NAME, never the value.
  const names = (v) => cell(strings(v).map((x) => x.replace(/=[\s\S]*$/, '')).join(', '));
  const yesNo = (v, otherwise) => t(typeof v === 'boolean' ? (v ? 'yes' : 'no') : otherwise);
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
    if (!isObject(v)) return out;
    for (const key in v) {
      if (!meter.spend(CELL_WORK)) break;
      out.push([key, v[key]]);
    }
    return out;
  };

  // $schema a link only when it holds nothing hidden; else its words with the credentials hidden.
  const schema = str(turbo.$schema).trim();
  const href = /^https?:/i.test(schema) && hideSecrets(schema) === schema && !schema.includes('(hidden)') ? safeUrl(schema) : null;
  const facts = [
    ['$schema', href ? [{ type: 'link', href, children: cell(schema) }] : cell(schema)],
    ['extends', list(turbo.extends)],
    ['globalDependencies', list(turbo.globalDependencies)],
    ['globalEnv', names(turbo.globalEnv)],
    ['globalPassThroughEnv', names(turbo.globalPassThroughEnv)],
    ['envMode', cell(turbo.envMode)],
    ['ui', cell(turbo.ui)],
  ].filter(([, value]) => value.length);
  table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);

  const old = !isObject(turbo.tasks) && isObject(turbo.pipeline);
  if (old) notices.push({ code: PIPELINE, path: '', line: 1, fix: 'pipeline is the Turborepo 1.x name of tasks; it is read as tasks (turbo 2 asks for tasks)' });
  const tasks = entries(old ? turbo.pipeline : turbo.tasks).filter(([, task]) => isObject(task));

  if (tasks.length && !meter.over) {
    blocks.push({ type: 'heading', level: 2, content: t('Tasks') });
    // A dependsOn name: ^name is that task in each dependency first; pkg#task a package's own task.
    const dep = (d) => (d.startsWith('^') ? `${d}: ${d.slice(1)} in each dependency first` : d);
    table(['Task', 'Depends on', 'Outputs', 'Inputs', 'Cache', 'Persistent', 'Env'], tasks, ([name, task]) => [
      cell(name),
      cell(strings(task.dependsOn).map(dep).join(', ')),
      list(task.outputs),
      list(task.inputs),
      yesNo(task.cache, 'yes'),
      yesNo(task.persistent, 'no'),
      names([...strings(task.env), ...strings(task.passThroughEnv)]),
    ]);
  }

  // Run order: Kahn's sort in the file's order, over the dependsOn names that are tasks here (^name of the
  // task itself is the same task upstream, not an edge here).
  if (tasks.length && !meter.over) {
    const index = new Map(tasks.map(([name], i) => [name, i]));
    const after = tasks.map(() => []);
    const waits = tasks.map(() => 0);
    tasks.forEach(([name, task], i) => {
      for (const d of strings(task.dependsOn)) {
        if (!meter.spend(1)) return;
        const from = index.get(d.replace(/^\^/, ''));
        if (from === undefined || from === i) continue;
        after[from].push(i);
        waits[i]++;
      }
    });
    const order = [];
    for (let i = 0; i < tasks.length; i++) if (waits[i] === 0) order.push(i);
    for (let k = 0; k < order.length && !meter.over; k++) {
      for (const j of after[order[k]]) if (meter.spend(1) && --waits[j] === 0) order.push(j);
    }
    if (!meter.over) {
      blocks.push({ type: 'heading', level: 2, content: t('Run order') });
      const items = [];
      for (const i of order) if (meter.spend(CELL_WORK)) items.push({ content: t(words(tasks[i][0])) });
      if (items.length) blocks.push({ type: 'list', ordered: true, items });
      const left = tasks.filter((_, i) => waits[i] > 0).map(([name]) => name);
      if (left.length && !meter.over) {
        blocks.push(para(`These tasks depend on each other in a cycle and have no run order: ${words(left.join(', '))}`));
        notices.push({ code: CYCLE, path: `/blocks/${blocks.length - 1}`, line: 1, fix: `dependsOn goes round in a cycle among ${left.length} tasks; turbo refuses to run them` });
      }
    }
  }

  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
