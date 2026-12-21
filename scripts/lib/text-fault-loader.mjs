// SPDX-License-Identifier: Apache-2.0
// Child process only. Keep relative imports intact and the checkout untouched.
let replacements;
export function initialize(sources) {
  replacements = new Map(sources);
}

export function load(url, context, next) {
  if (!replacements.has(url)) return next(url, context);
  return { format: 'module', shortCircuit: true, source: replacements.get(url) };
}
