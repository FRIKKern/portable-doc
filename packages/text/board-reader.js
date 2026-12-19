// SPDX-License-Identifier: Apache-2.0
// Share one read per field between the board and its Markdown writer. Read on demand from
// the original receiver, including class getters. A separate target works with frozen inputs.
const original = Symbol('original board node');
class Fields {
  constructor(source, read) {
    this.source = source;
    this.read = read;
    this.cache = new Map();
  }

  get(_, key) {
    if (key === original) return this.source;
    if (!this.cache.has(key)) this.cache.set(key, this.read(this.source[key]));
    return this.cache.get(key);
  }

  has(_, key) { return key in this.source; }
  getPrototypeOf() { return Object.getPrototypeOf(this.source); }
  ownKeys() { return Reflect.ownKeys(this.source); }
  getOwnPropertyDescriptor(target, key) {
    if (key === 'length' && Array.isArray(target)) return Object.getOwnPropertyDescriptor(target, key);
    const field = Object.getOwnPropertyDescriptor(this.source, key);
    return field && { configurable: true, enumerable: field.enumerable };
  }
}

export function boardReader(text = (s) => s) {
  const views = new WeakMap();
  function read(source) {
    if (typeof source === 'string') return text(source);
    if (!source || typeof source !== 'object') return source;
    if (!views.has(source)) views.set(source, new Proxy(Array.isArray(source) ? [] : {}, new Fields(source, read)));
    return views.get(source);
  }
  // Canvas already walks enumerable values. Get keys on the source, then use cached reads
  // for the values, avoiding a proxy descriptor lookup for every key on both walks.
  read.values = (view) => Object.keys(view[original]).map((key) => view[key]);
  return read;
}
