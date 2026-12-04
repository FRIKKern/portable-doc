// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's vars: each {{name}} in a doc's text runs and link addresses filled with its value
// when render, publish, convert, excerpt and feed write output. Never in code (a code block or node, or
// text with a code mark), where {{ }} is kept as written; \{{name}} is a literal {{name}}. The doc file
// is never changed. Nothing Node-only, so the playground fills them with the same rules.

import { safeUrl } from '@portable-doc/text';
import { MAX_DEPTH } from '@portable-doc/validate';
import { closest } from './closest.js';

/** A var's name: letters, digits and dashes. */
export const VAR_NAME = /^[A-Za-z0-9-]+$/;
/** check's vars rules: a {{name}} vars does not define, and an address filling would make unsafe. */
export const VARS_RULES = ['unknown-var', 'unsafe-var'];

const REF = /(\\?)\{\{([A-Za-z0-9-]+)\}\}/g;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? m.type : undefined);
const isCode = (node) => node.type === 'code' || (Array.isArray(node.marks) && node.marks.some((m) => markName(m) === 'code'));
// Sets o[key], as an own key even for "__proto__", which a doc's JSON may hold.
const put = (o, key, value) => {
  if (key === '__proto__') Object.defineProperty(o, key, { value, writable: true, enumerable: true, configurable: true });
  else o[key] = value;
  return o;
};
const step = (key) => `${key}`.replace(/~/g, '~0').replace(/\//g, '~1');
// An address no output may keep: a scheme other than http(s), mailto or tel (javascript:, data:), or //host.
const unsafe = (href) => safeUrl(href) === null && /^(?:[a-z][a-z0-9+.-]*:|[/\\]{2})/i.test(href.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+/, ''));

/**
 * `doc` with each {{name}} `vars` defines filled in its text runs (a text node's value, a block's text, a list
 * item or table cell written as a string) and link addresses (href), as a copy; `doc` itself when vars is empty.
 * { doc, uses, unknown, refused }: uses a Map of each var to its count, unknown each { name, path } vars lacks
 * (kept as written), refused each { path, href } whose filled address is unsafe (kept as written). Paths are
 * JSON pointers into the doc.
 */
export function fillVars(doc, vars) {
  const uses = new Map();
  const unknown = [];
  const refused = [];
  if (!isMap(vars) || !Object.keys(vars).length || typeof doc !== 'object' || doc === null) return { doc, uses, unknown, refused };
  const fill = (text, path) =>
    text.replace(REF, (all, slash, name) => {
      if (slash) return all.slice(1);
      if (!Object.hasOwn(vars, name)) {
        unknown.push({ name, path });
        return all;
      }
      uses.set(name, (uses.get(name) ?? 0) + 1);
      return vars[name];
    });
  // Copied as it is walked, with a stack, not recursion or structuredClone: a doc may nest deeper than the
  // call stack goes. A path is built only for a row that names it, from `trail` ({ up, key }), so a deep doc
  // costs no path strings. `mode` cells: every string is text (a list's items written as strings, a table
  // row's cells); rows: a table's rows. Past ten times validate's nesting limit, far deeper than a valid doc goes,
  // a value is kept as written, so a hostile doc's paths stay short.
  const pathOf = (trail) => {
    const keys = [];
    for (let t = trail; t; t = t.up) keys.push(step(t.key));
    return keys.length ? `/${keys.reverse().join('/')}` : '';
  };
  const out = Array.isArray(doc) ? [] : {};
  const stack = [[doc, out, null, null, 0]];
  while (stack.length) {
    const [node, copy, trail, mode, levels] = stack.pop();
    const code = (!Array.isArray(node) && isCode(node)) || levels > MAX_DEPTH * 10;
    const entries = Array.isArray(node) ? [...node.entries()] : Object.entries(node);
    const later = [];
    for (const [key, value] of entries) {
      if (typeof value === 'object' && value !== null && !code) {
        const child = put(copy, key, Array.isArray(value) ? [] : {})[key];
        const next = key === 'items' && node.type === 'list' ? 'cells' : key === 'rows' && node.type === 'table' ? 'rows' : mode === 'rows' ? 'cells' : null;
        later.push([value, child, { up: trail, key }, next, levels + 1]);
      } else if (code || typeof value !== 'string' || !value.includes('{{')) put(copy, key, value);
      else if (key === 'href') {
        const at = pathOf({ up: trail, key });
        const filled = fill(value, at);
        const bad = unsafe(filled);
        if (bad) refused.push({ path: at, href: filled });
        put(copy, key, bad ? value : filled);
      } else put(copy, key, mode === 'cells' || key === 'text' || (key === 'value' && node.type === 'text') ? fill(value, pathOf({ up: trail, key })) : value);
    }
    // Pushed last first, so they are read in order.
    for (let i = later.length - 1; i >= 0; i--) stack.push(later[i]);
  }
  return { doc: out, uses, unknown, refused };
}

/** Every {{name}} fillVars reads in `doc`, defined or not, in order: [{ name, path }]. Filled with a var no {{name}} can name, so each one is kept and listed. */
export const varRefs = (doc) => fillVars(doc, { ' ': '' }).unknown;

/** check's vars problems in one doc, { rule, path, message }: an unknown {{name}}, with the closest var, and an unsafe filled address. */
export function varsProblems(doc, vars) {
  const { unknown, refused } = fillVars(doc, vars);
  const names = Object.keys(vars ?? {});
  return [
    ...unknown.map(({ name, path }) => {
      const near = closest(name, names);
      return { rule: 'unknown-var', path, message: `{{${name}}} is not a var portable-doc.json defines${near === undefined ? '' : `; did you mean {{${near}}}?`}` };
    }),
    ...refused.map(({ path, href }) => ({ rule: 'unsafe-var', path, message: `filled, the link address is ${href}, which no output keeps; it stays as written` })),
  ];
}

/** Each var of `vars` with its value and how many times `docs` use it: [{ name, value, uses }], in the config's order. */
export function varUses(docs, vars) {
  const total = new Map();
  for (const doc of docs) for (const [name, n] of fillVars(doc, vars).uses) total.set(name, (total.get(name) ?? 0) + n);
  return Object.entries(vars ?? {}).map(([name, value]) => ({ name, value, uses: total.get(name) ?? 0 }));
}

/** What is wrong with portable-doc.json's vars (`vars`), as words after "vars", with `at` the key at fault; null when right. */
export function varsWrong(vars) {
  if (!isMap(vars)) return { what: 'must be an object of names to strings, such as { "product": "Acme" }', at: [] };
  for (const [name, value] of Object.entries(vars)) {
    if (!VAR_NAME.test(name)) return { what: `name "${name}" may hold only letters, digits and dashes`, at: [name] };
    if (typeof value !== 'string') return { what: `"${name}" must be a string`, at: [name] };
  }
  return null;
}
