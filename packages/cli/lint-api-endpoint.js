// SPDX-License-Identifier: Apache-2.0
// lint's api-endpoint-params: an api-endpoint block whose path has a {placeholder} no param documents, a
// param marked in path that the path does not hold, a param with no description or no type, or a method
// that is not an HTTP one (one in another case, such as get, is named as not written GET). Its fix adds a stub param for each placeholder no param names and uppercases a
// method written in lower case. Nothing Node-only, so the playground bundles it.

import { eachBlock } from './block-walk.js';

/** The methods an api-endpoint block may name, in upper case. */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blank = (v) => typeof v !== 'string' || v.trim() === '';
const nameOf = (p) => (typeof p.name === 'string' ? p.name.trim() : '');
// A param with no `in` counts as a path param, as the block shows no place for it.
const inPath = (p) => p.in === undefined || (typeof p.in === 'string' && p.in.trim().toLowerCase() === 'path');

/** The {name} placeholders of an address path, in order, each once. */
export function placeholders(path) {
  return typeof path === 'string' ? [...new Set([...path.matchAll(/\{([^{}\s]+)\}/g)].map((m) => m[1]))] : [];
}

/** api-endpoint-params' problems, { rule, path, message }, each api-endpoint block of `byPath` in document order. */
export function apiEndpointProblems(byPath, show = String) {
  const out = [];
  const say = (path, message) => out.push({ rule: 'api-endpoint-params', path, message });
  for (const [path, b] of byPath) {
    if (b.type !== 'api-endpoint') continue;
    if (blank(b.method)) say(path, `the endpoint has no method; give it one of ${HTTP_METHODS.join(', ')}`);
    else if (!HTTP_METHODS.includes(b.method.trim().toUpperCase())) say(path, `the method "${show(b.method)}" is not an HTTP method; use one of ${HTTP_METHODS.join(', ')}`);
    else if (b.method !== b.method.trim().toUpperCase()) say(path, `the method "${show(b.method)}" is not written as HTTP writes it; write ${b.method.trim().toUpperCase()}`);
    const params = Array.isArray(b.params) ? b.params.filter(isMap) : [];
    const holes = placeholders(b.path);
    for (const name of holes) {
      if (params.some((p) => nameOf(p) === name && inPath(p))) continue;
      say(path, `the path has {${show(name)}} but no path param ${show(name)} documents it; add a param with that name, in path`);
    }
    params.forEach((p, i) => {
      const name = nameOf(p);
      const which = name === '' ? `param ${i + 1}` : `the param ${show(name)}`;
      if (name !== '' && typeof p.in === 'string' && inPath(p) && !holes.includes(name)) say(path, `${which} is marked in path, but the path has no {${show(name)}}; put it in the path, or remove or move the param`);
      if (blank(p.description)) say(path, `${which} has no description; say what it is`);
      if (blank(p.type)) say(path, `${which} has no type; give it one, such as string or integer`);
    });
  }
  return out;
}

/**
 * api-endpoint-params' fix, in place: a method in another case uppercased, and for each {placeholder} that no
 * param of any kind names, a param { name, in: 'path', type: 'string', description: '' } added (its empty
 * description left for a writer). Returns the fixes, { rule, path, message: 'get -> GET' }.
 */
export function fixApiEndpoints(blocks) {
  const fixes = [];
  eachBlock(blocks, (b, path) => {
    if (b.type !== 'api-endpoint') return;
    const fix = (message) => fixes.push({ rule: 'api-endpoint-params', path, message });
    if (typeof b.method === 'string') {
      const upper = b.method.trim().toUpperCase();
      if (HTTP_METHODS.includes(upper) && b.method !== upper) {
        fix(`${b.method} -> ${upper}`);
        b.method = upper;
      }
    }
    if (b.params !== undefined && !Array.isArray(b.params)) return;
    for (const name of placeholders(b.path)) {
      const params = (b.params ?? []).filter(isMap);
      // A placeholder some param already names (in query, say) is the writer's to sort out.
      if (params.some((p) => nameOf(p) === name)) continue;
      b.params = [...(b.params ?? []), { name, in: 'path', type: 'string', description: '' }];
      fix(`no param ${name} -> path param ${name}, its description to write`);
    }
  });
  return fixes;
}
