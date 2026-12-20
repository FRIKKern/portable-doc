// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { shrink } from '../../packages/text/import-fuzz.mjs';

export class EmptyGrammar extends Error {}

export class OutputMismatch extends Error {
  constructor(actual, expected) {
    super('unexpected output');
    let at = 0;
    while (at < actual.length && actual[at] === expected[at]) at++;
    this.at = at;
    this.lengths = [actual.length, expected.length];
  }
}

// Hold the production and failure class fixed while reducing the terminal
// sequences and JSON depth. Never shrink into an empty or malformed draw.
export function reduce(draw, fails) {
  for (let depth = 1; depth < draw.depth; depth++) {
    if (fails({ ...draw, depth })) { draw = { ...draw, depth }; break; }
  }
  return shrink(draw, d => d.password?.length && d.tail?.length && d.items?.length && d.depth &&
    d.password.every(s => draw.password.includes(s)) && d.tail.every(s => draw.tail.includes(s)) && fails(d));
}

// Do not pass a caught exception, message, name, cause, stack or assertion
// operands to node:test. A reader can throw its entire input as any of them.
function attempt(run, draw) {
  try { return { value: run(draw) }; } catch (error) {
    if (error instanceof OutputMismatch)
      return { failure: 'OutputMismatch', position: `UTF-16 offset ${error.at}, lengths ${error.lengths.join(' and ')}` };
    if (error instanceof EmptyGrammar) return { failure: 'zero reach: empty URL grammar' };
    const type = [assert.AssertionError, TypeError, RangeError, SyntaxError].find(cls => error instanceof cls);
    return { failure: type?.name ?? 'Error' };
  }
}

// Labels come from the test schedule, never the input. Fixed historical
// rows already have a stable index. Seeded rows retain only terminal indices.
export function diagnose(label, run, draw) {
  let result = attempt(run, draw);
  if (!result.failure) return result.value;
  if (!draw) throw new Error(`${label}: ${result.failure}`);

  const small = reduce(draw, d => {
    const next = attempt(run, d);
    if (next.failure !== result.failure) return false;
    result = next;
    return true;
  });
  const selection = { password: '[hidden]', at: small.password.map(s => draw.password.indexOf(s)),
    tailAt: small.tail.map(s => draw.tail.indexOf(s)), depth: small.depth, items: small.items };
  const where = result.position ?? `credential length ${small.password.join('').length} UTF-16 units`;
  throw new Error(`${label}, shrunk ${JSON.stringify(selection)}: ${result.failure}, ${where}`);
}
