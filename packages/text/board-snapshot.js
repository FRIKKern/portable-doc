// SPDX-License-Identifier: Apache-2.0
// Canvas and Kanban read the same nodes in several passes. Capture each own field once, even
// on a shared node. Keep Canvas's enumeration boundaries. Kanban spreads inline nodes, so it
// needs every field on the copy to be enumerable, including a non-enumerable mark or chip text.
export function boardSnapshot(input, { enumerable = false } = {}) {
  const copies = new Map();
  const stack = [];
  function copy(value) {
    if (!value || typeof value !== 'object') return value;
    if (!copies.has(value)) {
      copies.set(value, Array.isArray(value) ? [] : {});
      stack.push(value);
    }
    return copies.get(value);
  }
  const result = copy(input);
  while (stack.length) {
    const source = stack.pop();
    const target = copies.get(source);
    for (const key of Object.getOwnPropertyNames(source)) {
      let value;
      try {
        value = source[key];
      } catch {
        // A getter may throw even on a field the board never uses. Treat it as absent.
        continue;
      }
      const visible = enumerable || Object.prototype.propertyIsEnumerable.call(source, key);
      if (Array.isArray(target) && key === 'length') target.length = value;
      else if (visible && key !== '__proto__') target[key] = copy(value);
      else Object.defineProperty(target, key, { value: copy(value), enumerable: visible, writable: true, configurable: true });
    }
  }
  return result;
}
