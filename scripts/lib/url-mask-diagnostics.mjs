// SPDX-License-Identifier: Apache-2.0
// Readers must stay synchronous. This guard does not cover delayed or
// asynchronous console writes, timers, Promise rejections after the probe,
// or other asynchronous channels. Pre-bound stderr writes, named emitWarning
// imports and fs.writeSync also bypass these hooks. The parent checks both
// pipes until the child exits, including output from these channels.
import { writeSync } from 'node:fs';
import { Console } from 'node:console';
import { shrink } from '../../packages/text/import-fuzz.mjs';

// Only the checker's own errors have labels. Identity lookup neither reads
// exception properties nor triggers a thrown Proxy's prototype trap.
const labels = new WeakMap();
export function requireInvariant(ok, id) {
  if (!ok) {
    const error = new Error(id);
    labels.set(error, id);
    throw error;
  }
}

// node:test can finish the module after a failing subtest. Send exactly one
// record, so a later completion cannot overwrite the first failure.
let reported = false;
function report(record) {
  if (!reported && process.argv.includes('--mask-worker')) {
    reported = true;
    writeSync(3, record);
  }
}
export function completeProbes() { report('complete'); }
export function requireReach(count) {
  if (!count) {
    report('zero reach');
    throw new Error('zero reach: empty URL grammar');
  }
}

const methods = ['log', 'info', 'warn', 'error', 'debug'];
const streams = [process.stdout, process.stderr];
const sink = new Console({ stdout: streams[0], stderr: streams[1], ignoreErrors: false,
  inspectOptions: { customInspect: false, getters: false } });

// Readers and shrink steps are synchronous. Capture formatted console bytes
// and direct writes, including split UTF-8 sequences. Never forward a chunk.
function attempt(run, secrets) {
  const writers = streams.map(stream => Object.getOwnPropertyDescriptor(stream, 'write'));
  const originals = methods.map(key => console[key]);
  const chunks = [[], []];
  const { emit, emitWarning } = process;
  const ownEmit = Object.hasOwn(process, 'emit');
  let warned = false;
  try {
    // Node normally queues warnings for a later tick. Stop them before
    // scheduling or listener dispatch, without touching the payload.
    process.emitWarning = () => { warned = true; };
    process.emit = function (event) {
      if (event === 'warning') { warned = true; return true; }
      return Reflect.apply(emit, this, arguments);
    };
    for (const [i, stream] of streams.entries()) stream.write = (chunk, encoding, callback) => {
      chunks[i].push(Buffer.from(chunk, typeof encoding === 'string' ? encoding : undefined));
      if (typeof encoding === 'function') encoding();
      else if (typeof callback === 'function') callback();
      return true;
    };
    for (const key of methods) console[key] = sink[key];
    const value = run();
    if (warned) return { failed: true };
    for (const parts of chunks) if (parts.length) {
      const output = Buffer.concat(parts).toString('utf8');
      if (secrets.some(secret => output.includes(secret))) return { failed: true };
    }
    return { value };
  } catch (error) {
    return { failed: true, invariant: labels.get(error) };
  } finally {
    process.emitWarning = emitWarning;
    if (ownEmit) process.emit = emit;
    else delete process.emit;
    for (const [i, stream] of streams.entries()) {
      if (writers[i]) Object.defineProperty(stream, 'write', writers[i]);
      else delete stream.write;
    }
    for (const [i, key] of methods.entries()) console[key] = originals[i];
  }
}

function planted(draw) {
  const fixed = ['//u:', 'u%3A', 'Syn9', 'Synth', 'abc@TAIL', 'abc@host', 'v:q'];
  if (!draw) return fixed;
  const password = draw.password.join('');
  return [...fixed, ...draw.password, password, encodeURIComponent(password)];
}

// Only the test's own terminal indices and counts can enter a diagnostic.
// Freeze the text before invoking the reader. Never use a shrinker's return
// value, assertion operands or any part of a thrown value in the report.
function selection(original, candidate) {
  const indices = (all, kept) => kept.map(s => all.indexOf(s));
  const at = indices(original.password, candidate.password);
  const tailAt = indices(original.tail, candidate.tail);
  const itemsAt = indices(original.items, candidate.items);
  const length = at.reduce((sum, i) => sum + original.password[i].length, 0);
  const depth = Number.isSafeInteger(candidate.depth) ? candidate.depth : 0;
  return {
    text: JSON.stringify({ password: '[hidden]', at, tailAt, itemsAt, depth }) + ', UTF-16 length ' + length,
    indices: [at, tailAt, itemsAt, depth, length].join(';'),
  };
}

export function diagnose(label, run, draw, reducer = reduce, position = [0, 0]) {
  const secrets = planted(draw);
  const original = draw && structuredClone(draw);
  let safe = draw && selection(original, draw);
  const result = attempt(() => run(draw), secrets);
  if (!result.failed) return result.value;
  const tag = result.invariant ?? 'threw';
  if (!draw) {
    const row = Number(label.match(/row (\d+)$/)?.[1] ?? 0);
    report([tag, row || position[0], position[1], 'last safe selection 0'].join(' '));
    throw new Error(label + ': ' + tag);
  }

  // Guard the entire reducer as well as every attempted reproduction.
  const reduction = attempt(() => reducer(structuredClone(original), candidate => {
    const next = selection(original, candidate);
    const probe = attempt(() => run(candidate), planted(candidate));
    if (!probe.failed || probe.invariant !== result.invariant) return false;
    safe = next;
    return true;
  }), secrets);
  const status = reduction.failed ? 'last safe selection' : 'shrunk';
  report([tag, ...position, status, safe.indices].join(' '));
  throw new Error(`${label}, ${status} ${safe.text}: ${tag}`);
}

export function reduce(draw, fails) {
  function step(d) {
    const result = attempt(() => fails(d), planted(d));
    if (result.failed) throw new Error('threw');
    return result.value;
  }
  for (let depth = 1; depth < draw.depth; depth++) {
    if (step({ ...draw, depth })) { draw = { ...draw, depth }; break; }
  }
  return shrink(draw, d => d.password?.length && d.tail?.length && d.items?.length && d.depth &&
    d.password.every(s => draw.password.includes(s)) && d.tail.every(s => draw.tail.includes(s)) && step(d));
}
