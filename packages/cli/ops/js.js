// The few JavaScript value rules the seam 2 verbs depend on, as Barkpark's Patch.Js
// (api/lib/barkpark/portable_doc/patch/js.ex) holds them: what Number.isInteger accepts, and how a
// template string prints a JSON value, so a refusal reads the same in both engines.
import { isMap } from './terms.js';

/** A key the op left out, told apart from a key set to null. */
export const ABSENT = Symbol('absent');

/** The value at an own key, or ABSENT. */
export const fetch = (map, key) => (isMap(map) && Object.hasOwn(map, key) && map[key] !== undefined ? map[key] : ABSENT);

/** Number.isInteger. */
export const isInteger = (v) => typeof v === 'number' && Number.isInteger(v);

/** An integer >= 1, as seam 1's isWhole. */
export const isWhole = (v) => isInteger(v) && v >= 1;

/** A JSON value as `${value}` prints it: an integer in full digits, as Barkpark prints it. */
export function str(v) {
  if (v === ABSENT || v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (isInteger(v)) return BigInt(v).toString();
  if (Array.isArray(v)) return v.map((x) => (x === null || x === undefined ? '' : str(x))).join(',');
  if (isMap(v)) return '[object Object]';
  return String(v);
}

/** Barkpark's string order: by UTF-8 bytes. */
export const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** The map without `key`, built with own data properties only (a "__proto__" key stays a key). */
export const without = (map, key) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== key));
