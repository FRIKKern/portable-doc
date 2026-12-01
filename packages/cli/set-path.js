// SPDX-License-Identifier: Apache-2.0
// A dotted key for `set`: action.href is the href inside the block's action object, items.2.checked the third item's.

import { shown } from './words.js';

// defineProperty, so a key such as __proto__ is an own field, as JSON.parse makes it.
const put = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
const isIndex = (step) => /^(0|[1-9][0-9]*)$/.test(step);
const kind = (v) => (v === null ? 'null' : `a ${typeof v}`);

/** The step `step` of `at`, a list or an object: { has, value }, or { error } naming the steps so far. */
function stepInto(at, step, here) {
  if (!Array.isArray(at)) return { has: Object.hasOwn(at, step), value: at[step] };
  if (!isIndex(step)) return { error: `${shown(here)}: a list takes a whole-number step, such as 0` };
  const n = at.length;
  if (Number(step) >= n) return { error: `${shown(here)}: the list has ${n} item${n === 1 ? '' : 's'}` };
  return { has: true, value: at[Number(step)] };
}

/** The value at dotted `key` in `block`, or undefined when a step is missing or cannot be walked. */
export function getPath(block, key) {
  let at = block;
  for (const step of key.split('.')) {
    if (at === null || typeof at !== 'object') return undefined;
    const got = stepInto(at, step, step);
    if (got.error || !got.has) return undefined;
    at = got.value;
  }
  return at;
}

/**
 * Set dotted `key` in `block` to `value` in place (undefined removes it). Objects on the way are made
 * when missing; a whole-number step walks an existing list item. Returns an error line, or undefined.
 */
export function setPath(block, key, value) {
  const steps = key.split('.');
  if (steps.includes('')) return `${shown(key)}: give each step of a dotted key a name, such as action.href`;
  let at = block;
  for (let i = 0; i < steps.length - 1; i++) {
    const here = steps.slice(0, i + 1).join('.');
    const got = stepInto(at, steps[i], here);
    if (got.error) return got.error;
    if (!got.has) {
      if (value === undefined) return undefined;
      put(at, steps[i], {});
      at = at[steps[i]];
    } else if (got.value === null || typeof got.value !== 'object') {
      return `${shown(here)}: is ${kind(got.value)}, not an object or a list, so ${shown(key)} cannot be set`;
    } else at = got.value;
  }
  const last = steps[steps.length - 1];
  if (Array.isArray(at)) {
    const got = stepInto(at, last, key);
    if (got.error) return got.error;
    if (value === undefined) at.splice(Number(last), 1);
    else at[Number(last)] = value;
  } else if (value === undefined) delete at[last];
  else put(at, last, value);
  return undefined;
}
